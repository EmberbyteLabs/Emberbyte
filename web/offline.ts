import { device } from './mode'
import { useCallback, useEffect, useRef, useState } from 'react'

type InstallEvent = Event & { prompt(): Promise<unknown> }

function checkShell(controller:ServiceWorker,repair:boolean) {
  return new Promise<boolean>(resolve=>{
    const {port1,port2}=new MessageChannel()
    const finish=(ok:boolean)=>{clearTimeout(timer);port1.close();resolve(ok)}
    const timer=setTimeout(()=>finish(false),repair?30_000:8000)
    port1.onmessage=event=>finish(event.data===true)
    try { controller.postMessage(repair?'repair':'audit',[port2]) }
    catch { finish(false) }
  })
}

export function useOffline() {
  const [busy,setBusy]=useState(false)
  const [durable,setDurable]=useState<boolean>()
  const [requested,setRequested]=useState(false)
  const token=useRef(0)
  const [available, setAvailable] = useState(false)
  const [failed, setFailed] = useState(false)
  const [install, setInstall] = useState<InstallEvent>()
  const [waiting, setWaiting] = useState<ServiceWorker>()
  const audit=useCallback(async(repair=false)=>{
    const current=++token.current
    const controller=navigator.serviceWorker?.controller
    setBusy(true)
    const ok=!!controller && await checkShell(controller,repair)
    if (token.current!==current) return
    setAvailable(ok)
    setFailed(!ok)
    setBusy(false)
  },[])
  useEffect(() => {
    if (device?.native) {setAvailable(true); return}
    if (navigator.storage?.persisted) void navigator.storage.persisted().then(setDurable).catch(()=>{})
    const offer = (event: Event) => {
      event.preventDefault()
      setInstall(event as InstallEvent)
    }
    const installed = () => setInstall(undefined)
    if (!('serviceWorker' in navigator)) {
      setFailed(true)
      return
    }
    let registration: ServiceWorkerRegistration | undefined
    const observe = () => {
      const worker = registration?.installing
      if (!worker) return
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && navigator.serviceWorker.controller) setWaiting(worker)
        if (worker.state === 'redundant' && !navigator.serviceWorker.controller) setFailed(true)
      })
    }
    const activated = () => {
      setWaiting(undefined)
      void audit()
    }
    const check=()=>{if (!document.hidden && navigator.serviceWorker.controller) void audit()}
    navigator.serviceWorker.addEventListener('controllerchange', activated)
    document.addEventListener('visibilitychange',check)
    window.addEventListener('offline',check)
    check()
    window.addEventListener('beforeinstallprompt', offer)
    window.addEventListener('appinstalled', installed)
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
      registration = reg
      if (reg.waiting) setWaiting(reg.waiting)
      reg.addEventListener('updatefound', observe)
      observe()
      return navigator.serviceWorker.ready
    }).then(check).catch(() => {
      if (navigator.serviceWorker.controller) check()
      else setFailed(true)
    })
    return () => {
      token.current++
      window.removeEventListener('offline',check)
      document.removeEventListener('visibilitychange',check)
      registration?.removeEventListener('updatefound', observe)
      navigator.serviceWorker.removeEventListener('controllerchange', activated)
      window.removeEventListener('beforeinstallprompt', offer)
      window.removeEventListener('appinstalled', installed)
    }
  }, [audit])
  return {
    available, failed, busy, durable, requested,
    repair:()=>navigator.serviceWorker?.controller ? void audit(true) : location.reload(),
    protect:typeof navigator.storage?.persist==='function' && (async()=>{
      setRequested(true)
      try { setDurable(await navigator.storage.persist()) } catch { setDurable(false) }
    }),
    prompt: install && (async () => {
      setInstall(undefined)
      await install.prompt()
    }),
    update: waiting && (() => {
      navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), {once: true})
      waiting.postMessage('use-update')
    })
  }
}

export type Offline = ReturnType<typeof useOffline>
