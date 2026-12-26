import { useEffect, useState } from 'react'

type InstallEvent = Event & { prompt(): Promise<unknown> }

export function useOffline() {
  const [available, setAvailable] = useState(false)
  const [failed, setFailed] = useState(false)
  const [install, setInstall] = useState<InstallEvent>()
  const [waiting, setWaiting] = useState<ServiceWorker>()
  useEffect(() => {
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
      setAvailable(true)
      setFailed(false)
    }
    navigator.serviceWorker.addEventListener('controllerchange', activated)
    window.addEventListener('beforeinstallprompt', offer)
    window.addEventListener('appinstalled', installed)
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
      registration = reg
      if (reg.waiting) setWaiting(reg.waiting)
      reg.addEventListener('updatefound', observe)
      observe()
      return navigator.serviceWorker.ready
    }).then(() => setAvailable(true)).catch(() => setFailed(true))
    return () => {
      registration?.removeEventListener('updatefound', observe)
      navigator.serviceWorker.removeEventListener('controllerchange', activated)
      window.removeEventListener('beforeinstallprompt', offer)
      window.removeEventListener('appinstalled', installed)
    }
  }, [])
  return {
    available, failed,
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
