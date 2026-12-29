import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { seed } from '../apps/api/seed.ts'
import { Store } from '../apps/api/store.ts'
import { approve } from '../apps/api/approvals.ts'
import { worker, recover, beforeSignature } from '../apps/agent/worker.ts'
import { job } from '../shared/model.ts'
import { connect } from '../apps/agent/mcp.ts'
import { guardrail } from '../apps/mcp-guardrail/server.ts'

function queue(t: TestContext) {
  const store = new Store(':memory:', seed(true))
  t.after(() => store.db.close())
  const enqueue = (tenant = 'retail', n = 0) =>
    store.change(tenant, (s) =>
      approve(s, {
        approvalId: 'payment-' + n,
        proofId: 'proof-' + n,
        decision: 'approve',
      }),
    )
  const event = () => store.read('retail').events[0]
  enqueue()
  return { store, enqueue, event }
}

test('Quarantine all incomplete payment states after a restart', (t) => {
  const { store, event } = queue(t)
  for (const status of ['CHECKING', 'RESERVED', 'PAYING'] as const) {
    store.change('retail', (s) => {
      s.events[0].status = status
    })
    recover(store)
    assert.equal(event().status, 'REVIEW')
    assert.match(event().reason!, /Interrupted/)
  }
})

test('Keep untouched jobs and settled receipts stable during recovery', (t) => {
  const { store } = queue(t)
  const previous = store.read('retail').events
  recover(store)
  recover(store)
  assert.deepEqual(store.read('retail').events, previous)
})

test('Reject a policy response for a different campaign before reserving', async (t) => {
  const { store, event } = queue(t)
  const calls: string[] = []
  await worker(
    store,
    async (name) => {
      calls.push(name)
      return { code: 0, campaign: store.read('retail').campaigns[1] }
    },
    async () => {
      throw Error('unexpected payment')
    },
  )()
  assert.equal(event().status, 'POLICY_BLOCKED')
  assert.deepEqual(calls, ['policy'])
})

test('Fail closed on unknown policy result codes', async (t) => {
  const { store, event } = queue(t)
  const calls: string[] = []
  await worker(
    store,
    async (name) => {
      calls.push(name)
      return { code: 6, campaign: store.read('retail').campaigns[0] }
    },
    async () => {
      throw Error('unexpected payment')
    },
  )()
  assert.equal(event().status, 'POLICY_BLOCKED')
  assert.deepEqual(calls, ['policy'])
})

test('Honor a cap denial returned during reservation', async (t) => {
  const { store, event } = queue(t)
  let payments = 0
  await worker(
    store,
    async (name) =>
      name === 'policy' ? { code: 0, campaign: store.read('retail').campaigns[0] } : { code: 4 },
    async () => {
      payments++
      return { externalRef: 'unexpected' }
    },
  )()
  assert.equal(event().status, 'POLICY_BLOCKED')
  assert.match(event().reason!, /Daily cap/)
  assert.equal(payments, 0)
})

test('Route an ambiguous reservation timeout to review without retry', async (t) => {
  const { store, event } = queue(t)
  let attempts = 0
  const drain = worker(
    store,
    async (name) => {
      if (name === 'policy') return { code: 0, campaign: store.read('retail').campaigns[0] }
      attempts++
      throw Error('timeout')
    },
    async () => {
      throw Error('unexpected payment')
    },
  )
  await drain()
  await drain()
  assert.equal(event().status, 'REVIEW')
  assert.equal(attempts, 1)
})

test('Retain reserved spend after a lost settlement receipt', async (t) => {
  const { store, event } = queue(t)
  const mcp = await connect(guardrail(store))
  t.after(() => mcp.close())
  let attempts = 0
  const drain = worker(store, mcp.call, async () => {
    attempts++
    throw Error('response lost')
  })
  await drain()
  recover(store)
  await drain()
  assert.equal(event().status, 'REVIEW')
  assert.equal(store.read('retail').campaigns[0].today, '40.0000000')
  assert.equal(attempts, 1)
})

test('Drain workspaces fairly and preserve approval order inside each queue', async (t) => {
  const { store, enqueue } = queue(t)
  enqueue('retail', 1)
  enqueue('events')
  const mcp = await connect(guardrail(store))
  t.after(() => mcp.close())
  const sent: string[] = []
  await worker(store, mcp.call, async (j) => {
    sent.push(j.tenant + '/' + j.proof.id)
    return { externalRef: 'fixture' }
  })()
  assert.deepEqual(
    sent.filter((v) => v.startsWith('retail')),
    ['retail/proof-0', 'retail/proof-1'],
  )
  assert.ok(sent.indexOf('events/proof-0') >= 0 && sent.indexOf('events/proof-0') < 2)
})

test('Stop the signer if the reservation disappears from the daily counter', async (t) => {
  const { store, event } = queue(t)
  const j = job(store.read('retail'), event())
  await assert.rejects(beforeSignature(async () => ({ ...j.campaign, today: '0' }), j))
})

test('Check the contract binding again at signing time', async (t) => {
  const { store, event } = queue(t)
  const j = job(store.read('retail'), event())
  j.campaign.contractId = 'C' + 'A'.repeat(55)
  const swapped = { ...j.campaign, contractId: 'C' + 'B'.repeat(55) }
  await assert.rejects(beforeSignature(async () => swapped, j))
})
