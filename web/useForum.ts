import { useEffect, useRef, useState, useCallback } from 'react'
import { sign, type Content, type Entry } from '../shared/events.js'
import { LOCAL, PUBLIC, type ForumId } from '../shared/forum.js'
import { checkDraft } from '../shared/limits.js'
import { localRoom } from '../shared/invite.js'
import { NetworkError, type NodeInfo } from '../shared/network.js'
import { enqueue, importBundle, openForum, readAll, syncOnce } from './local.js'

type Session = Awaited<ReturnType<typeof openForum>>
type Phase = 'loading' | 'online' | 'offline' | 'full' | 'paused' | 'limited' | 'expired' | 'error'

export function useForum(forumId: ForumId) {
  const [session, setSession] = useState<Session>()
  const [records, setRecords] = useState<Entry[]>([])
  const [pending, setPending] = useState(new Set<string>())
  const [info, setInfo] = useState<NodeInfo>()
  const [phase, setPhase] = useState<Phase>('loading')
  const [syncing, setSyncing] = useState(false)
  const [lastSync, setLastSync] = useState<number>()
  const [paused, setPaused] = usePreference('offline', false, forumId)
  const [nickname, setNickname] = usePreference('name', '', forumId)
  const [saved, setSaved] = usePreference<string[]>('saved', [], forumId)
  const [muted, setMuted] = usePreference<string[]>('muted', [], forumId)
  const enabled = useRef(!paused)
  enabled.current = !paused
  const channel = useRef<BroadcastChannel | null>(null)
  const refreshId = useRef(0)
  const busy = useRef(false)
  const again = useRef(false)
  const lastWrite = useRef(0)
  const retryAt = useRef(0)
  const alive = useRef(true)
  const who = session?.identity.author ?? ''
  const alias = nickname || (who ? 'Ember-' + who.slice(0, 5) : '…')

  const refresh = useCallback(async ({db}: Session, reload: boolean) => {
    const id = ++refreshId.current
    const [list, queue] = await Promise.all([reload ? readAll(db) : undefined, db.getAllKeys('pending')])
    if (!alive.current) return
    // A local publication can race a slow verification pass. Never drop either set.
    if (list) setRecords(prev => merge(prev, list))
    if (id === refreshId.current) setPending(new Set(queue))
  }, [])

  useEffect(() => {
    let current: Session | undefined
    alive.current = true
    openForum(undefined,forumId).then(async opened => {
      if (!alive.current) return opened.db.close()
      current = opened
      await refresh(opened, true)
      setSession(opened)
      if ('BroadcastChannel' in window) {
        channel.current = new BroadcastChannel('emberbyte-records:' + opened.db.name)
        channel.current.onmessage = () => { void refresh(opened, true) }
      }
    }).catch(() => setPhase('error'))
    return () => { alive.current = false; current?.db.close(); channel.current?.close() }
  }, [refresh,forumId])

  const sync = useCallback(async () => {
    if (!session || paused) return
    const active = () => enabled.current && alive.current
    if (busy.current) { again.current = true; return }
    busy.current = true
    setSyncing(true)
    try {
      do {
        again.current = false
        const result = await syncOnce(session.db, location.origin, active, retryAt.current)
        retryAt.current = result.limitedUntil
        setInfo(result.info)
        setLastSync(Date.now())
        setPhase(result.full ? 'full' : result.limitedUntil ? 'limited' : 'online')
        if (result.received) setRecords(prev => merge(prev, result.added))
        await refresh(session, false)
        if (result.received || result.sent) channel.current?.postMessage('updated')
        if (result.more) again.current = true
      } while (again.current && active())
    } catch (error) {
      if (session.temporary && error instanceof NetworkError && error.status === 403) {
        setInfo(undefined)
        setPhase('expired')
      } else setPhase('offline')
      await refresh(session, true)
    } finally {
      busy.current = false
      setSyncing(false)
    }
  }, [session, paused, refresh])

  useEffect(() => {
    if (!session || paused) return
    // A phone hotspot can reach its local node even without Internet access.
    // Let the node respond. The browser's network hint alone cannot tell us.
    const run = () => { if (!document.hidden) void sync() }
    void sync()
    const timer = setInterval(run, 10000)
    window.addEventListener('online', run)
    window.addEventListener('offline', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', run)
      window.removeEventListener('offline', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [session, paused, sync])

  // Refresh a pending public receipt promptly, then return to normal polling.
  useEffect(() => {
    if (!info?.relays?.pending || paused || syncing) return
    const timer = setTimeout(()=>{ if (!document.hidden) void sync() },2500)
    return ()=>clearTimeout(timer)
  }, [info,paused,syncing,sync])

  async function added(list: Entry[]) {
    if (!session || !list.length) return
    ++refreshId.current
    setRecords(prev => merge(prev, list))
    setPending(prev => new Set([...prev, ...list.map(e => e.id)]))
    channel.current?.postMessage('updated')
    void sync()
  }

  async function publish(content: Content) {
    if (!session) throw new Error('Storage unavailable')
    if (phase === 'expired') throw new NetworkError(403)
    checkDraft(records,who,content)
    lastWrite.current = Math.max(Date.now(), lastWrite.current + 1)
    const event = await sign(session.identity, alias, content, lastWrite.current,forumId)
    await added(await enqueue(session.db, [event]))
    return event
  }

  async function receive(file: Blob) {
    if (!session) throw new Error('Storage unavailable')
    const list = await importBundle(session.db, file)
    await added(list)
    return list.length
  }

  return {
    forumId, temporary: !!session?.temporary, registered: !!session?.registered, records, pending, alias, who, info, syncing, lastSync, saved, muted,
    phase: paused && session && phase !== 'expired' ? 'paused' as const : phase, paused,
    setNickname, setPaused: (value: boolean) => {
      enabled.current = !value
      setPaused(value)
    }, publish, receive, sync,
    bookmark: (id: string) => setSaved(prev => toggle(prev, id)),
    mute: (id: string) => setMuted(prev => toggle(prev, id))
  }
}

function merge(known: Entry[], incoming: Entry[]) {
  const all = new Map(known.map(entry => [entry.id, entry]))
  for (const entry of incoming) all.set(entry.id, entry)
  return Array.from(all.values())
}

function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter(item => item !== value) : [...list, value]
}

export function usePreference<T>(key: string, initial: T, forumId: ForumId = LOCAL) {
  const storageKey = 'ember:' + (forumId === PUBLIC ? PUBLIC + ':' : '') + (localRoom() ? localRoom() + ':' : '') + key
  const [value, setValue] = useState<T>(() => {
    try { return JSON.parse(localStorage.getItem(storageKey) ?? 'null') ?? initial }
    catch { return initial }
  })
  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(value)) } catch { /* Session only */ }
  }, [storageKey, value])
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key === storageKey && event.newValue) setValue(JSON.parse(event.newValue))
    }
    window.addEventListener('storage', update)
    return () => window.removeEventListener('storage', update)
  }, [storageKey])
  return [value, setValue] as const
}

export type Forum = ReturnType<typeof useForum>
