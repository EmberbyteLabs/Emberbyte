import { verify, type Post } from './events.js'

// A card contains exactly one public post. Fragments are never sent to the
// web host in an HTTP request. Treat each code as plaintext, including in history.
const width=720
const maximum=40
const frame=/^#\/carry\/([\w-]{43})\/([1-9]\d?)\.([1-9]\d?)\/([\w-]{1,720})$/

export function cards(post:Post) {
  if (post.version!==2 || post.kind!=='post') throw new Error('Public posts only')
  const bytes=new TextEncoder().encode(JSON.stringify(post))
  if (bytes.length>width*maximum*3/4) throw new Error('Post too large')
  const text=btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
  const total=Math.ceil(text.length/width)
  return Array.from({length:total},(_,i)=>
    '#/carry/'+post.id+'/'+(i+1)+'.'+total+'/'+text.slice(i*width,(i+1)*width))
}

export class CardReader {
  private id=''
  private parts=new Map<number,string>()
  total=0
  get count(){return this.parts.size}
  get next(){for (let i=1;i<=this.total;i++) if (!this.parts.has(i)) return i}
  async add(raw:string) {
    if (raw.length>2048) throw new Error('Oversized card')
    // Do not navigate to, fetch, or remember the address of an untrusted QR.
    const match=frame.exec(raw.slice(raw.indexOf('#')))
    if (!match) throw new Error('Invalid card')
    const id=match[1]!, page=Number(match[2]), total=Number(match[3]), chunk=match[4]!
    if (total>maximum || page>total || (page<total && chunk.length!==width) ||
        (this.id && (id!==this.id || this.total!==total)) ||
        (this.parts.has(page) && this.parts.get(page)!==chunk)) throw new Error('Conflicting card')
    this.id=id
    this.total=total
    this.parts.set(page,chunk)
    if (this.parts.size!==total) return
    const text=Array.from({length:total},(_,i)=>this.parts.get(i+1)).join('')
    const binary=atob(text.replaceAll('-','+').replaceAll('_','/'))
    const json=new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(binary,c=>c.charCodeAt(0)))
    const post=await verify(JSON.parse(json))
    if (!post || post.id!==id || post.version!==2 || post.kind!=='post') throw new Error('Invalid public post')
    return post
  }
}
