import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, Check, CircleHelp, FileDown, FileUp, Globe2, QrCode, Radio, RefreshCw, ShieldCheck } from 'lucide-react'
import { version } from '../package.json'
import { QRCodeCanvas } from 'qrcode.react'
import { nodeInfo, type NodeInfo } from '../shared/network.js'
import { PUBLIC } from '../shared/forum.js'
import { invitation } from '../shared/invite.js'
import { Limited } from '../shared/limits.js'
import { validAlias, type Entry } from '../shared/events.js'
import { Software, type useSoftware } from './software'
import type { Offline } from './offline'
import { device, publicSite } from './mode'
import { saveNative } from './native'
import type { RadioState } from './bluetooth'
import { SendCard } from './card'
import { exportBundle } from './local'
import type { Forum } from './useForum'
import { Avatar, CopyButton, Sheet, useText, type Text } from './ui'

export function statusName(phase: Forum['phase'], t:Text) {
  return ({
    expired:t('临时分享已结束','Temporary sharing ended'),
    limited:t('发送限速中','Rate limited'), online:t('已连接','Online'), offline:t('离线','Offline'), loading:t('连接中','Connecting'),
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
        <p className="muted">{forum.temporary ? t('局域网临时身份','Temporary LAN identity') : t('设备已注册 · 无需邮箱或密码','Device registered · No email or password')}</p></div></div>
      <p className="muted">{t('首次打开时，本浏览器在设备上自动生成一对密钥。发布时节点通过签名识别你。注册不需要硬件序列号。','Your browser created a key pair locally on first use. Nodes recognize signed posts by public key. No hardware serial number is required.')}</p>
      <label>{t('昵称','Display name')}
        <input maxLength={28} required value={name} onChange={e=>setName(e.target.value)}/>
      </label>
      <p className="muted">{t('昵称只影响新内容。任何人都能使用相同昵称，请核对公钥。','Applies to new content only. Names are not unique. Compare public keys to identify authors.')}</p>
      <div className="info-box">
        <b>{t('身份公钥','Public key')}</b><code>{forum.who}</code>
        <CopyButton value={forum.who} label={t('复制公钥','Copy key')}/>
      </div>
      <p className="muted">{forum.temporary
        ? t('这个身份仅在当前标签页会话内使用。重新扫码或关闭页面后可能更换。局域网 HTTP 不能防止网络监听或网页被替换，请只在可信网络中发布公开内容。','This identity is temporary and may change if you close the tab or rescan. HTTP cannot protect the page or traffic from a local observer. Share public information on trusted networks only.')
        : t('私钥保存在此浏览器中。清除站点数据会失去这个身份，换浏览器或域名会生成新身份。公开互动可以通过公钥关联。','Your private key stays here. Clearing site data loses this identity. Another browser or origin gets a new one. Public actions are linked by key.')}</p>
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

export function exportRecords(records: Entry[] | Uint8Array<ArrayBuffer>) {
  const payload = Array.isArray(records) ? exportBundle(records) : records
  const name='emberbyte-'+new Date().toISOString().slice(0,10)+'.json'
  if (device?.native && saveNative(name,typeof payload==='string'?new TextEncoder().encode(payload):payload)) return
  const blob = new Blob([payload],{type:'application/json'})
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.href=url
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(url),3000)
}

export function BluetoothControl({radio}:{radio:NonNullable<RadioState>}) {
  const t=useText()
  const problem=radio.state==='denied'||radio.state==='unavailable'
  return <div className="info-box">
    <div className="hrow">
      <strong>{t('附近自动同步','Nearby sync')}</strong>
      <button role="switch" className="auto-switch right" aria-label={t('附近自动同步','Nearby sync')}
        aria-checked={radio.enabled} onClick={radio.toggle}><span/></button>
    </div>
    <p className="muted" role="status">{!radio.enabled ? t('在应用打开时，用蓝牙收发公开帖子。','Exchange public posts over Bluetooth with the app open.')
      : radio.state==='denied' ? t('请在系统设置中允许蓝牙或附近设备。','Allow Bluetooth or Nearby devices in system settings.')
      : radio.state==='unavailable' ? t('蓝牙暂不可用，请检查蓝牙开关。','Bluetooth unavailable. Check the system switch.')
      : radio.state==='linked' ? t('正在和附近设备同步','Syncing with a nearby device')
      : t('正在寻找附近设备','Looking for nearby devices')}</p>
    {problem && <button className="secondary" onClick={radio.retry}>{t('重试蓝牙','Retry Bluetooth')}</button>}
  </div>
}

export function NodePanel({forum,close,nearby,bluetooth,checkNearby}:{forum:Forum;close:()=>void;nearby:()=>void;bluetooth:RadioState;checkNearby:()=>void}) {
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
    } catch (error) {
      setMessage(error instanceof Limited
        ? t('这批记录超过发帖限制。请稍后重试，或分成更小的讨论导入。','Too many new records. Retry later or import smaller threads.')
        : t('导入失败。请检查空间、文件大小、格式和签名。','Import failed. Check space, size, format and signatures.'))
    }
    finally { setImporting(false) }
  }
  return <Sheet title={t('节点与同步','Node & sync')} close={close}>
    <div className="stack">
      <div className="info-box">
        <div className="hrow"><Globe2/><strong>{forum.device?t('本机独立节点','This device'):location.host}</strong><span className="right">{forum.nearbyOnly?t('仅附近交流','Nearby only'):statusName(forum.phase,t)}</span></div>
        <p className="muted">{t('最近同步','Last sync')} · {forum.lastSync ? new Date(forum.lastSync).toLocaleTimeString() : '—'}</p>
        <p>{t('本机记录','Local records')} {forum.records.length}{!forum.nearbyOnly && <> · {forum.device?t('待联网确认','Awaiting online confirmation'):t('待同步','Pending')} {forum.pending.size}</>}</p>
        {forum.forumId === PUBLIC ? <>
          <p><strong>{t('公共广场','Public forum')}</strong> · {PUBLIC}</p>
          {!forum.nearbyOnly && <p>{t('在线中继','Online relays')} {forum.relays ? forum.relays.online+' / '+forum.relays.configured : '—'}
            {' · '}{t('待中继确认','Unconfirmed')} {forum.relays?.pending ?? '—'}</p>}
          <p className="muted">{forum.nearbyOnly
            ? t('帖子保存在本机。附近设备收到后可以继续转发。','Posts are saved here. Nearby devices can pass them on.')
            : forum.relays?.configured===0
            ? t('当前仅通过附近设备交流。公开记录留在本机，恢复互联网同步后可能被转发。','Nearby only. Public records stay on this device until shared or Internet sync is enabled.')
            : forum.device
            ? t('本机直接同步，无需电脑。中继能看到设备出口 IP 并保存公开互动。锁屏或切到后台可能暂停同步，回来后自动继续。','Syncs directly without a computer. Relays see your IP and may store public actions. Return to the app to resume after locking or switching away.')
            : t('各安装共享同一广场。公开发言和点赞可被保存，中继能看到节点出口 IP。暂停本页不会停止节点转发。','All installations share this forum. Relays can see the node’s IP and store public posts and reactions. Pausing this page does not stop the node.')}</p>
        </> : <p>{t('本地模式 · 未接入公共广场','Local mode · Public relays off')}</p>}
        {(forum.forumId !== PUBLIC || !!forum.info?.peers.configured) &&
          <p>{t('已连接的远端节点','Connected peers')} {forum.info ? forum.info.peers.online+' / '+forum.info.peers.configured : '—'}</p>}
      </div>
      {bluetooth && <BluetoothControl radio={bluetooth}/>}
      {!forum.nearbyOnly && <div className="hrow">
        <button className="secondary" onClick={()=>forum.setPaused(!forum.paused)}>
          {forum.paused?t('恢复同步','Resume sync'):t('暂停同步','Pause sync')}</button>
        <button className="primary" disabled={forum.syncing||forum.paused} onClick={()=>{checkNearby(); bluetooth?.refresh?.(); void forum.sync()}}>
          <RefreshCw className={forum.syncing?'spin':''}/>{t('立即同步','Sync now')}</button>
      </div>}
      {!forum.nearbyOnly && <p className="muted">{t('暂停联网同步后，已开始的传输仍可能完成。已开启的附近同步可继续收发公开记录，包括待发内容。','Pausing network sync allows in-flight transfers to finish. Active nearby connections can still exchange public records, including queued posts.')}</p>}
      <button className="secondary" onClick={nearby} disabled={!forum.who}><Radio/>{t('附近同步','Nearby exchange')}</button>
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

export function SharePanel({forum,postId,close,nearby}:{forum:Forum;postId?:string;close:()=>void;nearby?:()=>void}) {
  const t=useText()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [viaNode,setViaNode] = useState(false)
  const permanent = forum.forumId===PUBLIC && !viaNode
  const desktop = !forum.device && location.protocol==='http:' && ['127.0.0.1','localhost'].includes(location.hostname)
  const local = desktop && !permanent
  const [current,setCurrent] = useState<NodeInfo>()
  const [busy,setBusy] = useState(false)
  const [unreachable,setUnreachable] = useState(false)
  const [blocked,setBlocked] = useState(false)
  const state = local ? current : forum.info
  useEffect(()=>{
    if (!local || busy) return
    let stale=false
    nodeInfo(location.origin).then(info=>{
      if (!stale) { setCurrent(info); setUnreachable(false) }
    }).catch(()=>{ if (!stale) setUnreachable(true) })
    return ()=>{ stale=true }
  },[local,busy,forum.info?.invite,forum.phase])
  async function change(enabled:boolean) {
    if (!local || !current?.shareKey || busy) return
    setBusy(true)
    setBlocked(false)
    try {
      const response=await fetch('/api/v1/sharing/'+(enabled?'start':'stop'), {
        method:'POST', redirect:'error', cache:'no-store',
        headers:{'X-Emberbyte-Share':current.shareKey}
      })
      if (!response.ok) throw new Error('Sharing unavailable')
      setCurrent(undefined)
    } catch { setBlocked(true) }
    finally { setBusy(false) }
  }
  const start = permanent ? (device?.native ? publicSite : device?.base.href ?? publicSite) : invitation(state?.invite) ?? invitation(location.origin)
  const lan = !device && start?.startsWith('http:')
  const link = start ? start + (postId ? '#/post/'+postId : '') : undefined
  const [failed,setFailed]=useState(false)
  function save() {
    const image = canvas.current
    if (!image) return
    const button = document.createElement('a')
    button.href = image.toDataURL('image/png')
    button.download = postId ? 'Emberbyte-post.png' : 'Emberbyte-join.png'
    if (device?.native && saveNative(button.download,Uint8Array.from(atob(button.href.split(',')[1]!),c=>c.charCodeAt(0)))) return
    button.click()
  }
  const [card,setCard]=useState(false)
  const entry=postId && forum.forumId===PUBLIC && forum.records.find(record=>record.id===postId)
  const post=entry && entry.kind==='post' ? entry : undefined
  if (card && post) return <Sheet title={t('离线帖码','Offline post')} close={close}>
    <SendCard post={post} back={()=>setCard(false)}/>
  </Sheet>
  return <Sheet title={postId?t('分享讨论','Share thread'):t('扫码加入论坛','Join by camera')} close={close}>
    <div className="stack">
      {post && <button className="secondary" onClick={()=>setCard(true)}><QrCode/>{t('出示离线帖码','Show offline post')}</button>}
      {!permanent && forum.temporary && (forum.phase==='expired' || forum.phase==='offline') ?
        <p role="alert">{t('请连接原来的 Wi-Fi，重新扫描电脑上的二维码。','Join the original Wi-Fi and scan the current code on the computer.')}</p>
      : !permanent && unreachable ? <p role="alert">{t('本机节点未连接，请启动后重试。','Start the local node and try again.')}</p>
      : busy || (local && !current) ? <p role="status">{t('正在检查分享状态…','Checking sharing…')}</p>
      : link ? <>
        <div className="join-code">
          <QRCodeCanvas ref={canvas} value={link} size={640} level="M" marginSize={4}
            aria-label={t('论坛网址二维码','Forum URL QR code')}/>
          <strong>{permanent ? t('手机可独立使用','Your phone is a node')
            : t('打开手机相机扫一扫','Scan with your phone camera')}</strong>
          <p className="muted">{permanent
            ? t('首次打开需要联网，无需和电脑连同一 Wi-Fi。','Open online once. No shared Wi-Fi required.')
            : t('免安装，免登录，直接发言','No install or login. Start posting.')}</p>
        </div>
        {permanent ? <>
          <a className="join-host" href={link} target="_blank" rel="noreferrer">{new URL(link).host+new URL(link).pathname}</a>
          <p className="muted join-privacy">{t('发言公开。网站和中继能看到访问 IP。','Posts are public. The site and relays see visitor IPs.')}</p>
        </> : <>
          {forum.forumId === PUBLIC && <p>{t('扫码加入公共广场，发言会同步到互联网。','Scan to join the public forum. Posts sync to the Internet.')}</p>}
          <p className="notice"><QrCode/>{lan
            ? t('请连接同一个 Wi-Fi 或热点。持码者可以读写此论坛，停止分享后失效。HTTP 未加密。','Use the same Wi-Fi or hotspot. Anyone with this code can read and post while sharing is active. HTTP is unencrypted.')
            : t('确认网址可信后打开。','Check the website before opening.')}</p>
          <code className="join-host">{new URL(link).host}</code>
        </>}
        <div className="hrow">
          <CopyButton label={t('复制链接','Copy link')} value={link}/>
          <button className="primary" onClick={save}><FileDown/>{t('保存二维码','Save QR')}</button>
        </div>
        {local && state?.shareKey && lan && <button className="minor" onClick={()=>void change(false)}>
          {t('停止局域网分享','Stop Wi-Fi sharing')}</button>}
      </> : local && state?.shareKey ? <>
        <h3>{t('局域网分享未开启','Wi-Fi sharing is off')}</h3>
        {forum.forumId === PUBLIC && <p>{t('扫码进入同一个公共广场，发言会同步到互联网。','Guests enter the same public forum. Posts sync to the Internet.')}</p>}
        <p>{t('开启后，同一 Wi-Fi 或热点下的持码者可以查看和发布全部公开讨论。HTTP 未加密，请只在可信网络中使用。','Anyone with the code on the same Wi-Fi or hotspot can read and post. Use a trusted network. HTTP is unencrypted.')}</p>
        <button className="primary" onClick={()=>void change(true)}><QrCode/>{t('开启局域网分享','Start Wi-Fi sharing')}</button>
      </> : <>
        <h3>{t('局域网分享未开启','Wi-Fi sharing is off')}</h3>
        <p>{t('用电脑开一个同 Wi-Fi 的入口。停止当前节点，在同一目录运行下方命令，刷新网页后再点扫码邀请。','To invite people on this Wi-Fi, stop the node and run this command in the same directory. Reload, then open the invitation again.')}</p>
        <code>npm run share</code>
        <p className="muted">{t('也可把节点部署在受信任的 HTTPS 地址。','A trusted HTTPS deployment also supports invitations.')}</p>
      </>}
      {forum.forumId===PUBLIC && !forum.device && !forum.temporary && <button className="minor" disabled={busy} onClick={()=>{
        setViaNode(value=>!value)
        setBlocked(false)
        setUnreachable(false)
      }}>{viaNode ? t('返回长期二维码','Back to permanent QR')
        : desktop && !invitation(forum.info?.invite)?.startsWith('https:')
          ? t('临时局域网分享','Temporary Wi-Fi sharing')
          : t('分享此节点的入口','Share this node instead')}</button>}
      {nearby && <button className="secondary" onClick={nearby}><Radio/>{t('当面收帖','Receive in person')}</button>}
      {blocked && <p role="alert">{t('切换失败。请检查 Wi-Fi 连接，多网卡时可设置 EMBER_LAN_IP 后重启。','Could not switch sharing. Check Wi-Fi or set EMBER_LAN_IP and restart if using several adapters.')}</p>}
      {postId && forum.pending.has(postId) && <p className="muted">{t('对方可能还没收到。可以出示离线帖码直接传过去。','If the post is missing, show the offline post code to share it directly.')}</p>}
      {postId && <button className="secondary" onClick={()=>{
        try { exportRecords(forum.records.filter(e=>e.id===postId || (e.kind!=='post' && e.target===postId))) }
        catch { setFailed(true) }
      }}><FileDown/>{t('导出整段公开讨论','Export public thread')}</button>}
      {failed && <p role="alert">{t('讨论超过了导出限制。','This thread exceeds the export limit.')}</p>}
    </div>
  </Sheet>
}

export function AboutPanel({close,offline,software}:{close:()=>void;offline:Offline;software:ReturnType<typeof useSoftware>}) {
  const t=useText()
  return <Sheet title={t('关于 Emberbyte','About Emberbyte')} close={close}>
    <div className="stack prose">
      <Software state={software}/>
      <h3>{t('星星之火，可以燎原','A single spark can start a prairie fire')}</h3>
      <p>{t('我们希望社区在原网站被封锁或关闭后，仍能保留公开记录、继续讨论。我们反对任意删帖、不公、信息垄断与独裁。','Our goal is to preserve public discussions even if the original site is blocked or shut down. We oppose arbitrary censorship, injustice, information monopolies, and dictatorship.')}</p>
      <h3><ShieldCheck/>{t('签名能说明什么？','What does a signature prove?')}</h3>
      <p>{t('浏览器用本地密钥签名，读者和节点独立验签。签名无法证明内容属实，也不保证匿名。请只在可信站点使用。','Browsers sign locally. Readers and nodes verify independently. A signature guarantees neither truth nor anonymity. Use only trusted sites.')}</p>
      <h3><CircleHelp/>{t('热度怎么算？','How does ranking work?')}</h3>
      <p>{t('按独立点赞者和回复者数量加权，随时间衰减。自己给自己的帖子点赞和反复回复不增加热度。每台设备根据已有记录排序。','Each device ranks the records it holds. Distinct likes and repliers add weight that decays over time. Repeat replies and self-votes add no extra weight.')}</p>
      {!device?.native && <>
      <h3><ArrowDownToLine/>{t('添加到主屏幕','Add to Home Screen')}</h3>
      <p>{t('用 HTTPS 打开，等下方提示离线可用后再断网。iPhone 在 Safari 分享菜单中选“添加到主屏幕”，Android 在 Chrome 菜单中选“安装应用”或“添加到主屏幕”。','Open over HTTPS and wait for offline readiness. In Safari on iPhone, choose Share → Add to Home Screen. In Chrome on Android, choose Install app or Add to Home screen from the menu.')}</p>
      <p role="status">{offline.available ? t('已可离线打开','Ready to open offline')
        : offline.failed ? t('当前环境未能启用离线访问','Offline access unavailable') : t('正在准备离线文件…','Preparing offline files…')}</p>
      {offline.failed && 'serviceWorker' in navigator && <button className="secondary" disabled={offline.busy} onClick={offline.repair}>
        <RefreshCw/>{t('重新准备离线文件','Repair offline files')}</button>}
      {offline.durable ? <p>{t('浏览器已同意保留本机数据。清除站点数据仍会删除本机身份。','The browser granted persistent storage. Clearing site data still removes this identity.')}</p>
        : offline.requested ? <p>{t('浏览器未授予持久存储。请定期导出重要讨论。','The browser declined persistent storage. Export important discussions regularly.')}</p>
        : offline.protect && offline.available && <button className="secondary" onClick={offline.protect}>{t('请求浏览器保留本机数据','Request persistent storage')}</button>}
      {offline.prompt && <button className="primary" onClick={offline.prompt}><ArrowDownToLine/>{t('安装应用','Install app')}</button>}
      </>}
      <hr/>
      <h3>Emberbyte · AGPL-3.0-only</h3>
      <p>{t('© 2026 EmberbyteLabs。按 GNU AGPL 第 3 版提供，不附带担保。可从在线节点下载对应源码。','© 2026 EmberbyteLabs. Provided under GNU AGPL v3 only, without warranty. Source is available from this node when online.')}</p>
      {device?.native ? <>
        <a href={'https://github.com/EmberbyteLabs/Emberbyte/tree/v'+version} target="_blank" rel="noreferrer">
          {t('查看应用和协议源码','Application and protocol source')} · v{version} ↗
        </a>
        <details className="developer-files">
          <summary>{t('许可证与第三方声明','License and third-party notices')}</summary>
          <pre className="archive-text" lang="en">{document.getElementById('emberbyte-notices')?.textContent}</pre>
        </details>
      </> : <>
      <a href="./emberbyte-source.zip" download>{t('下载此节点的源码（ZIP）','Download this node’s source (ZIP)')}</a>
      <details className="developer-files">
        <summary>{t('通信协议与二次开发','Protocol and developer tools')}</summary>
        <p>{t('源码包里的 protocol 目录包含通信规范、独立客户端和验签样例。也可以单独下载接口文件。','The protocol folder in the source ZIP includes the specification, a standalone client and test vectors. Download individual contracts below.')}</p>
        <div className="hrow">
          <a href="./openapi.json" download>OpenAPI 3.1</a>
          <a href="./event.schema.json" download>JSON Schema</a>
        </div>
      </details>
      <div className="hrow">
        <a href="./license.txt" target="_blank" rel="noreferrer">{t('许可证','License')}</a>
        <a href="./THIRD_PARTY.md" target="_blank" rel="noreferrer">{t('第三方声明','Third-party notices')}</a>
        <a href="https://github.com/EmberbyteLabs/Emberbyte" target="_blank" rel="noreferrer">GitHub ↗</a>
      </div>
      </>}
    </div>
  </Sheet>
}
