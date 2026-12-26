import { device } from './mode'

export type Bridge = { postMessage:(input:string)=>void }
const app=window as Window & { EmberbyteAndroid?:Bridge; webkit?:{messageHandlers?:{emberbyte?:Bridge}} }
const bridge=device?.native && (app.EmberbyteAndroid ?? app.webkit?.messageHandlers?.emberbyte)

export const native=!!bridge
export function command(cmd:string,run:string,data='') {
  if (!bridge) throw new Error('Missing native transport')
  bridge.postMessage(JSON.stringify({cmd,run,data}))
}

export function saveNative(name:string,bytes:Uint8Array) {
  if (!native || bytes.byteLength>8*1024*1024 || !/^[\w.-]+\.(json|png)$/.test(name)) return false
  const parts=[]
  for(let i=0;i<bytes.length;i+=16384) parts.push(String.fromCharCode(...bytes.subarray(i,i+16384)))
  command('save',name,btoa(parts.join('')))
  return true
}
