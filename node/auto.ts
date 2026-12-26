import { compare } from '../shared/release.js'
import type { AutoStatus } from '../shared/network.js'
import type { Releases } from './releases.js'
import { configure, enabled } from './policy.js'

// This component only supplies verified packages to the launcher's private IPC.
// There is no HTTP method that selects a version, a file path or a command.
export class AutomaticUpdates {
  private timer?:ReturnType<typeof setInterval>
  private running = false
  private phase:AutoStatus['phase'] = 'idle'
  private failed?:string
  private waiting?:string
  private nextAttempt = 0

  constructor(private directory:string,private releases:Releases) {}

  status():AutoStatus {
    return {enabled:enabled(this.directory),phase:this.phase,version:this.releases.version,failed:this.failed}
  }

  set(allow:boolean) {
    configure(this.directory,allow)
    if (!allow) this.phase='idle'
    return this.status()
  }

  start(failed?:string) {
    this.failed=failed
    this.timer=setInterval(()=>{void this.poll()},4000)
  }

  result(failed?:string) {
    this.failed=failed
    this.phase='idle'
    this.waiting=undefined
    this.nextAttempt=Date.now()+15000
  }

  private async poll() {
    if (this.running || this.phase==='checking' || !enabled(this.directory) || !process.connected) return
    const release=this.releases.active()
    if (!release || compare(release.version,this.releases.version)<=0 ||
        (this.failed && compare(release.version,this.failed)<=0)) return
    if (this.waiting!==release.proof.id) {
      this.waiting=release.proof.id
      // Give explicitly configured peers a chance to provide the file first.
      this.nextAttempt=Date.now()+15000
    }
    this.running=true
    try {
      if (!this.releases.read(release.sha256)) {
        if (Date.now()<this.nextAttempt) return
        this.phase='fetching'
        this.nextAttempt=Date.now()+300000
        if (!await this.releases.github(release.sha256)) {
          this.phase='retry'
          return
        }
      }
      const bytes=this.releases.read(release.sha256)
      if (!this.timer || !process.connected || !bytes || !enabled(this.directory)) return
      this.phase='checking'
      process.send?.({type:'candidate',proof:release.proof,bytes})
    } catch { this.phase='retry' }
    finally { this.running=false }
  }

  stop() { clearInterval(this.timer); this.timer=undefined }
}
