import { recordKind, wrap, type Envelope } from '../shared/envelope.js'
import { PUBLIC } from '../shared/forum.js'
import type { Entry } from '../shared/events.js'
import type { Store } from './store.js'

// One envelope per local submission, reused across retries and relays. The plaintext
// stays in the encrypted events table. No transport signing keys need to be stored.
export class Outbox {
  constructor(private store:Store, private urls:string[], nearbyOnly=false) {
    if (store.forum !== PUBLIC || !urls.length) throw new Error('Public forum and relays required')
    const {db} = store
    db.exec(`
      CREATE TABLE IF NOT EXISTS submissions (
        id TEXT PRIMARY KEY REFERENCES events(id), header TEXT UNIQUE NOT NULL, accepted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS deliveries (
        id TEXT NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
        url TEXT NOT NULL, due INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (url,id)
      );
      CREATE INDEX IF NOT EXISTS by_due ON deliveries(url,due)
    `)
    // Keep existing deliveries unchanged even if the user starts without their relay settings.
    if (nearbyOnly) {
      this.urls = []
      return
    }
    // Carry outstanding submissions to a newly configured set of endpoints.
    db.exec('BEGIN IMMEDIATE')
    try {
      for (const url of urls) {
        db.prepare('INSERT OR IGNORE INTO deliveries(id,url) SELECT id,? FROM submissions WHERE accepted=0').run(url)
      }
      db.prepare('DELETE FROM deliveries WHERE url NOT IN ('+urls.map(()=>'?').join(',')+')').run(...urls)
      db.exec('DELETE FROM submissions WHERE NOT EXISTS (SELECT 1 FROM deliveries WHERE deliveries.id=submissions.id)')
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
  }

  // Called inside Store.merge only for incoming HTTP submissions. A relay echo
  // never creates another envelope or triggers a broadcast loop.
  enqueue = (event:Entry) => {
    if (event.version !== 2) throw new Error('Invalid public event')
    const {content, ...header} = wrap(recordKind,JSON.stringify(event))
    const {db} = this.store
    db.prepare('INSERT INTO submissions(id,header) VALUES(?,?)').run(event.id,JSON.stringify(header))
    const add = db.prepare('INSERT INTO deliveries(id,url) VALUES(?,?)')
    for (const url of this.urls) add.run(event.id,url)
  }

  pending() {
    return Number(this.store.db.prepare('SELECT count(*) AS n FROM submissions WHERE accepted=0').get()!.n)
  }

  next(url:string, now=Date.now()) {
    const row = this.store.db.prepare(`
      SELECT d.id,s.header FROM deliveries d JOIN submissions s ON d.id=s.id
      WHERE d.url=? AND d.due<=? ORDER BY d.due, d.rowid LIMIT 1
    `).get(url,now)
    if (!row) return
    const id = String(row.id)
    const event = this.store.record(id)
    if (!event) throw new Error('Missing local submission')
    const envelope:Envelope = {...JSON.parse(String(row.header)),content:JSON.stringify(event)}
    return {id,envelope}
  }

  retry(url:string,id:string,now=Date.now()) {
    this.store.db.prepare(`
      UPDATE deliveries SET due=?+min(3600000, 5000 << min(attempts,10)), attempts=attempts+1
      WHERE url=? AND id=?
    `).run(now,url,id)
  }

  accept(url:string,id:string) {
    const {db} = this.store
    db.exec('BEGIN IMMEDIATE')
    try {
      const change = db.prepare('DELETE FROM deliveries WHERE url=? AND id=?').run(url,id)
      if (change.changes) {
        db.prepare('UPDATE submissions SET accepted=1 WHERE id=?').run(id)
        db.prepare('DELETE FROM submissions WHERE id=? AND NOT EXISTS (SELECT 1 FROM deliveries WHERE id=?)').run(id,id)
      }
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
  }
}
