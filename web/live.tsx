import { useEffect, useRef, useState } from 'react'
import { Link2, Radio } from 'lucide-react'
import { Lan, livePrefix, type Links } from './links'
import { PairCode, ReadCode } from './qr'
import { CopyButton, useText } from './ui'

type Step='start'|'offer'|'incoming'|'reply'|'answer'|'busy'|'failed'
export function LivePair({links,close,back}:{links:Links;close:()=>void;back:()=>void}) {
  const t=useText()
  const [step,setStep]=useState<Step>('start')
  const [hint,setHint]=useState('')
  const [signal,setSignal]=useState('')
  const pending=useRef<Lan|undefined>(undefined)
  useEffect(()=>()=>{pending.current?.close();pending.current=undefined},[])
  function fail(){
    pending.current?.close()
    pending.current=undefined
    setStep('failed')
  }
  async function make(offer?:string) {
    setStep('busy')
    try {
      const session=new Lan(pipe=>{
        if (pending.current!==session) return pipe.close()
        pending.current=undefined
        if (links.join(pipe)) close()
        else fail()
      },fail)
      pending.current=session
      const description=await session.signal(offer,hint.trim())
      if (session!==pending.current) return
      setSignal(description)
      setStep(offer?'answer':'offer')
    } catch {fail()}
  }
  async function finish(text:string) {
    setStep('busy')
    try {await pending.current!.answer(text)}
    catch {fail()}
  }
  return <>
    {step==='start' && <>
      <h3><Radio/> {t('同一 Wi-Fi','Same Wi-Fi')}</h3>
      <p>{t('两台设备连同一个热点或 Wi-Fi，互扫一次，之后新帖会自动同步。','Use the same Wi-Fi or hotspot without Internet. Exchange invitation and response codes. Keep posting and forwarding to up to four neighbors.')}</p>
      <p className="notice">{t('开始后持续共享未屏蔽的公开记录，包含待发和后续新增内容。对方可看到网络地址并转发。仅与信任的人连接。','Starting shares unmuted public records including the queue and future posts. Peers can see your network address and forward posts. Connect only to trusted people.')}</p>
      <details>
        <summary>{t('无法连接？','Trouble connecting?')}</summary>
        <p className="muted">{t('若路由器不支持本地设备名，可选填自己的 Wi-Fi IPv4 地址。它只会出现在本次面对面交换码里，切勿公开。','If local names fail, optionally share your own Wi-Fi IPv4 address in this code only. Keep the code private.')}</p>
        <input value={hint} aria-label={t('本机局域网地址','Local address')} onChange={event=>setHint(event.target.value)} maxLength={15} placeholder="192.168.…" autoComplete="off"/>
      </details>
      <div className="hrow">
        <button className="primary" onClick={()=>void make()}><Link2/>{t('出示我的码','Show my code')}</button>
        <button className="secondary" onClick={()=>setStep('incoming')}>{t('扫对方的码','Scan their code')}</button>
      </div>
    </>}
    {(step==='incoming'||step==='reply') && <ReadCode invite={step==='incoming'} prefix={livePrefix}
      submit={text=>void (step==='incoming'?make(text):finish(text))}/>}
    {(step==='offer'||step==='answer') && <>
      <h3>{step==='offer'?t('请对方扫这个码','Show the invitation'):t('让对方也扫一下','Show the response')}</h3>
      {new TextEncoder().encode(signal).length<=2900 ? <PairCode signal={signal}/> :
        <p>{t('信息较长，请复制配对文本。','Long signal. Copy the pairing text instead.')}</p>}
      <p className="muted">{t('请在 3 分钟内完成。关闭此窗口将取消未完成的配对。','Pair within three minutes. Closing now cancels an unfinished pairing.')}</p>
      <div className="hrow">
        <CopyButton value={signal} label={t('复制配对文本','Copy pairing text')}/>
        {step==='offer' && <button className="primary" onClick={()=>setStep('reply')}>{t('扫对方的码','Read response')}</button>}
      </div>
    </>}
    {step==='busy' && <p role="status">{t('正在连接…','Connecting…')}</p>}
    {step==='failed' && <p role="alert">{t('未连接。可改用扫码收帖，或在“无法连接？”中填入本机 Wi-Fi 地址重试。','Unable to connect. Check local reachability or use an offline post code.')}</p>}
    <button className="minor" onClick={back}>{t('返回','Back to nearby exchange')}</button>
  </>
}
