import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, Bookmark, ChevronRight, Compass, FileUp, Flame, Hash, Info, Layers3, MessageSquareText,
  Network, Plus, QrCode, Radio, ShieldCheck, RefreshCw, Search, SquarePen, UserRound, X, Clock3, RadioTower, ArrowUpRight
} from 'lucide-react'
import { topics, type Entry, type Topic } from '../shared/events.js'
import { ranked, threadsOf } from '../shared/threads.js'
import logo from '../assets/emberbyte.png'
import { useOffline } from './offline'
import { useForum, usePreference, type Forum } from './useForum'
import { Language, Avatar, topicName, type Text } from './ui'
import { NearbyPanel } from './nearby'
import { Composer } from './compose'
import { AboutPanel, IdentityPanel, NodePanel, SharePanel, statusName } from './panels'
import { AuthorPanel, Discussion } from './feed'

type View = 'all' | 'mine' | 'saved'
type Panel = 'compose' | 'identity' | 'node' | 'nearby' | 'about' | 'invite' | {share: string} | {author: Entry}
type Open = (panel: Panel) => void
const zh: Text = a => a
const en: Text = (_, b) => b

function Connection({ forum, t, open }: {forum: Forum; t: Text; open: Open}) {
  return <section className="connection">
    <div className="hrow"><RadioTower/><h2>{t('我的节点','My node')}</h2>
      <span className={'state right ' + forum.phase}>{statusName(forum.phase, t)}</span>
    </div>
    <code>{location.host}</code>
    <dl>
      <div><dt>{t('本机记录','Local records')}</dt><dd>{forum.records.length}</dd></div>
      <div><dt>{t('待同步','Pending')}</dt><dd>{forum.pending.size}</dd></div>
    </dl>
    <button className="secondary" onClick={() => open('node')}>
      <RefreshCw className={forum.syncing ? 'spin' : ''}/>{t('节点与同步','Node & sync')}<ChevronRight className="right"/>
    </button>
  </section>
}

function postId() {
  return /^#\/post\/([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1]
}

