import { configure, enabled } from './policy.js'

const action = process.argv[2] ?? 'status'
const data = process.env.EMBER_DATA || '.emberbyte'
if (action==='enable' || action==='disable') configure(data,action==='enable')
else if (action!=='status') throw new Error('Use updates -- enable, disable or status')
console.log('Automatic node updates:',enabled(data)?'enabled':'disabled')
