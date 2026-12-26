import { createRoot } from 'react-dom/client'
import { PUBLIC } from '../shared/forum'
import { device } from './mode'
import { selectForum } from './local'
import { App } from './App'
import './style.css'
import './discussion.css'
import './responsive.css'

const root = createRoot(document.getElementById('root')!)
void (device ? Promise.resolve<typeof PUBLIC>(PUBLIC) : selectForum()).then(id => root.render(<App forumId={id}/>)).catch(() => {
  root.render(<main className="empty" role="alert">
    <p>连接节点后即可进入论坛。请检查网络或重新扫码。</p>
    <p>Connect to the node or scan the latest code to enter.</p>
    <button className="secondary" onClick={() => location.reload()}>重试 / Retry</button>
  </main>)
})
