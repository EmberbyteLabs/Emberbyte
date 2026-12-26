import { useEffect, useRef, useState } from 'react'
import type { Forum } from './useForum'
import type { Links } from './links'
import type { RadioState } from './bluetooth'
import type { Text } from './ui'

export function useRefresh(forum:Forum,links:Links,t:Text,enabled:boolean,nearby?:RadioState) {
  const latest=useRef({forum,links,t,enabled,nearby})
  latest.current={forum,links,t,enabled,nearby}
  const [message,setMessage]=useState('')
  const [running,setRunning]=useState(false)
  const active=useRef(false)
  const last=useRef(0)
  const timer=useRef<number|undefined>(undefined)
  const mounted=useRef(true)
  const action=useRef(async()=>{
    const {forum,links,t,enabled,nearby}=latest.current
    if (!enabled || active.current || Date.now()-last.current<1200) return
    active.current=true
    last.current=Date.now()
    clearTimeout(timer.current)
    const old=forum.records.length
    setRunning(true)
    setMessage(t('正在查找新帖…','Checking for posts…'))
    links.sync()
    nearby?.refresh?.()
    try { await Promise.all([forum.sync(),new Promise(resolve=>setTimeout(resolve,1250))]) }
    finally {
      active.current=false
      if (mounted.current) {
        const now=latest.current
        const added=now.forum.records.length-old
        const local=now.links.items.some(item=>item.ready)
        const connected=now.forum.phase==='online' && (!now.forum.device || !!now.forum.relays?.online)
        setRunning(false)
        setMessage(added>0 ? t('收到 '+added+' 条更新',added+' new records') :
          local ? t('已与附近设备检查更新','Checked nearby devices') :
          now.nearby?.state==='denied' ? t('蓝牙权限已关闭，可在设置中开启','Bluetooth permission is off') :
          now.nearby?.state==='unavailable' ? t('蓝牙暂不可用','Bluetooth unavailable') :
          now.nearby?.enabled ? t('正在寻找附近设备','Looking for nearby devices') :
          connected ? t('已检查更新','Checked for updates') :
          now.forum.paused && !now.forum.nearbyOnly ? t('已暂停联网同步','Internet sync paused') :
          t('暂时没有连接，仍可看帖和发帖','Offline. You can still read and post.'))
        timer.current=window.setTimeout(()=>setMessage(''),2400)
      }
    }
  })

  useEffect(()=>{
    mounted.current=true
    let start:Touch|undefined
    let ready=false
    let tracking=false
    function begin(event:TouchEvent) {
      start=!active.current && latest.current.enabled && window.scrollY<=0 && event.touches.length===1
        ? event.touches[0] : undefined
      ready=tracking=false
    }
    function move(event:TouchEvent) {
      if (!start) return
      const finger=event.touches[0]
      if (!finger || event.touches.length!==1) return cancel()
      const dy=finger.clientY-start.clientY
      if (Math.abs(finger.clientX-start.clientX)>Math.max(20,dy) || dy<0 || window.scrollY>1) return cancel()
      if (dy<8 && !tracking) return
      if (event.cancelable) event.preventDefault()
      tracking=true
      clearTimeout(timer.current)
      ready=dy>=68
      setMessage(ready ? latest.current.t('松开刷新','Release to refresh') : latest.current.t('下拉刷新','Pull to refresh'))
    }
    function cancel() {
      if (tracking && !active.current) setMessage('')
      ready=tracking=false
      start=undefined
    }
    function finish(){
      const run=ready
      cancel()
      if (run) void action.current()
    }
    document.addEventListener('touchstart',begin,{passive:true})
    document.addEventListener('touchmove',move,{passive:false})
    document.addEventListener('touchend',finish)
    document.addEventListener('touchcancel',cancel)
    return ()=>{
      mounted.current=false
      clearTimeout(timer.current)
      document.removeEventListener('touchstart',begin)
      document.removeEventListener('touchmove',move)
      document.removeEventListener('touchend',finish)
      document.removeEventListener('touchcancel',cancel)
    }
  },[])
  return {running,message,run:action.current}
}
