import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { seed } from '../apps/api/seed.ts'
import { Store } from '../apps/api/store.ts'
import { api } from '../apps/api/app.ts'
import { simulation } from '../apps/api/demo.ts'
import { transport } from './http.ts'
import { approve } from '../apps/api/approvals.ts'
import { decode, execute } from '../apps/agent/payment.ts'

function client(t: TestContext) {
  const db = new Store(':memory:', seed(true))
  t.after(() => db.db.close())
  const send = transport(
    api(
      db,
      async () => {
        throw Error('offline')
      },
      simulation(),
      'worker',
      async () => {},
    ),
  )
  const request = (
    path: string,
    body: unknown,
    method = 'POST',
    headers: Record<string, string> = {},
  ) =>
    send(path, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Workspace': 'retail', ...headers },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    })
  const prepare = () =>
    db.change('retail', (s) => {
      const event = approve(s, { approvalId: 'sale', proofId: 'proof-0', decision: 'approve' })
      event.status = 'RESERVED'
    })
  return { db, send, request, prepare }
}

test('List only public workspace information during session discovery', async (t) => {
  const { send } = client(t)
  const session = await (await send('/api/session')).json()
  assert.equal(session.workspaces.length, 3)
  for (const entry of session.workspaces)
    assert.deepEqual(Object.keys(entry).sort(), ['id', 'name', 'sector'])
})

test('Reject a workspace chosen only through query parameters', async (t) => {
  const { send } = client(t)
  const r = await send('/api/state?tenant=retail')
  assert.equal(r.status, 401)
})

test('Disable caching of workspace state containing receipts', async (t) => {
  const { send } = client(t)
  const r = await send('/api/state', { headers: { 'X-Workspace': 'events' } })
  assert.equal(r.headers.get('cache-control'), 'no-store')
  assert.equal((await r.json()).id, 'events')
})

test('Reject malformed JSON without mutating the proof queue', async (t) => {
  const { db, request } = client(t)
  const before = db.read('retail')
  const r = await request('/api/proofs', '{"name":')
  assert.equal(r.status, 400)
  assert.deepEqual(db.read('retail'), before)
})

test('Assign fresh IDs and timestamps to submitted proofs', async (t) => {
  const { db, request } = client(t)
  const example = db.read('retail').proofs[0]
  const r = await request('/api/proofs', { ...example, created: 0 })
  assert.equal(r.status, 201)
  const saved = await r.json()
  assert.notEqual(saved.id, example.id)
  assert.ok(saved.created > 0)
  assert.equal(db.read('retail').proofs[0].id, saved.id)
})

test('Prevent proof submission against a missing campaign', async (t) => {
  const { db, request } = client(t)
  const before = db.read('retail').proofs
  const r = await request('/api/proofs', { ...before[0], campaignId: 'gone' })
  assert.equal(r.status, 404)
  assert.deepEqual(db.read('retail').proofs, before)
})

test('Forbid editing accumulated spend through campaign updates', async (t) => {
  const { db, request } = client(t)
  const before = db.read('retail').campaigns[0]
  const r = await request('/api/campaigns/' + before.id, { spent: '0', name: 'Edited' }, 'PATCH')
  assert.equal(r.status, 400)
  assert.deepEqual(db.read('retail').campaigns[0], before)
})

test('Prevent archival while paused campaigns have unresolved proofs', async (t) => {
  const { db, request } = client(t)
  db.change('retail', (s) => {
    s.campaigns[0].paused = true
  })
  const r = await request('/api/campaigns/program-0', {}, 'DELETE')
  assert.equal(r.status, 409)
  assert.ok(!db.read('retail').campaigns[0].archived)
})

test('Derive the payment offer from stored proof data despite request overrides', async (t) => {
  const { db, request, prepare } = client(t)
  prepare()
  const r = await request(
    execute,
    { tenant: 'retail', approvalId: 'sale', payTo: 'other', amountUsdc: '999' },
    'POST',
    { Authorization: 'Bearer worker' },
  )
  assert.equal(r.status, 402)
  const [offer] = decode(r.headers.get('payment-required')!).accepts
  assert.equal(offer.amount, '150000000')
  assert.equal(offer.payTo, db.read('retail').proofs[0].recipient)
  assert.equal(db.read('retail').events[0].status, 'RESERVED')
})

test('Allow only one signed claim to reach the payment middleware', async (t) => {
  const { db, request, prepare } = client(t)
  prepare()
  const attempt = () =>
    request(execute, { tenant: 'retail', approvalId: 'sale' }, 'POST', {
      Authorization: 'Bearer worker',
      'Payment-Signature': 'invalid',
    })
  assert.equal((await attempt()).status, 402)
  assert.equal((await attempt()).status, 404)
  assert.equal(db.read('retail').events[0].status, 'PAYING')
})
