import { useRef, useState } from 'react'
import { FileSearch, HardDrive } from 'lucide-react'
import { batchSize, verifyBatch, type Entry } from '../shared/events.js'
import { LOCAL } from '../shared/forum.js'
import { ranked, threadsOf } from '../shared/threads.js'
import { maxBundleBytes } from './local'
import { Sheet, useText } from './ui'

// No reference to the active forum database, its merge logic or any sync queue.
async function previewFile(file:File) {
  if (file.size>maxBundleBytes) throw new Error()
  const bundle = JSON.parse(await file.text())
  if (bundle?.format!=='emberbyte-public-v1' || !Array.isArray(bundle.events) ||
      !bundle.events.length || bundle.events.length>5000) throw new Error()
  const result:Entry[] = []
  for (let i=0;i<bundle.events.length;i+=batchSize) {
    result.push(...await verifyBatch(bundle.events.slice(i,i+batchSize),LOCAL))
  }
  return {events:result,cursor:0,more:false}
}

async function previewNode(owner:string, after:number) {
  const response = await fetch('./api/v1/archive?after='+after,{
    method:'POST',headers:{'X-Emberbyte-Share':owner},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)
  })
  if (!response.ok) throw new Error()
  const page = await response.json()
  const events = await verifyBatch(page.events,LOCAL)
  if (!Number.isSafeInteger(page.cursor) || (page.more && (!events.length || page.cursor<=after))) throw new Error()
  return {events, cursor:page.cursor as number, more:!!page.more}
}

export function Archive({owner,close}:{owner?:string;close:()=>void}) {
  const t = useText()
  const file = useRef<HTMLInputElement>(null)
  const [records,setRecords] = useState<Entry[]>()
  const [more,setMore] = useState(0)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState(false)
  async function read(input?:File) {
    if (busy || (!input && !owner)) return
    setBusy(true)
    setError(false)
    try {
      const page = input ? await previewFile(input) : await previewNode(owner!,more)
      setRecords(previous=>!input && more ? [...(previous??[]),...page.events] : page.events)
      setMore(page.more ? page.cursor : 0)
    } catch { setError(true) }
    finally { setBusy(false) }
  }
  const threads = ranked(threadsOf(records??[]),'new')
  return <Sheet title={t('本地旧帖','Local archive')} close={close}>
    <div className="stack">
      <p>{t('早期局域网的内容只留在原设备上。此处只读，关闭后不保留预览，也不会发到公共广场。','Early LAN posts stay on the original device. This read-only preview closes without saving or publishing them.')}</p>
      <div className="hrow">
        {owner && <button className="primary" disabled={busy} onClick={()=>void read()}><HardDrive/>{more ? t('继续读取','Load more') : t('读取本机旧帖','Read local archive')}</button>}
        <button className="secondary" disabled={busy} onClick={()=>file.current?.click()}><FileSearch/>{t('查看旧版文件','Preview file')}</button>
        <input ref={file} type="file" hidden accept=".json,application/json" onChange={event=>{
          const picked=event.target.files?.[0]
          event.target.value=''
          if (picked) void read(picked)
        }}/>
      </div>
      <p className="muted">{t('也可从原论坛的「节点与同步」导出记录，在这里选择该 JSON 文件。文件是明文，请妥善保管。换设备或入口后，「我的帖子」只列当前公钥的发言。','You can also export records under Node & sync on the original forum. Choose the JSON file here and keep it private. My posts uses the current device key only.')}</p>
      {error && <p role="alert">{t('读取失败。只支持带原密钥的本机旧库或签名有效的本地版导出文件。','Could not read the local archive. Check its original key or use a signed local export.')}</p>}
      {records && <p role="status">{t('只读预览','Preview only')} · {threads.length} {t('篇帖子','posts')} · {records.length} {t('条记录','records')}</p>}
      {threads.map(({post,replies,likes})=><details className="info-box" key={post.id}>
        <summary>{post.title}</summary>
        <p className="muted">{post.alias} · {new Date(post.created).toLocaleString()} · ♥ {likes.size}</p>
        <p className="archive-text">{post.body}</p>
        {replies.map(reply=><p className="archive-text" key={reply.id}><b>{reply.alias}</b> · {reply.body}</p>)}
      </details>)}
    </div>
  </Sheet>
}
