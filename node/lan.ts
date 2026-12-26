import { randomBytes } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { privateIPv4 } from '../shared/invite.js'

type Adapter = { name: string; address: string; netmask: string }

export function chooseAdapter(requested?: string): Adapter {
  const available = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    (list ?? []).filter(n => n.family === 'IPv4' && !n.internal && privateIPv4(n.address))
      .map(({address,netmask}) => ({name,address,netmask})))
  const candidates = requested ? available.filter(n => n.address === requested) :
    available.filter(n => !/^(?:docker|veth|br-|utun|tun|tap|tailscale|virbr|vmnet|vbox|wg)/i.test(n.name))
  if (candidates.length !== 1) throw new Error('Choose one private IPv4 network interface with EMBER_LAN_IP.')
  return candidates[0]!
}

export function localShare(adapter: Adapter, port: number) {
  const secret = randomBytes(24).toString('base64url')
  const room = randomBytes(12).toString('base64url')
  const origin = 'http://' + adapter.address + ':' + port
  const path = '/join/' + secret
  const cookie = 'emberbyte_' + port + '=' + secret
  const mask = adapter.netmask.split('.').map(Number)
  const local = adapter.address.split('.').map(Number)

  function allow(req: IncomingMessage, res: ServerResponse) {
    const remote = req.socket.remoteAddress ?? ''
    const inside = privateIPv4(remote) && remote.split('.').every((value, i) =>
      (Number(value) & mask[i]!) === (local[i]! & mask[i]!))
    res.setHeader('Cache-Control','no-store')
    res.setHeader('Referrer-Policy','no-referrer')
    if (inside && req.headers.host === new URL(origin).host &&
        (!req.headers.origin || req.headers.origin === origin)) {
      if (req.method === 'GET' && req.url === path) {
        res.writeHead(303, {
          'Set-Cookie':cookie + '; Path=/; SameSite=Lax; HttpOnly',
          'Location':'/?room=' + room
        })
        res.end()
        return false
      }
      if (req.headers.cookie?.split(/;\s*/).includes(cookie)) {
        if (req.url === '/') {
          res.writeHead(303, {Location:'/?room=' + room})
          res.end()
          return false
        }
        // A fresh scan updates the shared browser cookie. Old tabs must not
        // upload their previous outboxes into the new session.
        const target = new URL(req.url ?? '/',origin)
        if (target.pathname.startsWith('/api/')) {
          if (req.headers['x-emberbyte-room'] === room) return true
        } else if (target.pathname !== '/' || target.searchParams.get('room') === room) {
          return true
        }
      }
    }
    res.writeHead(403, {'Content-Type':'text/plain; charset=utf-8'})
    res.end('请连接同一个局域网，重新扫描电脑上的入场码。\nJoin the same local network and scan the current invitation again.')
    return false
  }
  return { invite: origin + path, host: adapter.address, allow }
}
