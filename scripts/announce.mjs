import { connect } from '../build/node/socket.js'
import { PUBLIC } from '../build/shared/forum.js'
import { inspectRelease } from '../build/shared/release.js'

// Query by the same filters an installed node uses. Never publish a test event.
// Use a fresh connection for the read-back so a live echo cannot count as history.
function exchange(url,proof,write) {
  return new Promise(resolve=>{
    const socket = connect(url)
    const finish = value => { clearTimeout(timeout); resolve(value); socket.terminate() }
    const timeout = setTimeout(()=>finish('timeout'),15000)
    socket.on('error',()=>finish('unavailable'))
    socket.on('close',()=>finish('closed'))
    socket.on('open',()=>socket.send(JSON.stringify(write ? ['EVENT',proof] :
      ['REQ','releases',{kinds:[proof.kind],authors:[proof.pubkey],'#t':[PUBLIC],limit:4}])))
    socket.on('message',data=>{
      let msg
      try { msg=JSON.parse(data.toString()) } catch { return }
      if (!Array.isArray(msg)) return
      const [type,id,item] = msg
      if (write && type==='OK' && id===proof.id) return finish(item===true?'accepted':'rejected')
      if (write || id!=='releases') return
      if (type==='EVENT' && item?.id===proof.id && inspectRelease(item,proof.pubkey)) return finish('verified')
      if (type==='EOSE') return finish('missing')
      if (type==='CLOSED') return finish('refused')
    })
  })
}

export async function announce(url,proof,write=false) {
  const existing = await exchange(url,proof,false)
  if (!write || existing!=='missing') return existing
  const ack = await exchange(url,proof,true)
  if (ack!=='accepted') return ack
  const check = await exchange(url,proof,false)
  return check==='verified' ? 'verified' : 'accepted, read-back '+check
}
