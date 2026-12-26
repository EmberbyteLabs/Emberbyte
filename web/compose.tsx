import { useState, type FormEvent } from 'react'
import { Globe2, Send } from 'lucide-react'
import { PUBLIC } from '../shared/forum.js'
import { topics, type Topic } from '../shared/events.js'
import { Avatar, Sheet, topicName, useText, writeError } from './ui'
import type { Forum } from './useForum'

export function Composer({forum, initial, close, posted}: {
  forum: Forum; initial: Topic; close:()=>void; posted:(id:string)=>void
}) {
  const t = useText()
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [topic,setTopic] = useState(initial)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy || !title.trim() || !body.trim()) return
    setBusy(true)
    setError('')
    try {
      const record = await forum.publish({ kind:'post', topic, title:title.trim(), body:body.trim() })
      posted(record.id)
    } catch (err) { setError(writeError(err,t)) } finally { setBusy(false) }
  }
  function cancel() {
    if (busy) return
    if (!(title.trim() || body.trim()) || confirm(t('放弃尚未发布的内容？','Discard this draft?'))) close()
  }
  return <Sheet title={t('发布帖子','New post')} close={cancel}>
    <form className="compose" onSubmit={submit}>
      <div className="hrow"><Avatar id={forum.who}/><strong>{forum.alias}</strong>
        <select aria-label={t('频道','Channel')} value={topic} onChange={e=>setTopic(e.target.value as Topic)}>
          {topics.map(key=><option value={key} key={key}># {topicName(key,t)}</option>)}
        </select>
      </div>
      <input autoFocus value={title} onChange={e=>setTitle(e.target.value)}
        aria-label={t('标题','Title')} placeholder={t('给帖子起个标题','Post title')} maxLength={120} required/>
      <textarea value={body} onChange={e=>setBody(e.target.value)} rows={7} required maxLength={6000}
        aria-label={t('正文','Body')} placeholder={t('写下你的见闻、问题或想法…','Share a story, a question, or an idea…')}/>
      <div className="counter">{body.length} / 6000</div>
      <p className="notice"><Globe2/>{forum.forumId === PUBLIC
        ? t('发布到公共广场。互联网上的任何人都能阅读和保存，请勿填写隐私信息。','Anyone on the Internet can read and save this post. Keep private details out.')
        : t('这是公开帖子，联网同步后其他节点可以保留副本。请勿填写隐私信息。','This post is public. Other nodes can keep copies after sync. Avoid private information.')}</p>
      {forum.phase==='expired' && <p role="alert">{t('邀请码已失效，请复制草稿后重新扫码。','Invitation expired. Copy your draft and scan again.')}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="actions"><button type="button" className="secondary" onClick={cancel}>{t('取消','Cancel')}</button>
        <button className="primary" disabled={forum.phase==='expired' || !title.trim() || !body.trim() || busy}><Send/>
          {forum.phase==='online' ? t('发布','Publish') : t('保存待同步','Queue post')}</button>
      </div>
    </form>
  </Sheet>
}

export function ReplyForm({forum,target}: {forum:Forum;target:string}) {
  const t=useText()
  const [value,setValue]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function reply(e:FormEvent) {
    e.preventDefault()
    if (!value.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await forum.publish({kind:'reply',target,body:value.trim()})
      setValue('')
    } catch (err) { setError(writeError(err,t)) } finally { setBusy(false) }
  }
  return <form onSubmit={reply} className="reply-form">
    <textarea value={value} onChange={e=>setValue(e.target.value)} rows={3} maxLength={2000} required
      placeholder={t('写下公开回复…','Write a public reply…')} aria-label={t('回复内容','Reply text')}/>
    <div className="actions">
      {error && <span role="alert">{error}</span>}
      <button className="primary" disabled={forum.phase==='expired' || busy || !value.trim()}><Send/>
        {forum.phase==='online' ? t('发送回复','Send reply') : t('保存待同步','Queue reply')}</button>
    </div>
  </form>
}
