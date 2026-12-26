import { maxFrame } from './mesh.js'

// A serial packet pipe for ordered BLE writes and notifications. The first byte
// is a per-direction sequence number. The first two bytes of the logical stream
// hold its UTF-8 length. Never allocate based on an unbounded peer length.
const maximumWindow=128*1024
const encoder=new TextEncoder()
const decoder=new TextDecoder('utf8',{fatal:true})

export class BluetoothFrames {
  private stopped=false
  private out:Uint8Array[]=[]
  private size=0
  private writing=false
  private outgoing=0
  private incoming=0
  private message?:Uint8Array
  private pos=0
  private timer?:ReturnType<typeof setTimeout>

  constructor(private mtu:number, private put:(bytes:Uint8Array)=>void,
      private deliver:(frame:string)=>void, private failed:()=>void) {
    if (!Number.isInteger(mtu) || mtu<20 || mtu>180) throw new Error('Invalid packet size')
  }

  send(text:string) {
    if (this.stopped) return
    const bytes=encoder.encode(text)
    if (!bytes.length || bytes.length>maxFrame || this.size+bytes.length+2>maximumWindow) return this.fail()
    const stream=new Uint8Array(bytes.length+2)
    new DataView(stream.buffer).setUint16(0,bytes.length)
    stream.set(bytes,2)
    this.size+=stream.length
    this.out.push(stream)
    this.pump()
  }

  private pump() {
    if (this.stopped || this.writing || !this.out.length) return
    const first=this.out[0]!
    const size=Math.min(this.mtu-1,first.length)
    const packet=new Uint8Array(size+1)
    packet[0]=this.outgoing++ & 255
    packet.set(first.subarray(0,size),1)
    if (first.length===size) this.out.shift()
    else this.out[0]=first.subarray(size)
    this.size-=size
    this.writing=true
    this.timer=setTimeout(()=>this.fail(),15000)
    try { this.put(packet) } catch { this.fail() }
  }

  sent() {
    if (this.stopped) return
    if (!this.writing) return this.fail()
    clearTimeout(this.timer)
    this.writing=false
    this.pump()
  }

  receive(packet:Uint8Array) {
    if (this.stopped) return
    if (packet.length<2 || packet.length>180 || packet[0] !== (this.incoming++ & 255)) return this.fail()
    let start=1
    if (!this.message) {
      if (packet.length<4) return this.fail()
      const length=packet[1]!*256+packet[2]!
      if (!length || length>maxFrame) return this.fail()
      this.message=new Uint8Array(length)
      this.pos=0
      start=3
    }
    if (this.pos+packet.length-start>this.message.length) return this.fail()
    this.message.set(packet.subarray(start),this.pos)
    this.pos+=packet.length-start
    if (this.pos===this.message.length) {
      const bytes=this.message
      this.message=undefined
      try { this.deliver(decoder.decode(bytes)) } catch { this.fail() }
    }
  }

  private fail() {
    if (this.stopped) return
    this.close()
    this.failed()
  }
  close() {
    this.stopped=true
    clearTimeout(this.timer)
    this.out=[]
    this.message=undefined
  }
}
