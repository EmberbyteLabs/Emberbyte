import { copyFile, lstat, mkdir, readdir, readFile, unlink, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'
import { defaults, relayURLs } from '../build/shared/relays.js'
import { buildWorker } from './build-worker.mjs'

const shell = ['index.html','app.webmanifest','apple-touch-icon.png','icon-192.png','icon-512.png',
  'maskable-512.png','THIRD_PARTY.md','license.txt','emberbyte-source.zip','openapi.json','event.schema.json']
const asset = /^[\w-]+-[\w-]{8,}\.(png|svg|js|css)$/
async function files(folder) {
  const paths = await readdir(folder,{recursive:true})
  for (const file of paths) {
    const info = await lstat(join(folder,file))
    if (file==='assets' && info.isDirectory()) continue
    if (!info.isFile() || !(shell.includes(file) || ['sw.js','.nojekyll'].includes(file) ||
        file.startsWith('assets'+sep) && asset.test(file.slice(7)))) {
      throw new Error('Unexpected static build input: '+file)
    }
  }
  return paths
}

// Keep the server and its API separate from the opt-in HTTPS build. The contents of
// this directory can be published as-is under a subdirectory on a static host.
export async function buildDevice(output, endpoints=defaults, nearbyOnly=false) {
  const urls = nearbyOnly ? [] : relayURLs(endpoints.join(','))
  if (urls.length!==endpoints.length || urls.some(url=>new URL(url).pathname!=='/' ||
      !/^[a-z0-9.:\[\]-]+$/i.test(new URL(url).host))) {
    throw new Error('Expected distinct relay origins')
  }
  const input = await files('dist')
  const entries = [...shell,...input.filter(file=>file.startsWith('assets') && file!=='assets')]
  if (entries.length===shell.length) throw new Error('Missing application assets')
  await mkdir(output,{recursive:true})
  if (!(await lstat(output)).isDirectory()) throw new Error('Invalid output directory')
  const previous = await files(output)
  await mkdir(join(output,'assets'),{recursive:true})
  for (const file of previous) if (file.startsWith('assets') && file!=='assets' && !entries.includes(file)) {
    await unlink(join(output,file))
  }
  for (const file of entries) await copyFile(join('dist',file),join(output,file))
  const index = join(output,'index.html')
  const html = await readFile(index,'utf8')
  if (!html.includes('<head>') || /(?:src|href)="\//.test(html)) throw new Error('Expected a relative app shell')
  const origins = urls.map(url=>url.slice(0,-1)).join(' ')
  const policy = "default-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src 'self'"+(origins?' '+origins:'')
  await writeFile(index,html.replace('<head>',`<head>
    <meta http-equiv="Content-Security-Policy" content="${policy}">
    <meta name="referrer" content="no-referrer">
    <meta name="emberbyte-device" content="${origins}"${nearbyOnly?' data-nearby="only"':''}>`))
  const manifest = join(output,'app.webmanifest')
  const app = JSON.parse(await readFile(manifest,'utf8'))
  app.id = app.scope = app.start_url = './'
  for (const icon of app.icons) icon.src = './'+icon.src.replace(/^\//,'')
  await writeFile(manifest,JSON.stringify(app,null,2)+'\n')
  await writeFile(join(output,'.nojekyll'),'')
  await buildWorker(output)
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--offline')) await buildDevice('build/offline',[],true)
  else await buildDevice('build/site')
}
