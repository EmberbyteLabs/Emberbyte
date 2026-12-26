import { createHash } from 'node:crypto'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

export async function buildWorker(dir) {
  const worker = await readFile('web/worker.js', 'utf8')
  const files = {}
  for (const file of (await readdir(dir, { recursive: true })).sort()) {
    if (file === 'sw.js' || !/\.(html|js|css|svg|png|webmanifest|woff2)$/.test(file)) continue
    const content = await readFile(join(dir, file))
    files['/' + file.split(sep).join('/')] = 'sha256-' + createHash('sha256').update(content).digest('base64')
  }
  if (!files['/index.html'] || !files['/app.webmanifest']) throw new Error('Incomplete app shell')
  const manifest = JSON.stringify(files)
  const version = createHash('sha256').update(worker).update(manifest).digest('hex').slice(0, 20)
  await writeFile(join(dir, 'sw.js'), worker.replace('__VERSION__', version).replace('__FILES__', manifest))
  console.log('Offline shell', version, Object.keys(files).length, 'files')
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await buildWorker('dist')
