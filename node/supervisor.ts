import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { Checkpoint } from './checkpoint.js'
import { enabled } from './policy.js'
import { spawnNode, type RunningNode, type Candidate } from './runner.js'
import type { Program, Slots } from './slots.js'
import type { Envelope } from '../shared/envelope.js'

function snapshotIdentity(data:string) {
  const db = new DatabaseSync(join(data,'public-v1.sqlite'),{readOnly:true})
  try {
    return {
      nodeId:db.prepare("SELECT value FROM settings WHERE key='id'").get()!.value,
      count:Number(db.prepare('SELECT coalesce(max(seq),0) AS n FROM events').get()!.n)
    }
  } finally { db.close() }
}

// The launcher stays on the trusted original distribution. It alone chooses
// what runs, using an authenticated ZIP, never a command from an IPC message.
export async function supervise(data:string, slots:Slots) {
  const lock = new DatabaseSync(join(slots.directory,'launcher.sqlite'))
  try { lock.exec('BEGIN EXCLUSIVE') }
  catch { lock.close(); throw new Error('Another launcher is using this data directory') }
  const backup = new Checkpoint(data,slots.directory)
  const running = new Set<RunningNode>()
  let stopping = false
  let program:Program = slots.base
  let pinnedPort:number|undefined
  let current:RunningNode|undefined

  function spawn(next:Program,probeData?:string) {
    if (stopping) throw new Error('Launcher stopping')
    const node=spawnNode(next,probeData??data,!!probeData,pinnedPort)
    running.add(node)
    void node.closed.then(()=>running.delete(node))
    return node
  }

  function shutdown() {
    stopping=true
    for (const node of running) void node.stop()
  }

  function failed() {
    const last=slots.state.failed
    return last && slots.known(last).version
  }

  function reject(proof:Envelope) {
    slots.save({...slots.state,failed:proof,pending:undefined})
    console.warn('Update rejected. Continuing with a verified previous version.')
  }

  async function start(program:Program) {
    const node=spawn(program)
    try {
      const report=await node.inspect()
      pinnedPort=report.port
      await node.activate(failed())
      return node
    } catch (error) {
      await node.stop()
      throw error
    }
  }

  async function test(next:Program) {
    const directory=mkdtempSync(join(slots.directory,'probe-'))
    try {
      const node=spawn(next,directory)
      try { await node.inspect() }
      finally { await node.stop() }
    } finally { rmSync(directory,{recursive:true,force:true}) }
  }

  async function boot() {
    if (slots.state.pending) {
      // The previous launcher stopped before it opened the write gate.
      backup.restore()
      reject(slots.state.pending)
      backup.clear()
    }
    while (slots.state.active) {
      const {active,previous}=slots.state
      try {
        program=slots.load(active)
        if (!program.proof) break
        return await start(program)
      } catch (error) {
        if (stopping) throw error
        program.cleanup()
        program=slots.base
        slots.save({active:previous,failed:active})
        console.warn('Installed program unavailable. Falling back.')
      }
    }
    return start(slots.base)
  }

  async function change(message:Candidate,old:RunningNode) {
    const next=slots.eligible(message.proof,program.version)
    if (!next || !enabled(data)) {
      old.send({type:'result',failed:failed()})
      return
    }
    const original=slots.state
    let staged:Program|undefined
    let replacement:RunningNode|undefined
    let stopped=false
    try {
      staged=slots.stage(next.proof,message.bytes,program.version)
      await test(staged)
      if (stopping || !enabled(data)) {
        old.send({type:'result',failed:failed()})
        return
      }
      console.log('Switching to verified Emberbyte '+next.version)
      const code=await old.stop()
      stopped=true
      if (code!==0) throw new Error('Could not drain the old node')
      const expected=snapshotIdentity(data)
      backup.save()
      slots.save({...original,pending:next.proof})
      replacement=spawn(staged)
      const health=await replacement.inspect()
      if (health.nodeId!==expected.nodeId || health.count!==expected.count || health.port!==pinnedPort) {
        throw new Error('Storage or listener changed')
      }
      await replacement.stable(1000)
      if (stopping || !enabled(data) || !slots.eligible(next.proof,program.version)) throw new Error('Switch cancelled')
      // From here on a real post may arrive. A late rollback changes only
      // program files, never rewinds an already reopened database.
      slots.save({active:next.proof,previous:program.proof})
      await replacement.activate()
      await replacement.stable(4000)
      current=replacement
      const previous=program
      program=staged
      staged=undefined
      try { previous.cleanup(); backup.clear() } catch { console.warn('Previous copy retained.') }
      console.log('Emberbyte '+program.version+' is online.')
    } catch {
      await replacement?.stop()
      if (slots.state.pending) backup.restore()
      slots.save({...original,failed:stopping || !enabled(data) ? original.failed : next.proof})
      if (stopping) return
      console.warn('Update did not start. Keeping Emberbyte '+program.version)
      if (stopped) current=await start(program)
      else old.send({type:'result',failed:failed()})
    } finally { staged?.cleanup() }
  }

  process.once('SIGTERM',shutdown)
  process.once('SIGINT',shutdown)
  try {
    current=await boot()
    while (!stopping) {
      const node:RunningNode=current
      let remove=()=>{}
      const candidate=new Promise<Candidate>(resolve=>{remove=node.listen(resolve)})
      const result=await Promise.race([node.closed,candidate])
      remove()
      if (typeof result==='number') {
        if (!stopping) process.exitCode=result
        break
      }
      if (!stopping) await change(result,node)
    }
  } catch (error) {
    if (!stopping) throw error
  } finally {
    shutdown()
    await Promise.all([...running].map(node=>node.closed))
    program.cleanup()
    process.off('SIGTERM',shutdown)
    process.off('SIGINT',shutdown)
    lock.close()
  }
}
