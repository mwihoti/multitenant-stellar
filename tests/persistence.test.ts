import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Store } from '../apps/api/store.ts'
import { seed } from '../apps/api/seed.ts'
import { approve } from '../apps/api/approvals.ts'

const decision = { approvalId: 'order-98', proofId: 'proof-0', decision: 'approve' }
function fixture(t: TestContext) {
  const db = new Store(':memory:', seed(true))
  t.after(() => db.db.close())
  return db
}

test('Preserve approvals across SQLite reopen and reseeding', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'relay-restart-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'example.sqlite')
  const first = new Store(path, seed(true))
  const saved = first.change('retail', (s) => approve(s, decision))
  first.db.close()
  const reopened = new Store(path, seed(true))
  try {
    assert.deepEqual(
      reopened.change('retail', (s) => approve(s, decision)),
      saved,
    )
    assert.equal(reopened.read('retail').events.length, 6)
  } finally {
    reopened.db.close()
  }
})

test('Roll back partially mutated workspace rows on error', (t) => {
  const db = fixture(t)
  const previous = db.read('events')
  assert.throws(
    () =>
      db.change('events', (s) => {
        s.campaigns.length = 0
        throw new Error('cancel')
      }),
    /cancel/,
  )
  assert.deepEqual(db.read('events'), previous)
})

test('Reject async mutations without holding a transaction open', (t) => {
  const db = fixture(t)
  assert.throws(
    () =>
      db.change('creator', async (s) => {
        s.name = 'invalid'
      }),
    /Async write/,
  )
  assert.equal(db.read('creator').name, 'Orbit Studio')
  db.change('creator', (s) => {
    s.name = 'Renamed'
  })
  assert.equal(db.read('creator').name, 'Renamed')
})

test('Deliver notifications only after the committed row is visible', (t) => {
  const db = fixture(t)
  const observed: string[] = []
  db.updates.on('workspace-retail', () => observed.push(db.read('retail').events[0].approvalId))
  db.change('retail', (s) => approve(s, decision))
  assert.deepEqual(observed, [decision.approvalId])
})

test('Keep failed decisions out of workspace notifications', (t) => {
  const db = fixture(t)
  let updates = 0
  db.updates.on('workspace-retail', () => updates++)
  assert.throws(() => db.change('retail', (s) => approve(s, { ...decision, proofId: 'missing' })))
  assert.equal(updates, 0)
})

test('Isolate identical approval IDs across workspaces', (t) => {
  const db = fixture(t)
  db.change('retail', (s) => approve(s, decision))
  db.change('creator', (s) => approve(s, { ...decision, decision: 'reject' }))
  assert.equal(db.read('retail').events[0].status, 'QUEUED')
  assert.equal(db.read('creator').events[0].status, 'REJECTED')
})

test('Prevent changes to returned snapshots from bypassing writes', (t) => {
  const db = fixture(t)
  const snapshot = db.read('creator')
  snapshot.campaigns[0].paused = true
  snapshot.proofs.pop()
  const original = db.read('creator')
  assert.equal(original.campaigns[0].paused, false)
  assert.equal(original.proofs.length, snapshot.proofs.length + 1)
})

test('Leave the store usable after an unknown workspace write', (t) => {
  const db = fixture(t)
  assert.throws(() => db.change('unknown', (s) => approve(s, decision)), /not found/)
  assert.equal(db.ids().length, 3)
  assert.equal(db.change('events', (s) => approve(s, decision)).status, 'QUEUED')
})

test('Preserve the daily counter on a backward clock jump', (t) => {
  const db = fixture(t)
  db.change('events', (s) => {
    s.campaigns[0].day += 1
  })
  const c = db.read('events').campaigns[0]
  assert.equal(c.today, '25')
  assert.equal(c.spent, '375')
})

test('Keep a rejected proof terminal across conflicting decisions', (t) => {
  const db = fixture(t)
  const rejected = { ...decision, decision: 'reject' }
  const result = db.change('retail', (s) => approve(s, rejected))
  assert.throws(() => db.change('retail', (s) => approve(s, decision)), /already in use/)
  assert.deepEqual(
    db.change('retail', (s) => approve(s, rejected)),
    result,
  )
  assert.equal(result.status, 'REJECTED')
})
