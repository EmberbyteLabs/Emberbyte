import WebSocket from 'ws'

export function connect(url:string) {
  return new WebSocket(url, {
    followRedirects:false, handshakeTimeout:10000, maxPayload:65536, maxFragments:128, perMessageDeflate:false
  })
}
