import { Camera, FileImage } from 'lucide-react'
import { useText } from './ui'
import { useLayoutEffect, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'

// Decode on the device. Nothing is uploaded and no ongoing camera permission is needed.
export async function photoText(file: File) {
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
    if (!code || code.data.length > 8192) throw new Error('Invalid code')
    return code.data
  } finally { image.close() }
}

// Dense connection offers can contain hundreds of characters. Avoid uneven
// QR squares on low-DPI screens by allocating whole device pixels per module.
export function PairCode({signal}:{signal:string}) {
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

export function ReadCode({ invite, submit, prefix='EMBERBYTE-PAIR-1 ' }: {prefix?:string;invite: boolean; submit: (value: string) => void}) {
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
    try {
      const text=await photoText(file)
      if (!text.startsWith(prefix)) throw new Error('Invalid pairing code')
      setValue(text)
    }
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
