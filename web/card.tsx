import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, FileImage, ScanLine, ShieldCheck } from 'lucide-react'
import { cards, CardReader } from '../shared/card.js'
import type { Post } from '../shared/events.js'
import { exportBundle } from './local'
import { PairCode, photoText } from './qr'
import { publicSite } from './mode'
import { Sheet, useText, writeError } from './ui'
import type { Forum } from './useForum'

export function SendCard({post,back}:{post:Post;back:()=>void}) {
  const t=useText()
  const frames=useMemo(()=>cards(post),[post])
  const [page,setPage]=useState(0)
  return <div className="stack pairing">
    <h3>{post.title}</h3>
    <p>{t('让对方打开「扫码邀请 → 当面收帖 → 扫码收帖」。二维码内含公开正文和签名，不需要网络。','Use Nearby exchange → Scan a post on the other device. Codes carry the public post and signature offline.')}</p>
    <PairCode signal={publicSite+frames[page]}/>
    {frames.length>1 ? <div className="hrow">
      <button className="secondary" disabled={!page} onClick={()=>setPage(page-1)}>{t('上一张','Previous')}</button>
      <strong>{page+1} / {frames.length}</strong>
      <button className="secondary" disabled={page===frames.length-1} onClick={()=>setPage(page+1)}>{t('下一张','Next')}</button>
    </div> : <p className="muted">{t('也能用相机直接打开已缓存的长期入口。链接可能保留在浏览历史中。','The system camera can open the cached permanent site. The link may remain in browser history.')}</p>}
    <p className="notice">{t('看到全部码的人可读到原帖并继续转发，不含回复和私钥。','Anyone with the complete set can read and forward the post. Replies and private keys are excluded.')}</p>
    <button className="minor" onClick={back}>{t('返回网址二维码','Back to the link')}</button>
  </div>
}

export function ReceiveCard({forum,initial,close}:{forum:Forum;initial?:string;close:()=>void}) {
  const t=useText()
  const file=useRef<HTMLInputElement>(null)
  const camera=useRef<HTMLInputElement>(null)
  const reader=useRef(new CardReader())
  const [post,setPost]=useState<Post>()
  const [progress,setProgress]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  const known=post && forum.records.some(item=>item.id===post.id)
  function reset() {
    reader.current=new CardReader()
    setPost(undefined)
    setProgress('')
    setError('')
  }
  async function read(input:File|string) {
    setBusy(true)
    setError('')
    const session=reader.current
    try {
      const value=await session.add(typeof input==='string'?input:await photoText(input))
      if (reader.current!==session) return
      if (value) setPost(value)
      else setProgress(t('已收 '+session.count+' / '+session.total+'，请扫第 '+session.next+' 张',
        session.count+' / '+session.total+' received. Scan part '+session.next))
    } catch {setError(t('无法验证这张码。请扫描同一篇帖子的完整离线码。','Cannot verify this code. Scan the correct set for one post.'))}
    finally {setBusy(false)}
  }
  useEffect(()=>{
    if (initial) void read(initial)
  },[initial])
  function choose(el:HTMLInputElement) {
    const picked=el.files?.[0]
    el.value=''
    if (picked && !busy) void read(picked)
  }
  async function accept() {
    if (!post || busy || !forum.who) return
    setBusy(true)
    try {
      if (!known) await forum.receive(new Blob([exportBundle([post])]))
      close()
      location.hash='/post/'+post.id
    } catch (err) {setError(writeError(err,t))}
    finally {setBusy(false)}
  }
  return <Sheet title={t('扫码收帖','Scan a post')} close={close}>
    <div className="stack">
      {post ? <>
        <p className="hrow"><ShieldCheck/>{t('原帖签名已验证','Original signature verified')} · <bdi>{post.alias}</bdi></p>
        <code>{post.author}</code>
        <h3 dir="auto">{post.title}</h3>
        <p className="archive-text" dir="auto">{post.body}</p>
        {known ? <p>{t('本机已有此帖。','Already saved on this device.')}</p> :
          <p className="notice">{t('保存后按你的同步设置转发，内容可能进入公共广场。','Saving may forward this post to the public forum according to your sync settings.')}</p>}
        <button className="primary" onClick={()=>void accept()} disabled={!forum.who || busy}>
          {known?t('打开原帖','Open post'):t('保存并查看','Save and open')}</button>
      </> : <>
        <h3><ScanLine/> {t('不用网络，直接读到正文','Read the message without a network')}</h3>
        <p>{t('请对方打开「分享讨论 → 出示离线帖码」。按提示拍下每一张。只在本机解码，确认后才保存。','Ask for Share thread → Show offline post. Capture each code. Scanning is local. Confirm before saving.')}</p>
        <input hidden type="file" ref={camera} capture="environment" accept="image/*" onChange={e=>choose(e.target)}/>
        <input hidden type="file" ref={file} accept="image/*" onChange={e=>choose(e.target)}/>
        <div className="hrow">
          <button className="primary" disabled={busy} onClick={()=>camera.current?.click()}><Camera/>{t('拍照扫码','Take photo')}</button>
          <button className="secondary" disabled={busy} onClick={()=>file.current?.click()}><FileImage/>{t('选择图片','Use image')}</button>
        </div>
        {progress && <p role="status">{progress}</p>}
      </>}
      {!!error && <p role="alert">{error}</p>}
      {(error || progress || post) && <button className="minor" disabled={busy} onClick={reset}>{t('重新扫描','Start over')}</button>}
    </div>
  </Sheet>
}
