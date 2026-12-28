import { DatabaseSync } from 'node:sqlite'
import { EventEmitter } from 'node:events'
import { day } from '../../shared/money.ts'
import type { Tenant } from '../../shared/model.ts'

export class Problem extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
export function need<T>(entry: T | undefined): T {
  if (!entry) throw new Problem('Record not found', 404)
  return entry
}

// One serialized aggregate per workspace. No asynchronous operations inside a transaction.
export class Store {
  db: DatabaseSync
  updates = new EventEmitter()
  constructor(path: string, seed: Tenant[]) {
    this.db = new DatabaseSync(path)
    this.db.exec(
      'PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS tenants(id TEXT PRIMARY KEY, data TEXT NOT NULL)',
    )
    const insert = this.db.prepare('INSERT OR IGNORE INTO tenants VALUES(?,?)')
    for (const t of seed) insert.run(t.id, JSON.stringify(t))
  }
  ids() {
    return this.db
      .prepare('SELECT id FROM tenants')
      .all()
      .map((r) => String(r.id))
  }
  read(key: string): Tenant {
    const row = need(this.db.prepare('SELECT data FROM tenants WHERE id=?').get(key))
    const t: Tenant = JSON.parse(String(row.data))
    for (const c of t.campaigns)
      if (day() > c.day) {
        c.day = day()
        c.today = '0'
      }
    return t
  }
  change<T>(key: string, apply: (t: Tenant) => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    let result: T
    try {
      const t = this.read(key)
      result = apply(t)
      if (result instanceof Promise) throw Error('Async write refused')
      this.db.prepare('UPDATE tenants SET data=? WHERE id=?').run(JSON.stringify(t), key)
      this.db.exec('COMMIT')
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
    this.updates.emit('workspace-' + key)
    return result
  }
}
