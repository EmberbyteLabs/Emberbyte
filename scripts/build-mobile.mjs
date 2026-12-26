import { build } from 'vite'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { defaults } from '../build/shared/relays.js'

// A single in-package page for both native platforms. No development server,
// external scripts, CDN, mandatory API, or web app update on first launch.
const offline=process.argv.includes('--offline')
const output=offline?'build/mobile-offline':'build/mobile'
const result=await build({
  configFile:false,publicDir:false,logLevel:'error',
  define:{'process.env.NODE_ENV':'"production"'},
  build:{
    write:false,license:{fileName:'THIRD_PARTY.md'},cssCodeSplit:false,assetsInlineLimit:1024*1024,
    lib:{entry:'web/main.tsx',name:'Emberbyte',formats:['iife']},
    rolldownOptions:{output:{codeSplitting:false}}
  }
})
const files=(Array.isArray(result)?result:[result]).flatMap(r=>r.output)
const scripts=files.filter(file=>file.type==='chunk')
const styles=files.filter(file=>file.fileName.endsWith('.css'))
if (scripts.length!==1 || styles.length!==1 || scripts[0].imports.length || scripts[0].dynamicImports.length) {
  throw new Error('Unexpected native runtime assets')
}
const js=scripts[0].code.replace(/<\/script/gi,'<\\/script')
const css=styles[0].source
if (/<\/style/i.test(css)) throw new Error('Unexpected CSS terminator')
const integrity=code=>"'sha256-"+createHash('sha256').update(code).digest('base64')+"'"
const endpoints=offline?'':defaults.join(' ')
const policy="default-src 'none'; script-src "+integrity(js)+"; style-src "+integrity(css)+
  "; img-src data: blob:; object-src 'none'; base-uri 'none'; form-action 'none'; connect-src "+(endpoints||"'none'")
const thirdParty=files.find(file=>file.fileName==='THIRD_PARTY.md')?.source
if (!thirdParty || !String(thirdParty).includes('@noble/curves')) throw new Error('Missing mobile dependency notices')
const notices=[readFileSync('NOTICE','utf8'),readFileSync('LICENSE','utf8'),String(thirdParty)].join('\n\n')
  .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
const html=`<!doctype html><html lang="zh-CN"><head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="emberbyte-device" content="${endpoints}" data-native="1"${offline?' data-nearby="only"':''}>
<title>Emberbyte</title><style>${css}</style>
</head><body><div id="root"></div><div id="emberbyte-notices" hidden>${notices}</div><script>${js}</script></body></html>`
mkdirSync(output,{recursive:true})
writeFileSync(output+'/index.html',html)
console.log(output+'/index.html',Buffer.byteLength(html),'bytes')
