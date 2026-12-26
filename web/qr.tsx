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
