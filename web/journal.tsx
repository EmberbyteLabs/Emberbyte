import { useEffect, useState } from 'react'
import { BadgeCheck, ShieldCheck } from 'lucide-react'
import { editor, inspectNote } from '../shared/journal.js'
import { project, publisher } from '../shared/release.js'
import type { Entry, Post } from '../shared/events.js'
import { history, watch } from './journal-cache'
import { Sheet, useText, type Text } from './ui'

function title(version:string,t:Text) {
  switch (version) {
    case '0.2.0': return t('公共广场与独立中继','Shared forum and independent relays')
    case '0.3.0': return t('可选的自动升级与失败回退','Opt-in updates with rollback')
    case '0.4.0': return t('扫码进入，手机可独立保存和同步','Standalone phone storage and sync')
    case '0.5.0': return t('离线交流与开发日志','Offline exchange and developer log')
    default: return t('签名版本公告','Signed release')
  }
}
export default function Journal({records,close}:{records:Entry[];close:()=>void}) {
  const t=useText()
  const [releases,setReleases]=useState(history)
  const [notes,setNotes]=useState<Post[]>([])
  useEffect(()=>watch(()=>setReleases(history())),[])
  useEffect(()=>{
    let active=true
    void Promise.all(records.filter(record=>record.author===editor).map(record=>inspectNote(record)))
      .then(items=>{if (active) setNotes(items.filter((item):item is Post=>!!item))})
    return ()=>{active=false}
  },[records])
  const timeline=[
    ...notes.map(post=>({time:post.created,id:post.id,post})),
    ...releases.map(release=>({time:release.proof.created_at*1000,id:release.proof.id,release}))
  ].sort((a,b)=>b.time-a.time || a.id.localeCompare(b.id))
  return <Sheet title={t('开发日志','Developer log')} close={close}>
    <div className="stack journal">
      <div className="info-box">
        <h3><BadgeCheck/> EmberbyteLabs</h3>
        <p>{t('仅展示通过开发者签名验证的公告和日志。这里可以离线阅读。','Only verified developer notes and release announcements appear here. Available offline.')}</p>
      </div>
      {timeline.map(item=><article key={item.id}>
        <div className="hrow muted">
          <time dateTime={new Date(item.time).toISOString()}>{new Date(item.time).toLocaleDateString(t('zh-CN','en'))}</time>
          {'release' in item ? <b>v{item.release.version}</b> : <b>{t('开发进展','Progress')}</b>}
          <ShieldCheck className="right" aria-label={t('开发者签名有效','Developer signature verified')}/>
        </div>
        {'post' in item ? <>
          <h3 dir="auto">{item.post.title}</h3>
          <p className="archive-text" dir="auto">{item.post.body}</p>
        </> : <>
          <h3>{title(item.release.version,t)}</h3>
          <details>
            <summary>{t('版本详情','Release details')}</summary>
            <p className="muted">SHA-256 · {item.release.bytes} B</p>
            <code>{item.release.sha256}</code>
            <a href={'https://github.com/'+project+'/releases/tag/v'+item.release.version} target="_blank" rel="noreferrer">
              {t('在线查看发布说明 ↗','Release notes online ↗')}</a>
          </details>
        </>}
      </article>)}
      <details><summary>{t('核对开发者公钥','Check developer keys')}</summary>
        <p>{t('日志作者','Editor')} · Ed25519</p><code>{editor}</code>
        <p>{t('版本发布','Releases')} · Schnorr</p><code>{publisher}</code>
        <p className="muted">{t('旧公告可供查阅。安装时还需检查有效期、版本和文件。','Past announcements remain readable. Installation also checks expiry, version and file integrity.')}</p>
      </details>
    </div>
  </Sheet>
}
