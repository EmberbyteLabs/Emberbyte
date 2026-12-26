import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Archive as ArchiveIcon, ArrowLeft, Bookmark, ChevronDown, ChevronRight, Clock3, BookOpen, Flame, Info, Languages, MessageSquareText,
  Network, Plus, Radio, HardDrive, QrCode, RefreshCw, Search, SquarePen, X
} from 'lucide-react'
import { PUBLIC, type ForumId } from '../shared/forum.js'
import { topics, type Entry, type Topic } from '../shared/events.js'
import { ranked, threadsOf } from '../shared/threads.js'
import logo from '../assets/emberbyte.png'
import { publicSite } from './mode'
import { useSoftware } from './software'
import { useOffline } from './offline'
import { useBluetooth } from './bluetooth'
import { useRefresh } from './refresh'
import { useLinks } from './links'
import { useForum, usePreference } from './useForum'
import { Language, Avatar, Sheet, topicName, type Text } from './ui'
import { NearbyPanel } from './nearby'
import { Archive } from './archive'
import { ReceiveCard } from './card'
import { Composer } from './compose'
import { AboutPanel, IdentityPanel, NodePanel, SharePanel, statusName } from './panels'
import { AuthorPanel, Discussion } from './feed'

const Journal = lazy(()=>import('./journal'))

type View = 'all' | 'mine' | 'saved'
type Panel = 'card' | 'journal' | 'archive' | 'menu' | 'compose' | 'identity' | 'node' | 'nearby' | 'about' | 'invite' | {share: string} | {author: Entry}
const zh: Text = a => a
const en: Text = (_, b) => b

function postId() {
  return /^#\/post\/([A-Za-z0-9_-]{43})$/.exec(location.hash)?.[1]
}

