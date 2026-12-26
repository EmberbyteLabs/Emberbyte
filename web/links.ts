import { useCallback, useEffect, useRef, useState } from 'react'
import { PUBLIC } from '../shared/forum.js'
import { privateIPv4 } from '../shared/invite.js'
import { Mesh } from '../shared/mesh.js'
import { exportBundle } from './local'
import { gather, readSignal } from './pair'
import type { Forum } from './useForum'

export const livePrefix='EMBERBYTE-LIVE-1 '
export interface Pipe {
  transport:'LAN'|'BLE'
  send:(text:string)=>void
  listen:(receive:(text:string)=>void,end:()=>void)=>void
  close:()=>void
}
export class Lan {
  private readonly pc=new RTCPeerConnection({iceServers:[]})
  private readonly data=this.pc.createDataChannel('emberbyte-mesh-1',{negotiated:true,id:1})
  private stopped=false
  private timer=setTimeout(()=>this.fail(),180000)
  private end:()=>void
  constructor(open:(pipe:Pipe)=>void,fail:()=>void) {
    this.end=fail
    const channel=this.data
    channel.onopen=()=>{
      if (this.stopped) return
      clearTimeout(this.timer)
      open({
        transport:'LAN',
        send:text=>{
          if (channel.readyState!=='open' || channel.bufferedAmount>128*1024) throw new Error('Connection full')
          channel.send(text)
        },
        listen:(receive,end)=>{
          this.end=end
          channel.onmessage=event=>receive(event.data)
        },
        close:()=>this.close()
      })
    }
    this.pc.onconnectionstatechange=()=>{
      if (this.pc.connectionState==='failed' || this.pc.connectionState==='closed') this.fail()
    }
    channel.onerror=channel.onclose=()=>this.fail()
  }
  async signal(offer?:string,hint='') {
    const signal=await gather(this.pc,livePrefix,()=>this.stopped,offer)
    if (!hint) return signal
    if (!privateIPv4(hint) || hint.split('.').some(part=>String(Number(part))!==part)) throw new Error('Invalid LAN address')
    // Some networks do not resolve mDNS between browsers. A person may
    // explicitly share their own private Wi-Fi address for this invitation only.
    const desc=JSON.parse(signal.slice(livePrefix.length))
    desc.sdp=desc.sdp.replace(/^(a=candidate:\S+ \d+ \w+ \d+ )[\w-]+\.local(?= \d+ typ host\b)/gm,'$1'+hint)
    return livePrefix+JSON.stringify(desc)
  }
  async answer(text:string) {
    await this.pc.setRemoteDescription(readSignal(text,'answer',livePrefix))
  }
  private fail() {
    if (this.stopped) return
    this.close()
    this.end()
  }
  close() {
    if (this.stopped) return
    this.stopped=true
    clearTimeout(this.timer)
    this.data.close()
    this.pc.close()
  }
}

type Status={id:number; transport:Pipe['transport'];sent:number;received:number;ready:boolean}
type Link={pipe:Pipe;mesh:Mesh;state:Status}
function visible(forum:Forum) {
  const muted=new Set(forum.muted)
  return forum.records.filter(item=>item.version===2 && !muted.has(item.author)).sort((a,b)=>b.created-a.created)
}

// Connections are deliberately scoped to this page, never saved pairing codes.
// Closing the pairing sheet lets people read, compose and add another neighbor.
export function useLinks(forum:Forum) {
  const active=useRef(new Map<number,Link>())
  const journal=useRef<typeof import('./journal-cache')|undefined>(undefined)
  useEffect(()=>{
    if (forum.forumId===PUBLIC && !forum.temporary && forum.who) {
      void import('./journal-cache').then(api=>{journal.current=api}).catch(()=>{})
    }
  },[forum.forumId,forum.temporary,forum.who])
  const current=useRef(forum)
  const next=useRef(0)
  const [items,setItems]=useState<Status[]>([])
  current.current=forum
  const refresh=useCallback(()=>setItems([...active.current.values()].map(link=>link.state)),[])
  const stop=useCallback((id?:number)=>{
    for (const [key,link] of active.current) if (id===undefined || id===key) {
      active.current.delete(key)
      link.mesh.close()
      link.pipe.close()
    }
    refresh()
  },[refresh])
  useEffect(()=>{
    const leave=()=>stop()
    window.addEventListener('pagehide',leave)
    return ()=>{window.removeEventListener('pagehide',leave);leave()}
  },[stop])
  useEffect(()=>{
    if (!active.current.size) return
    const list=visible(current.current)
    for (const {mesh} of active.current.values()) mesh.update(list)
  },[forum.records,forum.muted])
  const join=useCallback((pipe:Pipe)=>{
    if (active.current.size>=4 || current.current.forumId!==PUBLIC || !current.current.who || current.current.temporary) {
      pipe.close()
      return false
    }
    const id=++next.current
    const leave=()=>stop(id)
    const mesh=new Mesh({
      send:pipe.send, failed:leave,
      announcement:proof=>void import('./journal-cache').then(api=>api.remember(proof)).catch(()=>{}),
      store:record=>current.current.receive(new Blob([exportBundle([record])])),
      status:(sent,received)=>{
        const link=active.current.get(id)
        if (!link) return
        link.state={...link.state,sent,received,ready:true}
        refresh()
      }
    })
    active.current.set(id,{pipe,mesh,state:{id,transport:pipe.transport,sent:0,received:0,ready:false}})
    pipe.listen(text=>mesh.receive(text),leave)
    mesh.update(visible(current.current))
    mesh.start(journal.current?.forNeighbor())
    refresh()
    return active.current.has(id)
  },[refresh,stop])
  const sync=useCallback(()=>{
    for (const {mesh} of active.current.values()) mesh.refresh()
  },[])
  return {items,join,stop,sync}
}

export type Links=ReturnType<typeof useLinks>
