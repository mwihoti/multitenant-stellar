import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../apps/api/app.ts'
import { Store } from '../apps/api/store.ts'
import { seed } from '../apps/api/seed.ts'
import { simulation } from '../apps/api/demo.ts'
import { guardrail } from '../apps/mcp-guardrail/server.ts'
import { connect } from '../apps/agent/mcp.ts'
import { worker } from '../apps/agent/worker.ts'
import { payer, decode } from '../apps/agent/payment.ts'
import { transport } from './http.ts'

async function fixture(t: TestContext, latePause = false) {
  const store = new Store(':memory:', seed(true))
  const mcp = await connect(guardrail(store))
  t.after(async () => {
    await mcp.close()
    store.db.close()
  })
  const trace: string[] = []
  const protocol = simulation()
  const sign = protocol.sign
  protocol.sign = (j, res) => {
    trace.push('sign')
    return sign(j, res)
  }
  let active = Promise.resolve()
  const app = api(store, mcp.call, protocol, 'internal', () => (active = drain()))
  const send = transport(app)
  const call = async (name: string, args: Record<string, unknown>) => {
    trace.push(name)
    return mcp.call(name, args)
  }
  const pay = payer('http://localhost', 'internal', protocol, call, async (input, init) => {
    const r = await send(input, init)
    if (latePause)
      store.change('retail', (s) => {
        s.campaigns[0].paused = true
      })
    trace.push(String(r.status))
    return r
  })
  const drain = worker(store, call, pay)
  const post = (path: string, body: unknown, tenant = 'retail') =>
    send(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-workspace': tenant },
      body: JSON.stringify(body),
    })
  const approve = async (proofId = 'proof-0', approvalId = 'approval-1') => {
    const response = await post('/api/approvals', { proofId, approvalId, decision: 'approve' })
    assert.equal(response.status, 200)
    await active
    return store.read('retail').events.find((e) => e.approvalId === approvalId)!
  }
  return { store, approve, post, trace, send, mcp }
}

test('approval → MCP → challenge → one signature → saved receipt', async (t) => {
  const { store, approve, trace } = await fixture(t)
  const e = await approve()
  assert.deepEqual(trace, ['policy', 'settle_reward', '402', 'read', 'sign', '200'])
  assert.equal(e.status, 'SETTLED')
  assert.equal(decode(e.receipt!).transaction, e.txHash)
  assert.ok(e.latencyMs! >= 0)
  assert.equal(store.read('retail').campaigns[0].today, '40.0000000')
  assert.equal((await approve()).txHash, e.txHash)
  assert.equal(trace.filter((x) => x === 'sign').length, 1)
})

for (const [field, value, reason] of [
  ['today', '195', /Daily cap/],
  ['allowlist', [['G' + 'B'.repeat(55), 'stellar']], /Recipient/],
  ['paused', true, /paused/],
  ['perTxCap', '10', /per-payment/],
  ['spent', '1999', /exhausted/],
] as const)
  test('no signature on ' + field + ' denial', async (t) => {
    const { store, approve, trace } = await fixture(t)
    store.change('retail', (s) => Object.assign(s.campaigns[0], { [field]: value }))
    const e = await approve()
    assert.equal(e.status, 'POLICY_BLOCKED')
    assert.match(e.reason!, reason)
    assert.deepEqual(trace, ['policy'])
  })

test('decision conflicts, tenant boundaries and worker credentials', async (t) => {
  const { store, approve, post, send } = await fixture(t)
  await approve()
  const body = { decision: 'approve', proofId: 'proof-0', approvalId: 'approval-1' }
  for (const delta of [{ proofId: 'proof-1' }, { approvalId: 'different' }])
    assert.equal((await post('/api/approvals', { ...body, ...delta })).status, 409)
  assert.equal((await post('/api/settlements/execute', body)).status, 401)
  assert.equal((await send('/api/state')).status, 401)
  assert.equal(store.read('creator').events.length, 5)
  assert.equal(store.ids().length, 3)
})

test('new UTC day resets only the daily counter', async (t) => {
  const { store, approve } = await fixture(t)
  store.change('retail', (s) => {
    s.campaigns[0].day--
    s.campaigns[0].today = '200'
  })
  assert.equal((await approve()).status, 'SETTLED')
  const c = store.read('retail').campaigns[0]
  assert.equal(c.today, '15.0000000')
  assert.equal(c.spent, '390.0000000')
})

test('MCP outage blocks signing', async (t) => {
  const { mcp, trace, approve } = await fixture(t)
  await mcp.close()
  assert.equal((await approve()).status, 'POLICY_BLOCKED')
  assert.deepEqual(trace, ['policy'])
})

for (const rail of ['voucher', 'offramp'] as const)
  test(rail + ' returns a stub reference without signing', async (t) => {
    const { store, trace, approve } = await fixture(t)
    store.change('retail', (s) => {
      s.proofs[0].rail = rail
      s.campaigns[0].allowlist.push([s.proofs[0].recipient, rail])
    })
    assert.match((await approve()).externalRef!, new RegExp(rail + '-stub'))
    assert.deepEqual(trace, ['policy', 'settle_reward'])
  })

test('pause between challenge and payment stops the signer', async (t) => {
  const { approve, trace } = await fixture(t, true)
  assert.equal((await approve()).status, 'POLICY_BLOCKED')
  assert.deepEqual(trace, ['policy', 'settle_reward', '402', 'read'])
})

test('create, fund, rename, pause and archive with integer precision', async (t) => {
  const { store, post, send } = await fixture(t)
  const headers = { 'Content-Type': 'application/json', 'X-Workspace': 'retail' }
  const created = await post('/api/campaigns', {
    name: 'Independent rewards',
    budget: '100',
    dailyCap: '20',
    perTxCap: '5',
    allowlist: [['G' + 'A'.repeat(55), 'stellar']],
  })
  assert.equal(created.status, 201)
  const url = '/api/campaigns/' + (await created.json()).id
  assert.equal((await post(url + '/fund', { amountUsdc: '0.0000001' })).status, 200)
  assert.equal((await send(url, { method: 'DELETE', headers })).status, 409)
  const changed = await send(url, {
    method: 'PATCH',
    headers,
    body: JSON.stringify({ paused: true, name: 'Local series' }),
  })
  assert.equal((await changed.json()).budget, '100.0000001')
  assert.equal((await send(url, { method: 'DELETE', headers })).status, 204)
  assert.equal(store.read('retail').campaigns[0].archived, true)
})

test('concurrent copies of one decision produce one payment', async (t) => {
  const { post, store, trace } = await fixture(t)
  const copies = await Promise.all(
    Array.from({ length: 8 }, () =>
      post('/api/approvals', { decision: 'approve', proofId: 'proof-0', approvalId: 'concurrent' }),
    ),
  )
  assert.ok(copies.every((r) => r.ok))
  for (let i = 0; i < 50 && store.read('retail').events[0].status !== 'SETTLED'; i++)
    await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(store.read('retail').events[0].status, 'SETTLED')
  assert.equal(trace.filter((v) => v === 'sign').length, 1)
})
