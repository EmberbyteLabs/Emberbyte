import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { installed } from './releases.js'
import { Slots } from './slots.js'
import { supervise } from './supervisor.js'

if (process.env.EMBER_NETWORK==='local') {
  await import('./main.js')
} else {
  const data=resolve(process.env.EMBER_DATA||'.emberbyte')
  const root=fileURLToPath(new URL('../../',import.meta.url))
  await supervise(data,new Slots(data,{root,version:installed,cleanup:()=>{}}))
}
