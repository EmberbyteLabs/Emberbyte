import { useRef, useState } from 'react'
import { ArrowDownToLine, Check, CircleHelp, FileDown, FileUp, Globe2, QrCode, Radio, RefreshCw, ShieldCheck } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { validAlias, type Entry } from '../shared/events.js'
import type { Offline } from './offline'
import { exportBundle } from './local'
import type { Forum } from './useForum'
import { Avatar, CopyButton, Sheet, useText, type Text } from './ui'

export function statusName(phase: Forum['phase'], t:Text) {
  return ({
    online:t('已连接','Online'), offline:t('离线','Offline'), loading:t('连接中','Connecting'),
    paused:t('已暂停','Paused'), error:t('存储不可用','Storage unavailable'), full:t('节点已满','Node full')
  })[phase]
}

export function IdentityPanel({forum,close}:{forum:Forum;close:()=>void}) {
  const t=useText()
  const [name,setName]=useState(forum.alias)
  const [invalid,setInvalid]=useState(false)
  return <Sheet title={t('我的身份','My identity')} close={close}>
    <form className="stack" onSubmit={e=>{
      e.preventDefault()
      if (!validAlias(name.trim())) {setInvalid(true); return}
      forum.setNickname(name.trim())
      close()
    }}>
      <div className="hrow"><Avatar id={forum.who} size={52}/><div><strong>{forum.alias}</strong>
        <p className="muted">{t('设备已注册 · 无需邮箱或密码','Device registered · No email or password')}</p></div></div>
      <p className="muted">{t('首次打开时，本浏览器在设备上自动生成一对密钥。发布时节点通过签名识别你。注册不需要硬件序列号。','Your browser created a key pair locally on first use. Nodes recognize signed posts by public key. No hardware serial number is required.')}</p>
      <label>{t('昵称','Display name')}
        <input maxLength={28} required value={name} onChange={e=>setName(e.target.value)}/>
      </label>
      <p className="muted">{t('昵称只影响新内容。任何人都能使用相同昵称，请核对公钥。','Applies to new content only. Names are not unique. Compare public keys to identify authors.')}</p>
      <div className="info-box">
        <b>{t('身份公钥','Public key')}</b><code>{forum.who}</code>
        <CopyButton value={forum.who} label={t('复制公钥','Copy key')}/>
      </div>
      <p className="muted">{t('私钥保存在此浏览器中。清除站点数据会失去这个身份，换浏览器或域名会生成新身份。公开互动可以通过公钥关联。','Your private key stays here. Clearing site data loses this identity. Another browser or origin gets a new one. Public actions are linked by key.')}</p>
      {!!forum.muted.length && <details>
        <summary>{t('已屏蔽的作者','Muted authors')} ({forum.muted.length})</summary>
        {forum.muted.map(id=><div key={id} className="hrow"><code>{id.slice(0,15)}…</code>
          <button type="button" className="minor" onClick={()=>forum.mute(id)}>{t('取消屏蔽','Unmute')}</button></div>)}
      </details>}
      {invalid && <p role="alert">{t('请使用有效昵称','Choose a valid name')}</p>}
      <button className="primary" disabled={!name.trim()}><Check/>{t('保存昵称','Save name')}</button>
    </form>
  </Sheet>
}

export function exportRecords(records: Entry[]) {
  const blob = new Blob([exportBundle(records)],{type:'application/json'})
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.href=url
  link.download='emberbyte-'+new Date().toISOString().slice(0,10)+'.json'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),3000)
}

