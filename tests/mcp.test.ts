import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { seed } from '../apps/api/seed.ts'
import { Store } from '../apps/api/store.ts'
import { approve } from '../apps/api/approvals.ts'
import { connect } from '../apps/agent/mcp.ts'
import { guardrail } from '../apps/mcp-guardrail/server.ts'

const scope = { tenant: 'events', campaignId: 'program-0' }
const request = { tenant: 'events', approvalId: 'review-77' }
async function setup(t: TestContext) {
  const db = new Store(':memory:', seed(true))
  const mcp = await connect(guardrail(db))
  t.after(async () => {
    await mcp.close()
    db.db.close()
  })
  const pending = () =>
    db.change('events', (s) => {
      const e = approve(s, {
        approvalId: request.approvalId,
        proofId: 'proof-0',
        decision: 'approve',
      })
      e.status = 'CHECKING'
    })
  return { db, call: mcp.call, pending }
}

test('Scope MCP pause commands to a single workspace', async (t) => {
  const { db, call } = await setup(t)
  await call('pause', { ...scope, paused: true })
  assert.equal(db.read('events').campaigns[0].paused, true)
  assert.equal(db.read('retail').campaigns[0].paused, false)
  await call('pause', { ...scope, paused: false })
  assert.equal(db.read('events').campaigns[0].paused, false)
})

test('Refuse to coerce pause strings to booleans over MCP', async (t) => {
  const { db, call } = await setup(t)
  await assert.rejects(call('pause', { ...scope, paused: 'false' }))
  assert.equal(db.read('events').campaigns[0].paused, false)
})

test('Keep archived policies unavailable to MCP clients', async (t) => {
  const { db, call } = await setup(t)
  db.change('events', (s) => {
    s.campaigns[0].archived = true
  })
  await assert.rejects(call('read', scope))
  await assert.rejects(call('fund', { ...scope, amountUsdc: '1' }))
})

test('Prevent MCP budget overflow before persisting a top up', async (t) => {
  const { db, call } = await setup(t)
  const before = db.read('events').campaigns[0]
  await assert.rejects(call('fund', { ...scope, amountUsdc: '99999999' }))
  assert.deepEqual(db.read('events').campaigns[0], before)
})

test('Read updated limits without changing historical spend', async (t) => {
  const { db, call } = await setup(t)
  const before = db.read('events').campaigns[0]
  await call('fund', { ...scope, amountUsdc: '1.2000001' })
  assert.deepEqual(await call('read', scope), { ...before, budget: '2001.2000001' })
})

test('Require an active approval before allowing MCP settlement', async (t) => {
  const { db, call } = await setup(t)
  const before = db.read('events')
  await assert.rejects(call('policy', request))
  await assert.rejects(call('settle_reward', request))
  assert.deepEqual(db.read('events'), before)
})

test('Keep repeated policy queries free of reservation side effects', async (t) => {
  const { db, call, pending } = await setup(t)
  pending()
  const before = db.read('events')
  for (let attempt = 0; attempt < 2; attempt++) {
    assert.deepEqual(await call('policy', request), { code: 0, campaign: before.campaigns[0] })
  }
  assert.deepEqual(db.read('events'), before)
})

test('Reevaluate allowlist changes before MCP reservation', async (t) => {
  const { db, call, pending } = await setup(t)
  pending()
  await call('policy', request)
  db.change('events', (s) => {
    s.campaigns[0].allowlist.shift()
  })
  assert.deepEqual(await call('settle_reward', request), { code: 2 })
  assert.equal(db.read('events').campaigns[0].today, '25')
})

test('Stop a replayed MCP reservation after the first debit', async (t) => {
  const { db, call, pending } = await setup(t)
  pending()
  assert.deepEqual(await call('settle_reward', request), { code: 0 })
  await assert.rejects(call('settle_reward', request))
  const after = db.read('events')
  assert.equal(after.campaigns[0].today, '40.0000000')
  assert.equal(after.events[0].status, 'RESERVED')
})

test('Prevent reservation of rejected proofs despite a stale job state', async (t) => {
  const { db, call, pending } = await setup(t)
  pending()
  db.change('events', (s) => {
    s.events[0].decision = 'reject'
  })
  await assert.rejects(call('settle_reward', request))
  assert.equal(db.read('events').campaigns[0].spent, '375')
})
