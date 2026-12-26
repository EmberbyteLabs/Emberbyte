export function privateIPv4(address: string) {
  const bytes = address.split('.')
  if (bytes.length !== 4 || !bytes.every(value => /^\d{1,3}$/.test(value) && Number(value) <= 255)) return false
  const [a,b] = bytes.map(Number)
  return a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168)
}

// Join codes are normal website URLs. Pairing strings, loopback and embedded credentials are excluded.
export function invitation(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 1000) return
  try {
    const url = new URL(value)
    const host = url.hostname.toLowerCase().replace(/\.$/,'')
    if (url.username || url.password || url.search || url.hash || !host ||
        host === 'localhost' || host.endsWith('.localhost') || host.startsWith('127.') ||
        ['[::1]','[::]','0.0.0.0'].includes(host)) return
    if (url.protocol === 'https:' && url.pathname === '/') return url.origin + '/'
    if (url.protocol === 'http:' && privateIPv4(host) && /^\/join\/[\w-]{32}$/.test(url.pathname)) {
      return url.origin + url.pathname
    }
  } catch { return }
}

export function localRoom() {
  if (typeof location === 'undefined' || location.protocol !== 'http:' || !privateIPv4(location.hostname)) return
  const room = new URLSearchParams(location.search).get('room')
  return room && /^[\w-]{16}$/.test(room) ? room : undefined
}
