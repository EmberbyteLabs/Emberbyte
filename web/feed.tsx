import { useState } from 'react'
import { BadgeCheck, Bookmark, Clock3, Heart, MessageCircle, Share2, UserRoundMinus } from 'lucide-react'
import type { Entry, Topic } from '../shared/events.js'
import type { Thread } from '../shared/threads.js'
import { ReplyForm } from './compose'
import { Avatar, CopyButton, Sheet, dateLabel, topicName, useText, writeError } from './ui'
import type { Forum } from './useForum'

type Actions = {
  forum: Forum
  now: number
  visitAuthor: (record: Entry) => void
  visitTopic: (topic: Topic) => void
  share: (postId: string) => void
}

function Byline({ record, forum, visitAuthor, now, visitTopic }: Actions & { record: Entry }) {
  const t = useText()
  const date = new Date(record.created)
  return <div className="byline">
    <button className="author" onClick={() => visitAuthor(record)} title={record.author}>
      <Avatar id={record.author} size={32}/><bdi>{record.alias}</bdi>
      <BadgeCheck aria-label={t('签名已验证','Signature verified')}/>
    </button>
    <time dateTime={date.toISOString()} title={date.toLocaleString()}>{dateLabel(record.created, now, t)}</time>
    {!forum.nearbyOnly && record.author===forum.who && forum.pending.has(record.id) && <span className="pending"><Clock3/>{forum.device?t('待确认','Queued'):t('待同步','Pending')}</span>}
    {record.kind === 'post' && <button className="tag" onClick={() => visitTopic(record.topic)}>
      # {topicName(record.topic, t)}
    </button>}
  </div>
}

export function AuthorPanel({ forum, record, close }: { forum: Forum; record: Entry; close: () => void }) {
  const t = useText()
  const mine = forum.who === record.author
  return <Sheet title={t('作者签名','Author signature')} close={close}>
    <div className="stack">
      <div className="hrow"><Avatar id={record.author} size={48}/><strong><bdi>{record.alias}</bdi></strong>
        {mine && <span className="tag">{t('你','You')}</span>}</div>
      <p className="notice"><BadgeCheck/>{t('这条记录已通过此公钥的签名验证。昵称可能相同，请以完整公钥为准。','This key verifies the record. Compare full public keys. Names can be reused.')}</p>
      <div className="info-box"><b>{t('作者公钥','Author key')}</b><code>{record.author}</code>
        <CopyButton value={record.author} label={t('复制公钥','Copy key')}/></div>
      <div className="info-box"><b>{t('记录 ID','Record ID')}</b><code>{record.id}</code></div>
      {!mine && <button className="secondary" onClick={() => {forum.mute(record.author); close()}}>
        <UserRoundMinus/>{t('在本机屏蔽此作者','Mute this author locally')}</button>}
    </div>
  </Sheet>
}

export function Discussion({ thread, detail, ...actions }: Actions & { thread: Thread; detail?: boolean }) {
  const { post, replies, likes } = thread
  const { forum, share } = actions
  const t = useText()
  const saved = forum.saved.includes(post.id)
  const liked = likes.has(forum.who)
  const [sending, setSending] = useState(false)
  const [failed, setFailed] = useState('')
  const link = '#/post/' + post.id
  async function vote() {
    if (sending) return
    setSending(true)
    setFailed('')
    try { await forum.publish({kind: liked ? 'unlike' : 'like', target: post.id}) }
    catch (err) { setFailed(writeError(err,t)) } finally { setSending(false) }
  }
  return <article className={detail ? 'post detail' : 'post'}>
    <Byline {...actions} record={post}/>
    {detail
      ? <><h1 dir="auto">{post.title}</h1><p dir="auto" className="body-text">{post.body}</p></>
      : <a className="post-link" href={link}><h2 dir="auto">{post.title}</h2>
        <p dir="auto" className="body-text">{post.body}</p></a>}
    <div className="post-actions">
      <button className="minor like" onClick={vote} aria-pressed={liked} disabled={sending || forum.phase==='expired'}
        aria-label={liked ? t('取消点赞','Unlike') : t('点赞','Like')}><Heart/>{likes.size}</button>
      {detail
        ? <span className="minor"><MessageCircle/>{replies.length}</span>
        : <a className="minor" href={link} aria-label={t('打开回复','View replies')}><MessageCircle/>{replies.length}</a>}
      <button className="minor right" onClick={() => forum.bookmark(post.id)}
        aria-label={saved ? t('取消收藏','Remove bookmark') : t('收藏帖子','Bookmark post')} aria-pressed={saved}>
        <Bookmark/><span>{saved ? t('已收藏','Saved') : t('收藏','Save')}</span>
      </button>
      <button className="minor" onClick={() => share(post.id)} aria-label={t('分享讨论','Share thread')}>
        <Share2/><span>{t('分享','Share')}</span>
      </button>
    </div>
    {failed && <p role="alert">{failed}</p>}
    {detail && <section className="discussion">
      <h2>{t('回复','Replies')} <span className="muted">{replies.length}</span></h2>
      <ReplyForm forum={forum} target={post.id}/>
      {replies.map(record => <div className="reply" key={record.id}>
        <Byline {...actions} record={record}/>
        <p className="body-text" dir="auto">{record.body}</p>
      </div>)}
    </section>}
  </article>
}
