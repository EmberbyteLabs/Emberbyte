export const defaults = ['wss://relay.primal.net', 'wss://relay.nostr.net', 'wss://nos.lol']

export function relayURLs(setting?:string) {
  const entries = setting === undefined ? defaults : setting.split(',').map(s=>s.trim())
  if (entries.length > 8) throw new Error('Too many EMBER_RELAYS')
  return [...new Set(entries.map(raw=>{
    const url = new URL(raw)
    const loopback = url.protocol === 'ws:' && ['127.0.0.1','[::1]'].includes(url.hostname)
    if ((!loopback && url.protocol !== 'wss:') || url.username || url.password ||
        url.search || url.hash || raw.length > 512) throw new Error('Invalid EMBER_RELAYS URL')
    return url.href
  }))]
}