export function NodePanel({forum,close,nearby}:{forum:Forum;close:()=>void;nearby:()=>void}) {
  const t=useText()
  const file=useRef<HTMLInputElement>(null)
  const [message,setMessage]=useState('')
  const [importing,setImporting]=useState(false)
  async function load(selected?:File) {
    if (!selected || importing) return
    if (file.current) file.current.value=''
    if (!confirm(t('导入的有效记录会加入待同步队列，并在恢复同步后公开。继续？','Imported records will be queued and published on sync. Continue?'))) return
    setImporting(true)
    try {
      const count=await forum.receive(selected)
      setMessage(t('新增 '+count+' 条记录，已略过重复内容。','Added '+count+' records. Duplicates skipped.'))
    } catch { setMessage(t('导入失败。文件过大、格式错误或签名无效。','Import failed. Check size, format, and signatures.')) }
    finally { setImporting(false) }
  }
  return <Sheet title={t('节点与同步','Node & sync')} close={close}>
    <div className="stack">
      <div className="info-box">
        <div className="hrow"><Globe2/><strong>{location.host}</strong><span className="right">{statusName(forum.phase,t)}</span></div>
        <p className="muted">{t('最近同步','Last sync')} · {forum.lastSync ? new Date(forum.lastSync).toLocaleTimeString() : '—'}</p>
        <p>{t('本机记录','Local records')} {forum.records.length} · {t('待同步','Pending')} {forum.pending.size}</p>
        <p>{t('已连接的远端节点','Connected peers')} {forum.info ? forum.info.peers.online+' / '+forum.info.peers.configured : '—'}</p>
      </div>
      <div className="hrow">
        <button className="secondary" onClick={()=>forum.setPaused(!forum.paused)}>
          {forum.paused?t('恢复同步','Resume sync'):t('暂停同步','Pause sync')}</button>
        <button className="primary" disabled={forum.syncing||forum.paused} onClick={()=>void forum.sync()}>
          <RefreshCw className={forum.syncing?'spin':''}/>{t('立即同步','Sync now')}</button>
      </div>
      <p className="muted">{t('同步开启时，页面打开期间会定期交换已签名的公开记录。暂停后新记录留在本机，已开始的传输可能仍会完成。','When enabled, this page syncs signed public records while open. Pausing keeps new records here. Transfers in progress may finish.')}</p>
      <button className="secondary" onClick={nearby} disabled={!forum.who}><Radio/>{t('附近直连','Nearby exchange')}</button>
      <hr/>
      <h3>{t('用文件传递讨论','Carry discussions in a file')}</h3>
      <p className="muted">{t('导出本机保存的全部公开记录，包含已屏蔽的内容和待同步记录，不含私钥。文件未加密，最多 5,000 条或 8 MiB。','Exports all public records here, including muted and queued entries. No private key. Unencrypted, up to 5,000 records or 8 MiB.')}</p>
      <input hidden ref={file} type="file" accept="application/json,.json" onChange={e=>void load(e.target.files?.[0])}/>
      <div className="hrow">
        <button className="secondary" disabled={!forum.records.length} onClick={()=>{
          try { exportRecords(forum.records) } catch { setMessage(t('文件过大，请在帖子中单独导出。','Too large. Export one thread instead.')) }
        }}><FileDown/>{t('导出记录','Export')}</button>
        <button className="secondary" onClick={()=>file.current?.click()} disabled={importing}><FileUp/>{t('导入文件','Import')}</button>
      </div>
      <p role="status">{message}</p>
    </div>
  </Sheet>
}

export function SharePanel({forum,postId,close}:{forum:Forum;postId?:string;close:()=>void}) {
  const t=useText()
  const link = location.origin + '/' + (postId ? '#/post/'+postId : '')
  const local = ['localhost','127.0.0.1','[::1]'].includes(location.hostname)
  const [failed,setFailed]=useState(false)
  return <Sheet title={postId?t('分享讨论','Share thread'):t('邀请朋友','Invite someone')} close={close}>
    <div className="stack">
      {!local && <div className="qr"><QRCodeSVG value={link} size={168} marginSize={3}/></div>}
      <code>{link}</code>
      <p className="notice"><QrCode/>{local
        ? t('当前地址仅本机可用。跨设备请用公开记录文件，或为节点配置可访问的 HTTPS 地址。','This address works only on this computer. Use a file or a reachable HTTPS node to share with another device.')
        : t('对方需能访问此节点。二维码仅包含链接，请确认域名可信。','The recipient must reach this node. The QR code is a link. Verify the domain before opening.')}</p>
      {postId && forum.pending.has(postId) && <p className="muted">{t('这篇帖子还未同步到节点。','This post is still waiting for sync.')}</p>}
      <CopyButton label={t('复制链接','Copy link')} value={link}/>
      {postId && <button className="secondary" onClick={()=>{
        try { exportRecords(forum.records.filter(e=>e.id===postId || (e.kind!=='post' && e.target===postId))) }
        catch { setFailed(true) }
      }}><FileDown/>{t('导出整段公开讨论','Export public thread')}</button>}
      {failed && <p role="alert">{t('讨论超过了导出限制。','This thread exceeds the export limit.')}</p>}
    </div>
  </Sheet>
}

