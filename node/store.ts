import { randomUUID, type KeyObject } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { LOCAL, type ForumId } from '../shared/forum.js'
import { Ingress } from './limits.js'
import { storageKey, seal, unseal } from './storage-key.js'
import { batchSize, verifyBatch, type Entry } from '../shared/events.js'

export class CapacityError extends Error {}

/** Append-only. Local row numbers are pagination cursors, not global event IDs. */
export class Store {
  readonly ingress = new Ingress()
  readonly id: string
  readonly db: DatabaseSync

  private readonly key: KeyObject

  constructor(file: string, private readonly maxEntries = 20000, keyFile?: string, readonly forum: ForumId = LOCAL) {
    this.key = storageKey(file, keyFile)
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL')
    this.db.exec([
      'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, data BLOB NOT NULL)'
    ].join(';\n'))
    this.db.prepare("INSERT OR IGNORE INTO settings VALUES ('id', ?)").run(randomUUID())
    this.id = this.db.prepare("SELECT value FROM settings WHERE key='id'").get()!.value as string
    try {
      const scope = this.db.prepare("SELECT value FROM settings WHERE key='forum'").get()
      const check = this.db.prepare("SELECT value FROM settings WHERE key='storage-v1'").get()
      // Unmarked legacy stores must never become public, even if the file was renamed.
      const markerText = forum === LOCAL ? 'emberbyte' : 'emberbyte/' + forum
      if (check) {
        if ((scope?.value ?? LOCAL) !== forum ||
            unseal(this.key, this.id, 'storage-v1', check.value) !== markerText) throw new Error()
      } else {
        if (this.count) throw new Error()
        const marker = seal(this.key, this.id, 'storage-v1', markerText)
        this.db.prepare("INSERT INTO settings VALUES ('forum', ?)").run(forum)
        this.db.prepare("INSERT INTO settings VALUES ('storage-v1', ?)").run(marker)
      }
    } catch {
      this.db.close()
      throw new Error('Storage verification failed. Check the database format and its original node key.')
    }
  }

  get count() {
    return Number(this.db.prepare('SELECT coalesce(max(seq), 0) AS n FROM events').get()!.n)
  }

  page(after: number) {
    const rows = this.db.prepare('SELECT id, data FROM events WHERE seq > ? ORDER BY seq LIMIT ?')
      .all(after, batchSize + 1)
    const events: Entry[] = rows.slice(0, batchSize).map(row =>
      JSON.parse(unseal(this.key, this.id, String(row.id), row.data)))
    return { nodeId: this.id, cursor: after + events.length, more: rows.length > batchSize, events }
  }

  record(id:string): Entry | undefined {
    const row = this.db.prepare('SELECT data FROM events WHERE id=?').get(id)
    return row && JSON.parse(unseal(this.key, this.id, id, row.data))
  }

  async merge(input: unknown, source?: string, onInsert?: (entry:Entry)=>void) {
    const events = await verifyBatch(input,this.forum)
    const insert = this.db.prepare('INSERT INTO events(id, data) VALUES (?, ?) ON CONFLICT(id) DO NOTHING')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const find = this.db.prepare('SELECT 1 FROM events WHERE id=?')
      const commitLimits = source ? this.ingress.plan(source,events,id=>!!find.get(id)) : undefined
      let added = 0
      for (const event of events) {
        const sealed = seal(this.key, this.id, event.id, JSON.stringify(event))
        if (insert.run(event.id, sealed).changes) {
          added++
          // A crash cannot separate an accepted submission from its outgoing work.
          onInsert?.(event)
        }
      }
      if (added && this.count > this.maxEntries) throw new CapacityError('Node full')
      this.db.exec('COMMIT')
      commitLimits?.()
      return { nodeId: this.id, added }
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  close() { this.db.close() }
}
