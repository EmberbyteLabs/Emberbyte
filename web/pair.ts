import { maxBundleBytes } from './local.js'

const prefix = 'EMBERBYTE-PAIR-1 '
const packet = 16 * 1024
const maxSignal = 8192
export type PairProgress = 'transferring' | 'failed' | 'timeout' | { received: number }

export function readSignal(text: string, type: 'offer' | 'answer',tag=prefix): RTCSessionDescriptionInit {
  const value = text.trim()
  if (value.length > maxSignal || !value.startsWith(tag)) throw new Error('Invalid invitation')
  const input = JSON.parse(value.slice(tag.length))
  const sdp = input?.sdp
  if (input?.type !== type || typeof sdp !== 'string' ||
      sdp.match(/^m=/gm)?.length !== 1 || !/^m=application \d+ UDP\/DTLS\/SCTP webrtc-datachannel\s*$/m.test(sdp) ||
      !/^a=fingerprint:sha-256 /m.test(sdp) || !/^a=candidate:/m.test(sdp)) {
    throw new Error('Not a data-only session')
  }
  return { type, sdp }
}

export async function gather(pc:RTCPeerConnection, tag:string, done:()=>boolean, offer?: string) {
  if (offer !== undefined) await pc.setRemoteDescription(readSignal(offer, 'offer',tag))
  await pc.setLocalDescription(offer === undefined ? await pc.createOffer() : await pc.createAnswer())
  if (pc.iceGatheringState !== 'complete') {
    await new Promise<void>(resolve => {
      const finish = () => {
        clearTimeout(timer)
        pc.onicegatheringstatechange = null
        resolve()
      }
      const timer = setTimeout(finish, 6000)
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') finish()
      }
    })
  }
  if (done()) throw new Error('Closed')
  const description = pc.localDescription
  if (!description || !description.sdp.includes('a=candidate:')) throw new Error('No local route')
  const signal = tag + JSON.stringify(description.toJSON())
  if (signal.length > maxSignal) throw new Error('Signal too large')
  return signal
}

// No discovery, signaling service, STUN, TURN, microphone or camera access.
// Each side transfers a single, explicitly approved snapshot over an ordered channel.
export class Pair {
  private readonly pc = new RTCPeerConnection({iceServers: []})
  private readonly data = this.pc.createDataChannel('emberbyte-public-v1', { negotiated: true, id: 0 })
  private readonly incoming: ArrayBuffer[] = []
  private total = 0
  private offset = 0
  private finishedSending = false
  private finishedReceiving = false
  private confirmed = false
  private received?: number
  private stopped = false
  private readonly timer = setTimeout(() => this.fail('timeout'), 180_000)

  constructor(
    private readonly snapshot: Uint8Array<ArrayBuffer>,
    private readonly accept: (bundle: Blob) => Promise<number>,
    private readonly notify: (status: PairProgress) => void
  ) {
    const channel = this.data
    channel.binaryType = 'arraybuffer'
    channel.bufferedAmountLowThreshold = 128 * 1024
    channel.onopen = () => {
      if (this.stopped) return
      this.notify('transferring')
      this.send()
    }
    channel.onbufferedamountlow = () => this.send()
    channel.onmessage = event => { void this.read(event.data).catch(() => this.fail()) }
    channel.onerror = () => this.fail()
    channel.onclose = () => this.fail()
    this.pc.onconnectionstatechange = () => {
      if (this.pc.connectionState === 'failed') this.fail()
    }
  }

  async signal(offer?:string) {
    return gather(this.pc,prefix,()=>this.stopped,offer)
  }
  async answer(value: string) {
    await this.pc.setRemoteDescription(readSignal(value, 'answer'))
  }

  private send() {
    if (this.stopped || this.finishedSending) return
    try {
      while (this.offset < this.snapshot.length && this.data.bufferedAmount <= 256 * 1024) {
        const end = Math.min(this.offset + packet, this.snapshot.length)
        this.data.send(this.snapshot.subarray(this.offset, end))
        this.offset = end
      }
      if (this.offset === this.snapshot.length) {
        this.data.send('end')
        this.finishedSending = true
      }
    } catch { this.fail() }
  }

  private async read(message: unknown) {
    if (this.stopped) return
    if (message === 'ack' && this.finishedSending && !this.confirmed) {
      this.confirmed = true
    } else if (message === 'end' && !this.finishedReceiving) {
      this.finishedReceiving = true
      this.received = this.total ? await this.accept(new Blob(this.incoming, {type:'application/json'})) : 0
      if (this.stopped) return
      this.data.send('ack')
    } else if (message instanceof ArrayBuffer && !this.finishedReceiving && message.byteLength &&
        message.byteLength <= packet && this.incoming.length < maxBundleBytes / packet &&
        this.total + message.byteLength <= maxBundleBytes) {
      this.total += message.byteLength
      this.incoming.push(message)
    } else throw new Error('Invalid transfer')
    if (this.received !== undefined && this.confirmed && !this.stopped) {
      clearTimeout(this.timer)
      this.stopped = true
      this.notify({received: this.received})
      // Let the ordered channel flush the receipt before shutting down the transport.
      this.data.onclose = () => this.pc.close()
      this.data.close()
    }
  }

  private fail(status: 'timeout' | 'failed' = 'failed') {
    if (this.stopped) return
    this.close()
    this.notify(status)
  }

  close() {
    this.stopped = true
    clearTimeout(this.timer)
    this.data.close()
    this.pc.close()
  }
}
