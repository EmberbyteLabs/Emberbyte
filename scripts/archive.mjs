import { join, resolve } from 'node:path'
import { readFileSync, lstatSync, realpathSync } from 'node:fs'
import { zipSync } from 'fflate'

// The manifest is also shipped in source downloads, so those can build without Git.
// Never search the working tree for files to publish. Reject links outside the source tree.
export const sources = readFileSync('sources.txt','utf8').trim().split(/\r?\n/)
export const { version } = JSON.parse(readFileSync('package.json','utf8'))
if (!/^\d+\.\d+\.\d+([.-][a-zA-Z0-9]+)*$/.test(version)) throw new Error('Invalid version')

export function archive(folder, files) {
  const entries = Object.create(null)
  for (const path of files) {
    if (!/^[a-zA-Z0-9_.-]+(\/[a-zA-Z0-9_.-]+)*$/.test(path) || path.includes('..') ||
        (path !== '.gitignore' && /(^|\/)\./.test(path)) || /\.(?:sqlite.*|key|pem|p12|db|log)$/i.test(path) ||
        !lstatSync(path).isFile() || realpathSync(path) !== join(realpathSync(resolve('.')), path)) {
      throw new Error('Invalid archive input')
    }
    entries[folder + '/' + path] = [readFileSync(path), {
      level: 9, os: 3, attrs: (path === 'Start.command' ? 0o100755 : 0o100644) * 65536,
      mtime: new Date(2000,0,1)
    }]
  }
  return zipSync(entries)
}
