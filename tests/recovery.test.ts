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