export function App({forumId}: {forumId: ForumId}) {
  const forum = useForum(forumId)
  const offline = useOffline(!forum.paused)
  const links=useLinks(forum)
  const [language, setLanguage] = usePreference<'zh' | 'en'>('language', 'zh')
  const t = language === 'zh' ? zh : en
  const [order, setOrder] = usePreference<'hot' | 'new'>('order', 'hot')
  const [view, setView] = useState<View>('all')
  const [topic, setTopic] = useState<Topic>()
  const [search, setSearch] = useState('')
  const [searching, setSearching] = useState(false)
  const field = useRef<HTMLInputElement>(null)
  const [detail, setDetail] = useState(postId)
  const [incoming, setIncoming] = useState<string>()
  const [panel, open] = useState<Panel | undefined>(()=>location.hash==='#/updates' ? 'journal' : undefined)
  const software = useSoftware(forum.info,panel==='about'||panel==='journal')
  const [welcomed, setWelcomed] = useState(false)
  const [now, setNow] = useState(Date.now)
  const [limit, setLimit] = useState(20)
  const close = () => {
    if (location.hash==='#/updates') history.replaceState(null,'',location.pathname+location.search)
    open(undefined)
  }
  const ready = !!forum.who
  const bluetooth=useBluetooth(links,t,ready && forumId===PUBLIC)
  const refresh=useRefresh(forum,links,t,ready && !panel && !detail && !searching,bluetooth)
  const more=useRef<HTMLButtonElement>(null)
  const reading=useRef<{id:string;top:number;y:number}|undefined>(undefined)
  useEffect(() => {
    const takeCard=()=>{
      if (forumId!==PUBLIC || !location.hash.startsWith('#/carry/')) return false
      setIncoming(location.hash)
      history.replaceState(null,'',location.pathname+location.search)
      setDetail(undefined)
      open('card')
      return true
    }
    takeCard()
    const route = () => {
      if (takeCard()) return
      const next=postId()
      if (next && next!==reading.current?.id) reading.current=undefined
      setDetail(next)
      open(prev=>location.hash==='#/updates' ? 'journal' : prev==='journal' ? undefined : prev)
      setSearching(false)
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
        if (detail) location.hash = '/'
        setSearching(true)
        requestAnimationFrame(() => field.current?.focus())
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [panel, detail])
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
  useEffect(()=>{
    if (!more.current || detail || limit>=results.length || !('IntersectionObserver' in window)) return
    const observer=new IntersectionObserver(entries=>{
      if (entries.some(entry=>entry.isIntersecting)) setLimit(prev=>prev+20)
    },{rootMargin:'250px'})
    observer.observe(more.current)
    return ()=>observer.disconnect()
  },[limit,detail,results.length])
  // Keep the reader on the same thread, even if other posts arrived or
  // changed rank while its replies were open. Never persist reading history.
  useLayoutEffect(()=>{
    const anchor=reading.current
    if (detail || !anchor) return
    const index=results.findIndex(item=>item.post.id===anchor.id)
    if (index>=limit) {setLimit(index+1);return}
    reading.current=undefined
    const item=document.querySelector('a.post-link[href="#/post/'+anchor.id+'"]')?.closest('article')
    window.scrollTo(0,item ? window.scrollY+item.getBoundingClientRect().top-anchor.top : anchor.y)
  },[detail,limit,results])
  function back() {
    if (detail) location.hash = '/'
    window.scrollTo(0, 0)
  }
  function navigate(next: View, filter?: Topic) {
    reading.current=undefined
    back()
    setView(next)
    setTopic(filter)
    setSearch('')
    setSearching(false)
  }
  const actions = {
    forum, now, visitAuthor: (author: Entry) => open({author}),
    visitTopic: (key: Topic) => navigate('all', key),
    share: (share: string) => open({share})
  }
  const names = {
    all: t('广场','Explore'), mine: t('我的帖子','My posts'), saved: t('我的收藏','Bookmarks')
  }

  const shared = forum.forumId === PUBLIC
  const relays = forum.relays
  const localOnly = shared && relays?.configured===0
  const waiting = shared && !localOnly && forum.phase === 'online' && (!relays?.online || !!relays.pending || relays.full)
  const empty = !query && view === 'all' && !topic && !threads.length
  const filter = view !== 'all' || topic || query
  const focusSearch = () => { setSearching(true); requestAnimationFrame(() => field.current?.focus()) }
  const clearSearch = () => { setSearch(''); setSearching(false) }

  return <Language.Provider value={t}>
    <header className="topbar">
      <div className="wrap">
        <button className="brand" onClick={() => navigate('all')}><img src={logo} alt=""/>Emberbyte</button>
        <button className="invite" aria-label={t('扫码邀请','Invite')} onClick={() => open('invite')}>
          <QrCode/><span>{t('扫码邀请','Invite')}</span>
        </button>
        <button className="primary publish" disabled={!ready || forum.phase==='expired'} onClick={() => open('compose')} aria-label={t('发布帖子','New post')}>
          <Plus/>{t('发帖','Post')}</button>
        <button className={'profile ' + (waiting ? 'waiting' : forum.phase)} aria-label={t('菜单','Menu')} aria-haspopup="dialog"
          title={forum.alias+' · '+(waiting ? t('等待公共同步','Waiting for relays') : statusName(forum.phase,t))} onClick={() => open('menu')}>
          <Avatar id={forum.who} size={35}/>
        </button>
      </div>
    </header>
    <main className="wrap" onClickCapture={event=>{
      if (detail || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || !(event.target instanceof Element)) return
      const link=event.target.closest<HTMLAnchorElement>('a[href^="#/post/"]')
      const card=link?.closest('article')
      if (!card || !link || !/^#\/post\/[A-Za-z0-9_-]{43}$/.test(link.hash)) return
      reading.current={id:link.hash.slice(7),top:card.getBoundingClientRect().top,y:window.scrollY}
    }}>
      {refresh.message && <div className="refresh-note" role="status">{refresh.message}</div>}
      {software.release?.newer && <button className="banner" onClick={()=>open('about')}>
        <RefreshCw/>{t('新版安装包','New version')} · {software.release.version}<ChevronRight className="right"/>
      </button>}
      {offline.update && <button className="banner" onClick={() => {
        if (confirm(t('更新需要重新加载，未发送的草稿会丢失。继续？', 'Reload to update? Unsent drafts will be lost.'))) offline.update?.()
      }}><RefreshCw/>{t('新版本已就绪，点击更新','Update ready. Reload now')}<ChevronRight className="right"/></button>}
      {forum.temporary && shared && (forum.phase==='expired'||forum.phase==='offline') ?
        <a className="banner" href={publicSite} rel="noreferrer" target="_blank">
          {t('打开独立版，离开局域网也能使用。临时身份与待发记录留在此页。','Open the standalone app on any network. Your temporary identity and queue stay here.')}<ChevronRight/>
        </a> : forum.temporary && !welcomed && <div className="lan-notice" role="status">
        <span>{t('局域网临时身份','Temporary LAN identity')}</span> · {t('HTTP 未加密，仅发布公开内容','Unencrypted HTTP. Public posts only.')}
        <button className="icon right" aria-label={t('收起提示','Dismiss')} onClick={()=>setWelcomed(true)}><X/></button>
      </div>}
        {forum.phase === 'error' ? <div className="empty" role="alert">
          <h2>{t('此环境无法安全保存身份','Identity storage unavailable')}</h2>
          <p>{t('请允许本机存储并使用新版浏览器。网页请通过 HTTPS 或本机回环地址访问。','Allow site storage and use a current browser. For the web version use HTTPS or loopback.')}</p>
          <button className="secondary" onClick={() => location.reload()}>{t('重试','Retry')}</button>
        </div> : !ready ? <div className="empty" role="status"><RefreshCw className="spin"/>{t('读取本机记录…','Loading records…')}</div>
        : <>
          {!forum.nearbyOnly && ((forum.phase !== 'online' && forum.phase !== 'loading') || forum.pending.size > 0) &&
            <button className="banner" onClick={() => open('node')}>
              <Network/>{statusName(forum.phase,t)} · {forum.pending.size
                ? forum.device ? t(forum.pending.size+' 条记录已存本机，等待联网确认',forum.pending.size+' saved, awaiting online confirmation')
                  : t(forum.pending.size+' 条记录已存本机，等待同步',forum.pending.size+' saved locally, pending sync')
                : t('显示本机记录','Showing local records')}<ChevronRight className="right"/>
            </button>}
          {shared && !forum.temporary && <div className="offline-tools">
            {forum.phase === 'online' && !forum.pending.size &&
              <button className="minor" onClick={()=>open('node')}>
                <Network/>{t('公共广场','Public forum')} · {localOnly ? t('仅附近交流','Nearby only') : relays?.full ? t('节点已满','Node full')
                  : !relays?.online ? t('中继未连接，正在重试','Relays offline, retrying')
                  : relays.pending ? t(relays.pending+' 条待中继确认',relays.pending+' awaiting relay confirmation')
                  : t('已连接','Connected')}
              </button>}
            {forum.nearbyOnly && !links.items.length && <button className="minor" onClick={()=>open('node')}>
              <Radio/>{t('仅附近交流','Nearby only')}</button>}
            {links.items.length>0 && <button className="minor linked" aria-label={t('附近设备','Nearby devices')} onClick={()=>open('nearby')}>
              <Radio/>{links.items.some(item=>item.ready)
                ? t('附近已连接 · '+links.items.filter(item=>item.ready).length,'Nearby · '+links.items.filter(item=>item.ready).length)
                : t('正在连接附近设备','Connecting nearby')}</button>}
            <button className="minor" onClick={()=>open('about')}><HardDrive/>{offline.available
              ? t('离线就绪','Offline ready') : offline.failed ? t('检查离线文件','Check offline files') : t('准备离线…','Preparing…')}</button>
          </div>}
          {detail ? <>
            <button className="back" onClick={back}><ArrowLeft/>{t('返回','Back')}</button>
            {current ? <Discussion key={detail} thread={current} detail {...actions}/> :
              <div className="empty"><h2>{t('本机暂时看不到这篇帖子','Thread unavailable here')}</h2>
                <p>{t('可能尚未同步，或你已屏蔽这位作者。','This post may be missing or its author muted.')}</p>
                <button className="secondary" onClick={() => open('node')}><Network/>{t('节点与同步','Node & sync')}</button>
              </div>}
          </> : <>

          <nav className="list-head" aria-label={t('讨论筛选','Feed controls')}>
            {searching ? <div className="search">
              <Search/>
              <input type="search" autoFocus ref={field} value={search}
                aria-label={t('搜索本机讨论','Search locally')}
                placeholder={t('搜索帖子、回复或作者','Search posts, replies or authors')}
                onChange={e=>setSearch(e.target.value)} onKeyDown={e=>{
                  if (e.key==='Escape') clearSearch()
                  if (e.key==='Enter') e.currentTarget.blur()
                }}/>
              <button className="icon" aria-label={t('清除搜索','Clear search')} onClick={clearSearch}><X/></button>
            </div> : <>
              <button className="tab" aria-pressed={order==='hot'} onClick={()=>setOrder('hot')}><Flame/>{t('热门','Hot')}</button>
              <button className="tab" aria-pressed={order==='new'} onClick={()=>setOrder('new')}><Clock3/>{t('最新','New')}</button>
              <div className="channel-picker">
                {topic ? topicName(topic,t) : t('全部频道','Channels')}<ChevronDown/>
                <select aria-label={t('筛选频道','Filter channel')} value={topic ?? ''}
                  onChange={e=>e.target.value==='updates' ? open('journal') : setTopic((e.target.value || undefined) as Topic | undefined)}>
                  <option value="">{t('全部频道','All channels')}</option>
                  <option value="updates">{t('开发日志','Developer log')}</option>
                  {topics.map(key=><option key={key} value={key}>{topicName(key,t)}</option>)}
                </select>
              </div>
              <button className="icon refresh-feed" aria-label={t('刷新帖子','Refresh feed')} disabled={refresh.running} onClick={()=>void refresh.run()}>
                <RefreshCw className={refresh.running?'spin':''}/></button>
              <button className="icon" aria-label={t('搜索','Search')} onClick={focusSearch}><Search/></button>
            </>}
          </nav>
          {filter && <div className="active-filter">
            <h2>{query ? t('搜索结果','Search results') : topic ? '# '+topicName(topic,t) : names[view]} · {results.length}</h2>
            <button className="icon" aria-label={t('清除筛选','Clear filters')} onClick={()=>navigate('all')}><X/></button>
          </div>}
          {results.slice(0,limit).map(thread=><Discussion key={thread.post.id} thread={thread} {...actions}/>)}
          {results.length > limit && <button ref={more} className="secondary more" onClick={() => setLimit(limit + 20)}>
            {t('加载更多','Load more')}</button>}
          {!results.length && <section className="empty">
            {empty && <div className="landscape" aria-hidden="true"/>}
            <h1>{query ? t('没有匹配的讨论','No matches') : view==='saved'
              ? t('还没有收藏','No bookmarks yet') : empty ? t('星星之火，可以燎原','A single spark can start a prairie fire')
              : t('这里还没有帖子','No posts here yet')}</h1>
            <p>{query ? t('试试其他关键词。','Try a different search.')
              : view==='saved' ? t('收藏过的帖子会出现在这里。','Saved posts will appear here.')
              : empty && shared ? t('在这里发帖，所有人都能看到','Anyone can read what you share here')
              : t('从第一篇帖子开始','Start the conversation')}</p>
            {query || view==='saved'
              ? <button className="secondary" onClick={()=>navigate('all')}>{t('回到广场','Explore all')}</button>
              : <button className="primary" disabled={forum.phase==='expired'} onClick={()=>open('compose')}><SquarePen/>{t('写帖子','Write a post')}</button>}
          </section>}
        </>}
      </>}
    </main>

    {panel==='menu' && <Sheet title={t('菜单','Menu')} close={close}>
      <nav className="account-menu">
        <button disabled={!ready} onClick={()=>open('identity')} aria-label={t('我的身份','My identity')}>
          <Avatar id={forum.who} size={42}/><span><strong>{forum.alias}</strong>
            <small>{forum.temporary ? t('临时身份','Temporary identity') : t('设备身份','Device identity')} · {t('改昵称','Edit name')}</small></span><ChevronRight className="right"/>
        </button>
        <hr/>
        <button onClick={()=>{close();navigate('mine')}}><MessageSquareText/>{names.mine}</button>
        <button onClick={()=>{close();navigate('saved')}}><Bookmark/>{names.saved}</button>
        {shared && !forum.temporary && <button onClick={()=>open('archive')}><ArchiveIcon/>{t('本地旧帖','Local archive')}</button>}
        <hr/>
        <button onClick={()=>open('node')} aria-label={t('节点与同步','Node & sync')}><Network/>{t('节点与同步','Node & sync')}
          <small className="right">{forum.nearbyOnly?t('仅附近交流','Nearby only'):statusName(forum.phase,t)}</small></button>
        <button onClick={()=>{setLanguage(language === 'zh' ? 'en' : 'zh');close()}}><Languages/>{t('English','简体中文')}</button>
        <button onClick={()=>open('journal')}><BookOpen/>{t('开发日志','Developer log')}</button>
        <button onClick={()=>open('about')}><Info/>{t('关于 Emberbyte','About Emberbyte')}</button>
      </nav>
    </Sheet>}
    {panel === 'compose' && <Composer forum={forum} initial={topic ?? 'general'} close={close}
      posted={id => {close();location.hash='/post/'+id}}/>}
    {panel === 'journal' && <Suspense fallback={<Sheet title={t('开发日志','Developer log')} close={close}>…</Sheet>}>
      <Journal records={forum.records} close={close}/>
    </Suspense>}
    {panel === 'archive' && <Archive owner={forum.info?.shareKey} close={close}/>}
    {panel === 'identity' && <IdentityPanel forum={forum} close={close}/>}
    {panel === 'node' && <NodePanel forum={forum} bluetooth={bluetooth} checkNearby={links.sync} close={close} nearby={() => open('nearby')}/>}
    {panel === 'nearby' && <NearbyPanel forum={forum} links={links} bluetooth={bluetooth} close={close} scan={shared?()=>{setIncoming(undefined);open('card')}:undefined}/>}
    {panel === 'card' && <ReceiveCard forum={forum} initial={incoming} close={close}/>}
    {panel === 'about' && <AboutPanel software={software} offline={offline} close={close}/>}
    {panel === 'invite' && <SharePanel forum={forum} close={close} nearby={shared && !forum.temporary ? ()=>open('nearby'):undefined}/>}
    {typeof panel === 'object' && ('share' in panel
      ? <SharePanel forum={forum} postId={panel.share} close={close}/>
      : <AuthorPanel forum={forum} record={panel.author} close={close}/>)}
  </Language.Provider>
}
