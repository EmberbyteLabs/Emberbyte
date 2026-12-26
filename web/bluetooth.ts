import { useCallback, useEffect, useRef, useState } from 'react'
import { BluetoothFrames } from '../shared/ble.js'
import { PUBLIC } from '../shared/forum.js'
import { command, native } from './native'
import { usePreference } from './useForum'
import type { Links, Pipe } from './links'
import type { Text } from './ui'

type State='off'|'searching'|'linked'|'unavailable'|'denied'
type EventBody={run:string;type:string;data?:string}

// The app chooses the central or peripheral role in short staggered windows.
// A person only opts in once. No device identifiers or pairings are retained.
export function useBluetooth(links:Links,t:Text,available:boolean) {
  const [allow,setAllow]=usePreference<boolean|null|'denied'>('bluetooth',null,PUBLIC)
  const [state,setState]=useState<State>('off')
  const [restart,setRestart]=useState(0)
  const active=available && native && allow===true
  const wake=useRef<(()=>void)|undefined>(undefined)

  useEffect(()=>{
    if (!active) {setState('off');return}
    let run=''
    let timer=0
    let nextAdvert=Math.random()<0.5
    let frames:BluetoothFrames|undefined
    let incoming:((frame:string)=>void)|undefined
    let disconnected:(()=>void)|undefined
    let joined=false
    let previous=''
    function end() {
      clearTimeout(timer)
      const ended=disconnected
      const token=run
      run=''
      joined=false
      incoming=disconnected=undefined
      frames?.close()
      frames=undefined
      if (token) command('stop',token)
      ended?.()
    }
    function schedule(ms:number) {
      clearTimeout(timer)
      timer=window.setTimeout(begin,ms)
    }
    function begin() {
      end()
      if (document.hidden) return
      setState('searching')
      run=crypto.randomUUID()
      const role=nextAdvert?'advertise':'scan'
      nextAdvert=!nextAdvert
      previous=role
      command(role,run)
      schedule(30000)
    }
    function lost() {
      end()
      if (!document.hidden) {
        setState('searching')
        schedule(700+Math.random()*1200)
      }
    }
    function onEvent(event:Event) {
      const body=(event as CustomEvent<EventBody>).detail
      if (!run || !body || body.run!==run) return
      const token=run
      try {
        switch(body.type) {
          case 'searching':
            if (!joined) schedule(5500+Math.random()*5000)
            break
          case 'found':
            if (!joined) schedule(18000)
            break
          case 'open': {
            if (frames) return lost()
            frames=new BluetoothFrames(Number(body.data),packet=>{
              if (run===token) command('write',token,btoa(String.fromCharCode(...packet)))
            },text=>incoming?.(text),lost)
            const pipe:Pipe={
              transport:'BLE',
              send:text=>{if(run===token) frames?.send(text)},
              listen:(read,closed)=>{incoming=read;disconnected=closed},
              close:()=>{if (run===token) lost()}
            }
            if (!links.join(pipe) || run!==token) return lost()
            joined=true
            setState('linked')
            schedule(45000)
            break
          }
          case 'packet':
            if (!frames || !body.data || body.data.length>240) return lost()
            schedule(45000)
            frames.receive(Uint8Array.from(atob(body.data),c=>c.charCodeAt(0)))
            break
          case 'sent':
            if (!frames) return lost()
            schedule(45000)
            frames.sent()
            break
          case 'denied':
            end()
            setAllow('denied')
            break
          case 'unavailable':
            end()
            setState(body.type)
            break
          case 'no-advertising':
            nextAdvert=false
            lost()
            break
          case 'closed':lost();break
        }
      } catch {lost()}
    }
    wake.current=()=>{
      if (joined) return
      // Give an active scan a chance to finish instead of tearing it down.
      if (!run || previous==='advertise') {nextAdvert=false;begin()}
    }
    function visibility(){
      if (document.hidden) {end();setState('off')}
      else begin()
    }
    window.addEventListener('emberbyte-radio',onEvent)
    document.addEventListener('visibilitychange',visibility)
    window.addEventListener('pagehide',end)
    window.addEventListener('pageshow',visibility)
    begin()
    return ()=>{
      wake.current=undefined
      window.removeEventListener('emberbyte-radio',onEvent)
      document.removeEventListener('visibilitychange',visibility)
      window.removeEventListener('pagehide',end)
      window.removeEventListener('pageshow',visibility)
      end()
    }
  },[active,links.join,restart,setAllow])

  const toggle=useCallback(()=>{
    if (allow===true) {setAllow(false);return}
    const agree=confirm(t('允许附近自动同步？打开应用时，蓝牙会与附近的 Emberbyte 设备交换公开记录，包括待发帖子。其他设备可保存并转发。可在「节点与同步」关闭。','Allow nearby sync? While the app is open, Bluetooth exchanges public records including queued posts with nearby Emberbyte devices. Others can save and forward them. Turn off in Node & sync.'))
    setAllow(agree)
  },[allow,setAllow,t])
  if (!native) return
  return {
    enabled:allow===true,state:allow==='denied'?'denied' as const:state,toggle,
    retry:()=>allow==='denied'?toggle():setRestart(prev=>prev+1),
    refresh:allow===null ? toggle : allow===true ? ()=>wake.current?.() : undefined
  }
}
export type RadioState=ReturnType<typeof useBluetooth>
