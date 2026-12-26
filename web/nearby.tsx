import { useEffect, useRef, useState } from 'react'
import { Check, FileDown, Link2, QrCode, Radio, RefreshCw, ShieldAlert } from 'lucide-react'
import { ReadCode, PairCode } from './qr'
import { LivePair } from './live'
import type { Links } from './links'
import type { RadioState } from './bluetooth'
import { BluetoothControl, exportRecords } from './panels'
import { Pair, type PairProgress } from './pair'
import { exportBundle } from './local'
import { CopyButton, Sheet, useText } from './ui'
import type { Forum } from './useForum'
import './nearby.css'

type Stage = 'live' | 'start' | 'incoming' | 'offer' | 'answer' | 'reply' | 'preparing' | 'connecting' | 'large' | PairProgress

export function NearbyPanel({forum,close,scan,links,bluetooth}: {bluetooth:RadioState;forum: Forum; close:()=>void;scan?:()=>void;links:Links}) {
  const t = useText()
  const [stage, setStage] = useState<Stage>('start')
  const [signal, setSignal] = useState('')
  const [includePending, setIncludePending] = useState(false)
  const [outgoing, setOutgoing] = useState<Uint8Array<ArrayBuffer>>()
  const [count, setCount] = useState(0)
  const [legacy,setLegacy]=useState(false)
  const pair = useRef<Pair | null>(null)
  const eligible = forum.records.filter(record => !forum.muted.includes(record.author) &&
    (includePending || !forum.pending.has(record.id)))
  useEffect(() => () => { pair.current?.close(); pair.current = null }, [])

  function reset() {
    pair.current?.close()
    pair.current = null
    setOutgoing(undefined)
    setSignal('')
    setStage('start')
  }
  function start(inviting: boolean) {
    let bytes: Uint8Array<ArrayBuffer>
    try { bytes = new TextEncoder().encode(eligible.length ? exportBundle(eligible) : '') }
    catch { setStage('large'); return }
    setOutgoing(bytes)
    setCount(eligible.length)
    if (inviting) void make(bytes)
    else setStage('incoming')
  }
  async function make(bytes: Uint8Array<ArrayBuffer>, offer?:string) {
    setStage('preparing')
    try {
      const session = new Pair(bytes, forum.receive, setStage)
      pair.current = session
      const text = await session.signal(offer)
      if (pair.current !== session) return
      setSignal(text)
      setStage(offer ? 'answer' : 'offer')
    } catch { pair.current?.close(); setStage('failed') }
  }
  async function connect(text: string) {
    setStage('connecting')
    try { await pair.current!.answer(text) }
    catch { pair.current?.close(); setStage('failed') }
  }

  return <Sheet title={t('附近同步','Nearby exchange')} close={close}>
    <div className="stack pairing">
      {stage==='live' && <LivePair links={links} close={close} back={reset}/>}
      {stage === 'start' && <>
        {bluetooth && <BluetoothControl radio={bluetooth}/>}
        {!!links.items.length && <div className="info-box">
          <h3>{t('附近设备','Nearby devices')}</h3>
          {links.items.map(item=><div className="hrow" key={item.id}>
            <strong>{item.transport==='BLE'?t('蓝牙','Bluetooth'):'Wi-Fi'} · {item.id}</strong>
            <span>{item.ready ? t('已发 '+item.sent+' · 新收 '+item.received,'Sent '+item.sent+' · Added '+item.received) : t('连接中','Connecting')}</span>
            <button className="minor right" onClick={()=>{if(item.transport==='BLE' && bluetooth?.enabled) bluetooth.toggle(); links.stop(item.id)}}>{t('断开','Disconnect')}</button>
          </div>)}
          <p className="muted">{t('关闭面板后继续交换。离开页面或锁屏可能断开。暂停中继不影响主动直连。','Exchange continues after closing this panel. Leaving or locking may disconnect. Pausing relay sync leaves active links open.')}</p>
          <button className="secondary" onClick={()=>{if(bluetooth?.enabled) bluetooth.toggle();links.stop()}}>{t('全部断开','Disconnect all')}</button>
        </div>}
        {scan && !forum.temporary && <div className="hrow">
          <button className="secondary" onClick={scan}><QrCode/>{t('扫码收帖','Scan a post')}</button>
          {'RTCPeerConnection' in window && <button className="primary" disabled={links.items.length>=4 || !forum.who}
            onClick={()=>setStage('live')}><Link2/>{t('同一 Wi-Fi','Same Wi-Fi')}</button>}
        </div>}
        {scan && !forum.temporary && <button className="minor" onClick={()=>setLegacy(!legacy)}>{t('和旧版交换一次','One-time exchange with older versions')}</button>}
        {(!scan || forum.temporary || legacy) && <>
        <div className="info-box">
          <h3><Radio/> {t('面对面交换讨论','Share discussions in person')}</h3>
          <p>{t('两台设备接入同一局域网，保持此页面打开。一方出示邀请，另一方读取后出示回执。配对后只交换一次。','Join the same local network and keep both pages open. One person offers a code, the other reads it and shows a response. Pairing runs one exchange.')}</p>
        </div>
        <p className="notice"><ShieldAlert/>{t('只与信任的人配对。对方可能看到你的网络地址。收到的有效记录会按当前同步设置转发。请勿公开配对码。','Pair only with people you trust. They may see your network address. Verified records are forwarded according to your sync settings. Keep codes private.')}</p>
        {!!forum.pending.size && <label className="hrow opt-in">
          <input type="checkbox" checked={includePending} onChange={e=>setIncludePending(e.target.checked)}/>
          {t('同时分享待同步记录','Include pending records')} ({forum.pending.size})</label>}
        <p>{t('将发送 '+eligible.length+' 条公开记录，排除已屏蔽的作者。','Sending '+eligible.length+' public records, excluding muted authors.')}</p>
        {'RTCPeerConnection' in window
          ? <div className="hrow">
            <button className="primary" onClick={()=>start(true)}><QrCode/>{t('出示邀请','Invite')}</button>
            <button className="secondary" onClick={()=>start(false)}>{t('接收邀请','Join')}</button>
          </div> : <p role="alert">{t('当前浏览器不支持直连，请使用文件交换。','WebRTC unavailable. Use a file instead.')}</p>}
        </>}
      </>}
      {(stage === 'incoming' || stage === 'reply') && <ReadCode invite={stage === 'incoming'}
        submit={text => void (stage === 'incoming' ? make(outgoing!,text) : connect(text))}/>}
      {(stage === 'offer' || stage === 'answer') && <>
        <h3>{stage === 'offer' ? t('请对方读取邀请码','Show your invitation') : t('请发起人读取回执码','Show the response to the sender')}</h3>
        {new TextEncoder().encode(signal).length <= 2900 ?
          <PairCode signal={signal}/>
          : <p>{t('配对信息较长，请复制文本。','Signal too long for QR. Copy the text instead.')}</p>}
        <p className="muted">{t('保持页面打开，三分钟内完成配对和交换。','Leave this open. Finish pairing and sharing within three minutes.')}</p>
        <div className="hrow">
          <CopyButton value={signal} label={t('复制配对文本','Copy pairing text')}/>
          {stage === 'offer' && <button className="primary" onClick={()=>setStage('reply')}>{t('读取回执','Read response')}</button>}
        </div>
      </>}
      {(stage === 'connecting' || stage === 'transferring' || stage === 'preparing') &&
        <p className="hrow" role="status"><RefreshCw className="spin"/>
          {stage === 'transferring' ? t('传输并验证记录…','Transferring and verifying…') :
            stage === 'preparing' ? t('生成配对信息…','Preparing pairing code…') : t('正在连接…','Connecting…')}</p>}
      {typeof stage === 'object' && <>
        <h3 role="status"><Check/> {t('交换完成','Exchange complete')}</h3>
        <p>{t('已发送 '+count+' 条，本机新增 '+stage.received+' 条，已跳过重复记录。','Sent '+count+' records. Added '+stage.received+' here. Duplicates skipped.')}</p>
        <button className="primary" onClick={close}>{t('完成','Done')}</button>
      </>}
      {(stage === 'failed' || stage === 'timeout' || stage === 'large') && <>
        <p role="alert">{stage === 'large' ? t('超过 5,000 条或 8 MiB，请改用单篇讨论导出。','Over 5,000 records or 8 MiB. Export a thread instead.')
          : stage === 'timeout' ? t('配对已超时，请重新建立连接。','Pairing timed out. Start a new session.')
          : t('交换未完成。请核对配对码、网络和记录签名。如果局域网禁止设备互连，可改用文件。','Exchange incomplete. Check pairing codes, connectivity and signatures. On isolated Wi-Fi, try a file.')}</p>
        {stage !== 'large' && outgoing && count > 0 && <>
          <p className="muted">{t('可改用文件传递本次选中的 '+count+' 条记录。文件为明文，对方可在「节点与同步」中导入。','Save the '+count+' selected records as a plain text file. The recipient can import it in Node & sync.')}</p>
          <button className="primary" onClick={()=>exportRecords(outgoing)}>
            <FileDown/>{t('保存本次记录','Save selected records')}</button>
        </>}
        <button className="secondary" onClick={reset}>{t('重新开始','Start again')}</button>
      </>}
    </div>
  </Sheet>
}