export function App() {
  const forum = useForum()
  const offline = useOffline()
  const [language, setLanguage] = usePreference<'zh' | 'en'>('language', 'zh')
  const t = language === 'zh' ? zh : en
  const [order, setOrder] = usePreference<'hot' | 'new'>('order', 'hot')
  const [view, setView] = useState<View>('all')
  const [topic, setTopic] = useState<Topic>()
  const [search, setSearch] = useState('')
  const [mobileSearch, setMobileSearch] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const [detail, setDetail] = useState(postId)
  const [panel, open] = useState<Panel>()
  const [welcomed, setWelcomed] = useState(false)
  const [now, setNow] = useState(Date.now)
  const [limit, setLimit] = useState(20)
  const close = () => open(undefined)
  const ready = !!forum.who
  useEffect(() => {
    const route = () => {
      setDetail(postId())
      setMobileSearch(false)
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', route)
    const timer = setInterval(() => setNow(Date.now()), 30000)
    return () => { window.removeEventListener('hashchange', route); clearInterval(timer) }
  }, [])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (!panel && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setMobileSearch(true)
        requestAnimationFrame(() => field.current?.focus())
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [panel])
  useEffect(() => {
    document.documentElement.lang = t('zh-CN', 'en')
    document.title = 'Emberbyte · ' + t('星星之火，可以燎原', 'A single spark can start a prairie fire')
  }, [t])
  useEffect(() => { setLimit(20) }, [view, topic, search, order])

  const threads = useMemo(() => {
    const muted = new Set(forum.muted)
    return threadsOf(forum.records.filter(record => !muted.has(record.author)), now)
  }, [forum.muted, forum.records, now])
  const current = detail && threads.find(thread => thread.post.id === detail)
  const query = search.trim().toLowerCase()
  const results = useMemo(() => {
    const saved = new Set(forum.saved)
    return ranked(threads.filter(({ post, replies }) => {
      if (view === 'mine' && post.author !== forum.who) return false
      if (view === 'saved' && !saved.has(post.id)) return false
      if (topic && post.topic !== topic) return false
      if (!query) return true
      return [post.title, post.body, post.alias, post.author, ...replies.flatMap(r => [r.body, r.alias])]
        .some(value => value.toLowerCase().includes(query))
    }), order)
  }, [forum.who, forum.saved, threads, query, order, topic, view])
  function back() {
    if (detail) location.hash = '/'
    window.scrollTo(0, 0)
  }
  function navigate(next: View, filter?: Topic) {
    back()
    setView(next)
    setTopic(filter)
    setSearch('')
    setMobileSearch(false)
  }
  const actions = {
    forum, now, visitAuthor: (author: Entry) => open({author}),
    visitTopic: (key: Topic) => navigate('all', key),
    share: (share: string) => open({share})
  }
  const names = {
    all: t('广场','Explore'), mine: t('我的帖子','My posts'), saved: t('我的收藏','Bookmarks')
  }
  const views = { all: Compass, mine: MessageSquareText, saved: Bookmark }
  const isHome = view === 'all' && !topic && !query && !detail
  const heading = query ? t('搜索结果','Search results') : topic ? '# ' + topicName(topic, t) : names[view]
  const channels = <>
    <button aria-pressed={!topic && view === 'all'} onClick={() => navigate('all')}>
      <Layers3/>{t('全部频道','All channels')}</button>
    {topics.map(key => <button key={key} aria-pressed={topic === key} onClick={() => navigate('all', key)}>
      <Hash/>{topicName(key, t)}</button>)}
  </>
  const noMatches = query || view === 'saved'
  return <Language.Provider value={t}>
    <header className={'topbar' + (mobileSearch ? ' searching' : '')}>
      <div className="wrap">
        <button className="brand" onClick={() => navigate('all')}><img src={logo} alt=""/>Emberbyte</button>
        <div className="search">
          <Search/>
          <input ref={field} type="search" aria-label={t('搜索本机讨论','Search locally')}
            placeholder={t('搜索帖子、回复或作者','Search posts, replies or authors')}
            value={search} onChange={e => {setSearch(e.target.value); if (detail) back()}}
            onKeyDown={e => {
              if (e.key === 'Escape') {setMobileSearch(false); setSearch(''); e.currentTarget.blur()}
              if (e.key === 'Enter') {e.currentTarget.blur(); setMobileSearch(false); back()}
            }}/>
          {search || mobileSearch
            ? <button className="icon" aria-label={t('清除搜索','Clear search')} onClick={() => {setSearch('');setMobileSearch(false)}}><X/></button>
            : <kbd>⌘ K</kbd>}
        </div>
        <div className="toolbar">
          <button className="only-mobile icon" onClick={() => {
            setMobileSearch(true)
            requestAnimationFrame(() => field.current?.focus())
          }} aria-label={t('搜索','Search')}><Search/></button>
          <button className="lang" onClick={() => setLanguage(t === zh ? 'en' : 'zh')}>{t('EN','中文')}</button>
          <button className="primary publish" disabled={!ready} onClick={() => open('compose')}>
            <SquarePen/>{t('发布帖子','New post')}</button>
          <button className="profile" aria-label={t('我的身份','My identity')} disabled={!ready}
            onClick={() => open('identity')}><Avatar id={forum.who} size={36}/></button>
        </div>
      </div>
    </header>

    <div className="wrap columns">
      <nav className="sidebar" aria-label={t('论坛导航','Forum navigation')}>
        {(Object.keys(views) as View[]).map(key => {
          const Icon = views[key]
          return <button key={key} aria-current={key === view && !topic ? 'page' : undefined}
            onClick={() => navigate(key)}><Icon/>{names[key]}</button>
        })}
        <hr/><h3>{t('频道','Channels')}</h3>
        {channels}
      </nav>
      <main>
        {isHome && <section className="hero">
          <h1>{t('星星之火，可以燎原','A single spark can start a prairie fire')}</h1>
          <p>{t('一个由社区共同运行的去中心化论坛','A community-run, decentralized forum.')}</p>
          <button onClick={() => open('about')}>{t('了解 Emberbyte','About Emberbyte')}<ArrowUpRight/></button>
        </section>}
        {offline.update && <button className="banner" onClick={() => {
          if (confirm(t('更新需要重新加载，未发送的草稿会丢失。继续？', 'Reload to update? Unsent drafts will be lost.'))) offline.update?.()
        }}><RefreshCw/>{t('新版本已就绪，点击更新','Update ready. Reload now')}<ChevronRight className="right"/></button>}
        {!detail && <nav className="channels only-mobile" aria-label={t('频道','Channels')}>
          {channels}
        </nav>}
        {(forum.registered || forum.temporary) && !welcomed && <div className="device-ready" role="status">
          <ShieldCheck/>
          <div><strong>{forum.temporary ? t('局域网临时身份','Temporary LAN identity') : t('设备身份已创建','Device identity ready')}</strong>
            <span>{forum.temporary ? t('HTTP 未加密，仅发布公开内容。','HTTP is unencrypted. Public posts only.') : t('无需邮箱和密码，可以直接发帖。','Start posting without an email or password.')}</span></div>
          <button className="minor" onClick={() => { setWelcomed(true); open('identity') }}>{t('改昵称','Edit name')}</button>
          <button className="icon" aria-label={t('收起提示','Dismiss')} onClick={()=>setWelcomed(true)}><X/></button>
        </div>}
        {forum.phase === 'error' ? <div className="empty" role="alert">
          <h2>{t('此环境无法安全保存身份','Identity storage unavailable')}</h2>
          <p>{t('请使用支持 Ed25519 的新版浏览器，允许站点存储，并通过 HTTPS 或本机回环地址访问。','Use a recent browser with Ed25519 and site storage enabled over HTTPS or a loopback address.')}</p>
          <button className="secondary" onClick={() => location.reload()}>{t('重试','Retry')}</button>
        </div> : !ready ? <div className="empty" role="status"><RefreshCw className="spin"/>{t('读取本机记录…','Loading records…')}</div>
        : <>
          {((forum.phase !== 'online' && forum.phase !== 'loading') || forum.pending.size > 0) &&
            <button className="banner" onClick={() => open('node')}>
              <Network/>{statusName(forum.phase,t)} · {forum.pending.size
                ? t(forum.pending.size+' 条记录已存本机，等待同步',forum.pending.size+' saved locally, pending sync')
                : t('显示本机记录','Showing local records')}<ChevronRight className="right"/>
            </button>}
          {detail ? <>
            <button className="back" onClick={back}><ArrowLeft/>{t('返回','Back')}</button>
            {current ? <Discussion key={detail} thread={current} detail {...actions}/> :
              <div className="empty"><h2>{t('本机暂时看不到这篇帖子','Thread unavailable here')}</h2>
                <p>{t('可能尚未同步，或你已屏蔽这位作者。','This post may be missing or its author muted.')}</p>
                <button className="secondary" onClick={() => open('node')}><Network/>{t('节点与同步','Node & sync')}</button>
              </div>}
          </> : <>
            <div className="list-head">
              <h2>{heading} <span>{results.length}</span></h2>
              <div className="sort">
                <button aria-pressed={order === 'hot'} onClick={() => setOrder('hot')}><Flame/>{t('热门','Hot')}</button>
                <button aria-pressed={order === 'new'} onClick={() => setOrder('new')}><Clock3/>{t('最新','New')}</button>
              </div>
            </div>
            {(query || view !== 'all' || topic) && <button className="filter" onClick={() => navigate('all')}>
              {query ? '“'+search+'”' : t('返回广场','Explore all')}<X/></button>}
            {results.slice(0,limit).map(thread => <Discussion key={thread.post.id} thread={thread} {...actions}/>)}
            {results.length > limit && <button className="secondary more" onClick={() => setLimit(limit + 20)}>
              {t('加载更多','Load more')}</button>}
            {!results.length && <div className="empty">
              <div className="empty-icon">{query ? <Search/> : view === 'saved' ? <Bookmark/> : <MessageSquareText/>}</div>
              <h2>{query ? t('没有匹配的讨论','No matches') : view === 'saved'
                ? t('还没有收藏','No bookmarks yet') : t('从第一篇帖子开始','Start the conversation')}</h2>
              <p>{query ? t('试试其他关键词，或回到广场搜索。','Try different words or search all channels.')
                : view === 'saved' ? t('点击帖子下方的收藏按钮，就能在这里找到它。','Save a post to find it here later.')
                : t('分享一个想法，或从朋友的文件里导入讨论。','Share an idea or import a discussion from a friend.')}</p>
              {noMatches ? <button className="secondary" onClick={() => navigate('all')}>{t('回到广场','Explore all')}</button>
                : <div className="hrow">
                  <button className="primary" onClick={() => open('compose')}><SquarePen/>{t('写帖子','Write a post')}</button>
                  <button className="secondary" onClick={() => open('node')}><FileUp/>{t('导入讨论','Import')}</button>
                </div>}
            </div>}
          </>}
        </>}
        <footer className="only-mobile">
          <button onClick={() => open('invite')}><QrCode/>{t('扫码邀请','Invite')}</button>
          <button onClick={() => open('about')}><Info/>{t('关于','About')}</button>
        </footer>
      </main>

      <aside>
        <Connection forum={forum} t={t} open={open}/>
        <button className="side-link" disabled={!ready} onClick={() => open('nearby')}><Radio/>{t('附近直连','Nearby exchange')}<ChevronRight className="right"/></button>
        <button className="side-link" onClick={() => open('invite')}><QrCode/>{t('扫码邀请','Invite')}<ChevronRight className="right"/></button>
        <button className="side-link" onClick={() => open('about')}><Info/>{t('关于 Emberbyte','About Emberbyte')}<ChevronRight className="right"/></button>
      </aside>
    </div>

    <nav className="bottom only-mobile" aria-label={t('主导航','Main navigation')}>
      <button aria-current={view === 'all' ? 'page' : undefined} onClick={() => navigate('all')}><Compass/>{names.all}</button>
      <button aria-current={view === 'saved' ? 'page' : undefined} onClick={() => navigate('saved')}><Bookmark/>{t('收藏','Saved')}</button>
      <button className="new" disabled={!ready} aria-label={t('发布帖子','New post')} onClick={() => open('compose')}><Plus/></button>
      <button onClick={() => open('node')}><Network/>{t('节点','Node')}</button>
      <button aria-current={view === 'mine' ? 'page' : undefined} onClick={() => navigate('mine')}><UserRound/>{t('我的帖子','Posts')}</button>
    </nav>

    {panel === 'compose' && <Composer forum={forum} initial={topic ?? 'general'} close={close}
      posted={id => {close();location.hash='/post/'+id}}/>}
    {panel === 'identity' && <IdentityPanel forum={forum} close={close}/>}
    {panel === 'node' && <NodePanel forum={forum} close={close} nearby={() => open('nearby')}/>}
    {panel === 'nearby' && <NearbyPanel forum={forum} close={close}/>}
    {panel === 'about' && <AboutPanel offline={offline} close={close}/>}
    {panel === 'invite' && <SharePanel forum={forum} close={close}/>}
    {typeof panel === 'object' && ('share' in panel
      ? <SharePanel forum={forum} postId={panel.share} close={close}/>
      : <AuthorPanel forum={forum} record={panel.author} close={close}/>)}
  </Language.Provider>
}
