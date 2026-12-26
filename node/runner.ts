import { fork } from 'node:child_process'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { PUBLIC } from '../shared/forum.js'
import type { Program } from './slots.js'

export type Health = { protocol:number; version:string; forum:string; nodeId:string; port:number; count:number }
export type Candidate = {type:'candidate'; proof:unknown; bytes:Uint8Array}

async function within<T>(result:Promise<T>,ms:number) {
  let timer:NodeJS.Timeout|undefined
  try {
    return await Promise.race([result,new Promise<never>((_,fail)=>{
      timer=setTimeout(()=>fail(new Error('Node startup deadline exceeded')),ms)
    })])
  } finally { clearTimeout(timer) }
}

export function spawnNode(program:Program, data:string, trial:boolean, port?:number) {
  const env:NodeJS.ProcessEnv = trial ? {
    EMBER_BOOT:'probe', EMBER_DATA:data, PORT:'0', EMBER_HOST:'127.0.0.1'
  } : {...process.env,EMBER_BOOT:'managed',EMBER_DATA:data}
  if (!trial) {
    if (port) env.PORT=String(port)
    for (const key of ['EMBER_KEY_FILE','EMBER_TLS_CERT','EMBER_TLS_KEY','EMBER_RELEASE_FILE']) {
      if (env[key]) env[key]=resolve(env[key])
    }
  }
  const child = fork(join(program.root,'build/node/main.js'),trial ? [] : process.argv.slice(2),{
    cwd:program.root,env,execArgv:['--experimental-sqlite'],serialization:'advanced',
    stdio:['inherit','inherit','inherit','ipc']
  })
  let running=true
  let ending=false
  const closed = new Promise<number>(done=>{
    const finish = (value:number|null)=>{running=false;done(value??1)}
    child.once('exit',finish)
    child.once('error',()=>{if (!child.pid) finish(1)})
  })
  function send(message:unknown) {
    if (child.connected) child.send(message as object,()=>{})
  }
  function waitFor(type:string) {
    return new Promise<Health|undefined>(done=>{
      const match = (input:any)=>{
        if (input?.type===type) {
          child.off('message',match)
          done(input)
        }
      }
      child.on('message',match)
      void closed.then(()=>{child.off('message',match);done(undefined)})
    })
  }
  // A newer release can arrive while the supervisor is checking stability.
  // Hold at most the one candidate the child may submit before a result.
  let queued:Candidate|undefined
  let consumer:((message:Candidate)=>void)|undefined
  child.on('message',(message:any)=>{
    if (message?.type!=='candidate' || ending || trial) return
    if (consumer) consumer(message)
    else queued=message
  })
  const ready=waitFor('ready')
  const online=waitFor('online')

  return {
    closed,send,
    listen(handler:(message:Candidate)=>void) {
      consumer=handler
      if (queued) { handler(queued); queued=undefined }
      return ()=>{consumer=undefined}
    },
    async inspect() {
      const report=await within(ready,25000)
      if (!report || report.version!==program.version || report.protocol!==1 || report.forum!==PUBLIC ||
          !Number.isSafeInteger(report.port) || report.port<1 || report.port>65535 || !report.nodeId ||
          !Number.isSafeInteger(report.count) || report.count<0) throw new Error('Invalid node health report')
      if (trial) {
        const origin='http://127.0.0.1:'+report.port
        for (const path of ['/api/v1/info','/','/sw.js']) {
          const response=await fetch(origin+path,{signal:AbortSignal.timeout(5000),redirect:'error'})
          if (!response.ok) throw new Error('Probe failed')
          if (path==='/api/v1/info') {
            const info = await response.json() as {forum?:string;nodeId?:string}
            if (info.forum!==PUBLIC || info.nodeId!==report.nodeId) throw new Error('Wrong probe node')
          } else if (!(await response.text()).length) throw new Error('Missing web asset')
        }
      }
      if (!running) throw new Error('Node exited')
      return report
    },
    async activate(failed?:string) {
      send({type:'activate',failed})
      const ack=await within(online,15000)
      if (!ack || ack.version!==program.version) throw new Error('Activation failed')
    },
    async stable(ms:number) {
      if (await Promise.race([closed.then(()=>false),delay(ms,true)])===false) throw new Error('Node exited early')
    },
    async stop() {
      if (running && !ending) {
        ending=true
        send({type:'stop'})
        const kill=setTimeout(()=>{if (running) child.kill('SIGKILL')},20000)
        void closed.then(()=>clearTimeout(kill))
      }
      return closed
    }
  }
}

export type RunningNode = ReturnType<typeof spawnNode>
