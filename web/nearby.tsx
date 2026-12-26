import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Camera, Check, FileDown, FileImage, QrCode, Radio, RefreshCw, ShieldAlert } from 'lucide-react'
import { QRCodeSVG } from 'qrcode.react'
import { exportRecords } from './panels'
import { Pair, type PairProgress } from './pair'
import { exportBundle } from './local'
import { CopyButton, Sheet, useText } from './ui'
import type { Forum } from './useForum'
import './nearby.css'

// Decode on the device. Nothing is uploaded and no ongoing camera permission is needed.
async function photoText(file: File) {
  if (file.size > 16 * 1024 * 1024 || !file.type.startsWith('image/')) throw new Error('Invalid image')
  const {default: jsQR} = await import('jsqr')
  const image = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 1500 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const {data, width, height} = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const code = jsQR(data, width, height, {inversionAttempts: 'dontInvert'})
    if (!code || code.data.length > 8192 || !code.data.startsWith('EMBERBYTE-PAIR-1 ')) throw new Error('Invalid code')
    return code.data
  } finally { image.close() }
}

// Dense connection offers can contain hundreds of characters. Avoid uneven
// QR squares on low-DPI screens by allocating whole device pixels per module.
function PairCode({signal}:{signal:string}) {
  const ref = useRef<SVGSVGElement>(null)
  const [size,setSize] = useState(300)
  useLayoutEffect(()=>{
    const image = ref.current!
    const frame = image.parentElement!
    const fit = () => {
      const ratio = window.devicePixelRatio || 1
      const cells = image.viewBox.baseVal.width
      const available = Math.min(360,frame.clientWidth)
      const unit = Math.floor(available * ratio / cells)
      setSize(unit >= 3 ? unit * cells / ratio : available)
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(frame)
    return () => observer.disconnect()
  },[signal])
  return <div className="qr"><QRCodeSVG ref={ref} size={size} value={signal} marginSize={4} level="L" boostLevel={false}/></div>
}

function ReadCode({ invite, submit }: {invite: boolean; submit: (value: string) => void}) {
  const t = useText()
  const [value, setValue] = useState('')
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const photo = useRef<HTMLInputElement>(null)
  const saved = useRef<HTMLInputElement>(null)
  async function read(input: HTMLInputElement) {
    const file = input.files?.[0]
    if (!file || busy) return
    input.value = ''
    setBusy(true)
    setError(false)
    setValue('')
    try { setValue(await photoText(file)) }
    catch { setError(true) } finally { setBusy(false) }
  }
  return <>
    <h3>{invite ? t('读取对方的邀请码','Read the invitation') : t('读取对方的回执码','Read the response')}</h3>
    <p className="muted">{t('拍下完整二维码，或直接粘贴对方的配对文本。照片仅在本机读取。','Photograph the whole code or paste the pairing text. Photos are processed locally.')}</p>
    <input hidden type="file" ref={photo} accept="image/*" capture="environment" onChange={e=>void read(e.currentTarget)}/>
    <input hidden type="file" ref={saved} accept="image/*" onChange={e=>void read(e.currentTarget)}/>
    <div className="hrow">
      <button className="secondary" onClick={()=>photo.current?.click()} disabled={busy}><Camera/>{t('拍照扫码','Take photo')}</button>
      <button className="secondary" onClick={()=>saved.current?.click()} disabled={busy}><FileImage/>{t('选择图片','Use image')}</button>
    </div>
    <textarea maxLength={8192} spellCheck={false} disabled={busy} value={value} onChange={e=>setValue(e.target.value)}
      aria-label={t('对方的配对文本','Peer pairing text')} placeholder={t('在此粘贴配对文本…','Paste pairing text…')}/>
    {error && <p role="alert">{t('没有读到配对码。请重拍清晰的正面照片或复制文本。','Code not detected. Try a clear front-facing photo or copy the text.')}</p>}
    <button className="primary" disabled={busy || !value.trim()} onClick={()=>submit(value)}>
      {invite ? t('生成回执码','Create response') : t('连接并交换','Connect & exchange')}</button>
  </>
}

type Stage = 'start' | 'incoming' | 'offer' | 'answer' | 'reply' | 'preparing' | 'connecting' | 'large' | PairProgress

export function NearbyPanel({forum,close}: {forum: Forum; close:()=>void}) {
  const t = useText()
  const [stage, setStage] = useState<Stage>('start')
  const [signal, setSignal] = useState('')
  const [includePending, setIncludePending] = useState(false)
  const [outgoing, setOutgoing] = useState<Uint8Array<ArrayBuffer>>()
  const [count, setCount] = useState(0)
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

  return <Sheet title={t('附近直连','Nearby exchange')} close={close}>
    <div className="stack pairing">
      {stage === 'start' && <>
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
