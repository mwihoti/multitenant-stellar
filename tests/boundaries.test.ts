import { test } from 'node:test'
import assert from 'node:assert/strict'
import { check, reserve } from '../apps/mcp-guardrail/policy.ts'
import { seed } from '../apps/api/seed.ts'
import { units, usdc } from '../shared/money.ts'

function reward() {
  const t = seed(true)[0]
  return { campaign: t.campaigns[0], proof: t.proofs[0] }
}

test('Allow the last available unit of daily budget', () => {
  const { campaign, proof } = reward()
  campaign.today = '199.9999999'
  proof.amountUsdc = '0.0000001'
  reserve(campaign, proof)
  assert.equal(campaign.today, '200.0000000')
  assert.equal(check(campaign, proof), 4)
})

test('Reject a lifetime overrun without changing either counter', () => {
  const { campaign, proof } = reward()
  campaign.spent = '1985.0000001'
  const original = structuredClone(campaign)
  assert.throws(() => reserve(campaign, proof), /budget exhausted/)
  assert.deepEqual(campaign, original)
})

test('Keep the per-payment ceiling inclusive at seven decimal places', () => {
  const { campaign, proof } = reward()
  proof.amountUsdc = campaign.perTxCap
  assert.equal(check(campaign, proof), 0)
  proof.amountUsdc = usdc(units(proof.amountUsdc) + 1)
  assert.equal(check(campaign, proof), 3)
})

test('Bind each approved rail to its own wallet', () => {
  const { campaign, proof } = reward()
  campaign.allowlist.push([campaign.allowlist[1][0], 'voucher'])
  proof.rail = 'voucher'
  assert.equal(check(campaign, proof), 2)
  campaign.allowlist.push([proof.recipient, 'voucher'])
  assert.equal(check(campaign, proof), 0)
})

test('Stop reservations for archived campaigns even if unpaused', () => {
  const { campaign, proof } = reward()
  campaign.archived = true
  campaign.paused = false
  assert.equal(check(campaign, proof), 1)
  assert.throws(() => reserve(campaign, proof))
})

test('Refuse stale and future policy days during preflight', () => {
  const { campaign, proof } = reward()
  const current = campaign.day
  for (const offset of [-1, 1]) {
    campaign.day = current + offset
    assert.equal(check(campaign, proof), 4)
  }
})

test('Apply fractional rewards without accumulating rounding errors', () => {
  const { campaign, proof } = reward()
  proof.amountUsdc = '0.0300001'
  for (let n = 0; n < 100; n++) reserve(campaign, proof)
  assert.equal(campaign.spent, '378.0000100')
  assert.equal(campaign.today, '28.0000100')
})

test('Prioritize a campaign pause over other denial reasons', () => {
  const { campaign, proof } = reward()
  campaign.paused = true
  campaign.allowlist = []
  campaign.today = campaign.dailyCap
  assert.equal(check(campaign, proof), 1)
  campaign.paused = false
  assert.equal(check(campaign, proof), 2)
})

test('Protect both spend counters from nonpositive rewards', () => {
  const { campaign, proof } = reward()
  for (const input of ['0', '0.0000000', '-1']) {
    proof.amountUsdc = input
    assert.throws(() => reserve(campaign, proof))
  }
  assert.equal(campaign.spent, '375')
  assert.equal(campaign.today, '25')
})

test('Allow exact lifetime exhaustion only once', () => {
  const { campaign, proof } = reward()
  campaign.spent = '1985'
  reserve(campaign, proof)
  assert.equal(units(campaign.spent), units(campaign.budget))
  assert.equal(check(campaign, proof), 5)
})
