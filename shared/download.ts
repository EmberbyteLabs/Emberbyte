import { localRoom } from './invite.js'

// Never trust a remote Content-Length. Keep the limit even for chunked or
// compressed responses. The caller provides a deadline for open and read.
export async function bounded(response:Response, limit:number) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw new Error('Release unavailable')
  }
  const reader = response.body.getReader()
  const chunks:Uint8Array[] = []
  let size = 0
  for (;;) {
    const {done,value} = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw new Error('Oversized release')
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk,offset)
    offset += chunk.byteLength
  }
  return bytes
}

export async function releaseFile(origin:string,suffix:string,max:number,signal:AbortSignal) {
  const headers = new Headers()
  const room = localRoom()
  if (room && origin===location.origin) headers.set('X-Emberbyte-Room',room)
  const response = await fetch(origin+'/api/v1/release'+suffix,{headers,cache:'no-store',redirect:'error',signal})
  return bounded(response,max)
}

export async function releaseProof(origin:string,signal:AbortSignal) {
  const bytes = await releaseFile(origin,'',4096,signal)
  return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes))
}
