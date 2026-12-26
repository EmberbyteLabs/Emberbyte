// A server outage must never turn a local forum or LAN session into a public client.
export const publicSite = 'https://emberbytelabs.github.io/Emberbyte/'
const meta = document.querySelector<HTMLMetaElement>('meta[name="emberbyte-device"]')
export const device = meta ? {
  base:new URL('./',location.href),
  native:meta.dataset.native==='1',
  nearbyOnly:meta.dataset.nearby==='only',
  endpoints:meta.dataset.nearby==='only' ? [] : meta.content.trim().split(/\s+/)
} : undefined
