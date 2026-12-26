import { useEffect, useState } from 'react'
import { ArrowDownToLine, ShieldCheck } from 'lucide-react'
import type { NodeInfo } from '../shared/network.js'
import { useText } from './ui'
import { version } from '../package.json'

type Summary = NonNullable<NodeInfo['release']>

// Load the release verifier on demand. An unverified node hint never produces
// a new-version prompt.
export function useSoftware(info:NodeInfo|undefined,about:boolean) {
  const candidate = info?.release
  const [release,setRelease] = useState<Summary>()
  const [failed,setFailed] = useState(false)
  const check = !!candidate && (about || candidate.newer)
  useEffect(()=>{
    if (!candidate || !check) { setRelease(undefined); setFailed(false); return }
    const controller = new AbortController()
    import('./releases').then(api=>api.check(candidate,controller.signal)).then(verified=>{
      if (!controller.signal.aborted) { setRelease(verified); setFailed(false) }
    }).catch(()=>{
      if (!controller.signal.aborted) { setRelease(undefined); setFailed(true) }
    })
    return ()=>controller.abort()
  },[check,candidate?.version,candidate?.digest,candidate?.cached])
  return {
    release:release?.digest===candidate?.digest ? release : undefined,
    owner:info?.shareKey, failed
  }
}

export function Software({state}:{state:ReturnType<typeof useSoftware>}) {
  const t = useText()
  const {release,owner,failed}=state
  const [busy,setBusy] = useState(false)
  const [result,setResult] = useState<'done'|'failed'>()
  async function save(current:Summary) {
    if (busy) return
    setBusy(true)
    setResult(undefined)
    try {
      const api = await import('./releases')
      await api.download(current,owner)
      setResult('done')
    } catch { setResult('failed') }
    finally { setBusy(false) }
  }
  return <>
    <h3><ShieldCheck/>{t('程序版本','Software')} · {version}</h3>
    {release && <div className="stack info-box">
      <strong>{release.newer ? t('发现新版','New version') : t('分享当前版本','Share this version')} · {release.version}</strong>
      <p>{release.cached ? t('可从这个节点下载。保存前会再次验签并核对文件。','Get a copy from this node. The browser checks the signature and file before saving.')
        : owner ? t('本机还没有副本。选择下载后，节点会连接 GitHub 并保存验签通过的安装包。','No local copy yet. Downloading connects this node to GitHub and saves a verified copy.')
        : t('等待节点取得安装包。也可以查看正式发布页。','Waiting for a copy. You can also visit the release page.')}</p>
      {(release.cached || owner) ? <button className="secondary" disabled={busy} onClick={()=>void save(release)}>
        <ArrowDownToLine/>{busy ? t('正在核验…','Checking…') : release.cached
          ? t('从节点下载安装包','Download from node') : t('从 GitHub 获取并核验','Fetch and verify from GitHub')}
      </button> : <a rel="noreferrer" target="_blank" href={'https://github.com/EmberbyteLabs/Emberbyte/releases/tag/v'+release.version}>
        GitHub Releases ↗</a>}
      {result==='failed' && <p role="alert">{t('下载或验证失败，未保存文件。请检查网络和版本。','Download or verification failed. No file was saved.')}</p>}
      {result==='done' && <p role="status">{t('文件验证通过。升级前请备份并停止旧节点，在新目录解压。','Verified. Back up and stop the old node before extracting to a new folder.')}</p>}
    </div>}
    {failed && <p role="alert">{t('无法确认发布签名，已暂停下载。','Release verification failed. Download disabled.')}</p>}
  </>
}