export function AboutPanel({close,offline}:{close:()=>void;offline:Offline}) {
  const t=useText()
  return <Sheet title={t('关于 Emberbyte','About Emberbyte')} close={close}>
    <div className="stack prose">
      <h3>{t('星星之火，可以燎原','A single spark can start a prairie fire')}</h3>
      <p>{t('我们希望社区在原网站被封锁或关闭后，仍能保留公开记录、继续讨论。我们反对任意删帖、不公、信息垄断与独裁。','Our goal is to preserve public discussions even if the original site is blocked or shut down. We oppose arbitrary censorship, injustice, information monopolies, and dictatorship.')}</p>
      <h3><ShieldCheck/>{t('签名能说明什么？','What does a signature prove?')}</h3>
      <p>{t('浏览器用本地密钥签名，读者和节点独立验签。签名无法证明内容属实，也不保证匿名。请只在可信站点使用。','Browsers sign locally. Readers and nodes verify independently. A signature guarantees neither truth nor anonymity. Use only trusted sites.')}</p>
      <h3><CircleHelp/>{t('热度怎么算？','How does ranking work?')}</h3>
      <p>{t('按独立点赞者和回复者数量加权，随时间衰减。自己给自己的帖子点赞和反复回复不增加热度。每台设备根据已有记录排序。','Each device ranks the records it holds. Distinct likes and repliers add weight that decays over time. Repeat replies and self-votes add no extra weight.')}</p>
      <h3><ArrowDownToLine/>{t('添加到主屏幕','Add to Home Screen')}</h3>
      <p>{t('用 HTTPS 打开，等下方提示离线可用后再断网。iPhone 在 Safari 分享菜单中选“添加到主屏幕”，Android 在 Chrome 菜单中选“安装应用”或“添加到主屏幕”。','Open over HTTPS and wait for offline readiness. In Safari on iPhone, choose Share → Add to Home Screen. In Chrome on Android, choose Install app or Add to Home screen from the menu.')}</p>
      <p role="status">{offline.available ? t('已可离线打开','Ready to open offline')
        : offline.failed ? t('当前环境未能启用离线访问','Offline access unavailable') : t('正在准备离线文件…','Preparing offline files…')}</p>
      {offline.prompt && <button className="primary" onClick={offline.prompt}><ArrowDownToLine/>{t('安装应用','Install app')}</button>}
      <hr/>
      <h3>Emberbyte · AGPL-3.0-only</h3>
      <p>{t('© 2026 EmberbyteLabs。按 GNU AGPL 第 3 版提供，不附带担保。可从在线节点下载对应源码。','© 2026 EmberbyteLabs. Provided under GNU AGPL v3 only, without warranty. Source is available from this node when online.')}</p>
      <a href="/emberbyte-source.zip" download>{t('下载此节点的源码（ZIP）','Download this node’s source (ZIP)')}</a>
      <div className="hrow">
        <a href="/license.txt" target="_blank" rel="noreferrer">{t('许可证','License')}</a>
        <a href="/THIRD_PARTY.md" target="_blank" rel="noreferrer">{t('第三方声明','Third-party notices')}</a>
        <a href="https://github.com/EmberbyteLabs/Emberbyte" target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
    </div>
  </Sheet>
}
