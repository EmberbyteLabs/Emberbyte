import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { batchSize, verifyBatch, type Entry } from '../shared/events.js'

export class CapacityError extends Error {}

/** Append-only. Local row numbers are pagination cursors, not global event IDs. */
export class Store {
  readonly id: string
  readonly db: DatabaseSync

  constructor(file: string, private readonly maxEntries = 20000) {
    this.db = new DatabaseSync(file)
    this.db.exec('PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL')
    this.db.exec([
      'CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, data TEXT NOT NULL)'
    ].join(';\n'))
    this.db.prepare("INSERT OR IGNORE INTO settings VALUES ('id', ?)").run(randomUUID())
    this.id = this.db.prepare("SELECT value FROM settings WHERE key='id'").get()!.value as string
  }

  get count() {
    return Number(this.db.prepare('SELECT coalesce(max(seq), 0) AS n FROM events').get()!.n)
  }

  page(after: number) {
    const rows = this.db.prepare('SELECT data FROM events WHERE seq > ? ORDER BY seq LIMIT ?')
      .all(after, batchSize + 1)
    const events: Entry[] = rows.slice(0, batchSize).map(r => JSON.parse(String(r.data)))
    return { nodeId: this.id, cursor: after + events.length, more: rows.length > batchSize, events }
  }

  async merge(input: unknown) {
    const events = await verifyBatch(input)
    const insert = this.db.prepare('INSERT INTO events(id, data) VALUES (?, ?) ON CONFLICT(id) DO NOTHING')
    this.db.exec('BEGIN IMMEDIATE')
    try {
      let added = 0
      for (const event of events) added += Number(insert.run(event.id, JSON.stringify(event)).changes)
      if (added && this.count > this.maxEntries) throw new CapacityError('Node full')
      this.db.exec('COMMIT')
      return { nodeId: this.id, added }
    } catch (err) {
      this.db.exec('ROLLBACK')
      throw err
    }
  }

  close() { this.db.close() }
}
