import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import { Check, Copy, X } from 'lucide-react'
import { Limited } from '../shared/limits.js'
import type { Topic } from '../shared/events.js'
import { useState } from 'react'

export type Text = (zh:string, en:string) => string
export const Language = createContext<Text>((zh) => zh)
export const useText = () => useContext(Language)
export function writeError(error:unknown,t:Text) {
  if (!(error instanceof Limited)) return t('保存失败，请检查内容和存储空间。','Could not save. Check the text and storage.')
  if (error.duplicate) return t('内容和刚才重复，暂未发送。','You just sent this message. Duplicate skipped.')
  return t('操作太频繁，请在 '+error.seconds+' 秒后重试。','Slow down. Try again in '+error.seconds+' seconds.')
}
export function topicName(key: Topic, t: Text) {
  return {
    general: t('闲谈', 'Lounge'), community: t('邻里', 'Community'),
    tech: t('技术', 'Tech'), help: t('互助', 'Help'), ideas: t('想法', 'Ideas')
  }[key]
}

export function dateLabel(ts: number, now: number, t: Text) {
  const elapsed = (now - ts) / 60000
  if (elapsed < 1) return t('刚刚','Just now')
  if (elapsed < 60) return t(Math.floor(elapsed)+' 分钟前',Math.floor(elapsed)+'m ago')
  if (elapsed < 1440) return t(Math.floor(elapsed/60)+' 小时前',Math.floor(elapsed/60)+'h ago')
  return new Date(ts).toLocaleDateString(t('zh-CN','en'), {month:'short', day:'numeric', year:'numeric'})
}

export function Avatar({ id, size = 35 }: {id:string; size?:number}) {
  const palette = ['#a23d22','#34715f','#5a579b','#1b6281','#975121','#965063','#405c91']
  const color = palette[id.charCodeAt(0) % palette.length] || '#555'
  const pixels = []
  for (let y=0;y<5;y++) {
    for (let x=0;x<5;x++) {
      if (id.charCodeAt(y*3+Math.min(x,4-x)+1) % 2) {
        pixels.push(<rect key={5*y+x} x={x+2} y={y+2} width="1" height="1"/>)
      }
    }
  }
  return <svg width={size} height={size} viewBox="0 0 9 9" fill={color} aria-hidden="true" className="avatar">
    <rect width="9" height="9" rx="4.5" opacity=".14"/>{pixels}
  </svg>
}

export function Sheet({title, close, children}: {title:string; close:()=>void; children:ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const t = useText()
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  return <dialog ref={dialog} onCancel={e => {e.preventDefault();close()}} aria-labelledby="sheet-title">
    <header className="sheet-head"><h2 id="sheet-title">{title}</h2>
      <button className="icon" aria-label={t('关闭','Close')} onClick={close}><X/></button>
    </header>
    <div className="sheet-body">{children}</div>
  </dialog>
}

export function CopyButton({value, label}: {value:string; label:string}) {
  const t = useText()
  const [copied,setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(()=>setCopied(false),2000)
    } catch { window.prompt(label, value) }
  }
  return <button type="button" className="secondary" onClick={copy}>{copied ? <Check/> : <Copy/>}
    {copied ? t('已复制','Copied') : label}</button>
}
