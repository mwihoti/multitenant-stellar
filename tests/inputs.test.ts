import { test } from 'node:test'
import assert from 'node:assert/strict'
import { campaignInput, proofInput, approvalInput } from '../shared/model.ts'
import { units, usdc } from '../shared/money.ts'
import { seed } from '../apps/api/seed.ts'

const example = seed(true)[0]
const proof = example.proofs[0]
const campaign = example.campaigns[0]

test('Reject ambiguous decimal notation on proof submission', () => {
  for (const amountUsdc of ['1e2', '2,500', '01', ' 10', '1.12345678', 2, 0, null]) {
    assert.equal(proofInput.safeParse({ ...proof, amountUsdc }).success, false)
  }
})

test('Round trip USDC across the supported integer range', () => {
  for (const n of [0, 1, 9999999, 10000000, 123456789012345, 999999999999999]) {
    assert.equal(units(usdc(n)), n)
  }
  assert.throws(() => usdc(1000000000000000))
})

test('Reject fractional or unsafe atomic units during serialization', () => {
  for (const n of [1.25, -1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => usdc(n), /Invalid amount/)
  }
})

test('Default omitted payout rails to Stellar while rejecting unknown rails', () => {
  assert.equal(proofInput.parse({ ...proof, rail: undefined }).rail, 'stellar')
  assert.equal(proofInput.safeParse({ ...proof, rail: 'unknown' }).success, false)
})

test('Trim evidence and enforce meaningful proof length', () => {
  const evidence = '  order #004  '
  assert.equal(proofInput.parse({ ...proof, evidence }).evidence, 'order #004')
  for (const bad of ['     ', '  xy  ', 'x'.repeat(501)]) {
    assert.equal(proofInput.safeParse({ ...proof, evidence: bad }).success, false)
  }
})

test('Exclude client supplied identifiers and accounting fields from new proofs', () => {
  const parsed = proofInput.parse({ ...proof, status: 'SETTLED', spent: '100', tenant: 'events' })
  for (const key of ['id', 'created', 'tenant', 'status', 'spent']) assert.ok(!(key in parsed))
})

test('Enforce ordered reward daily and total limits', () => {
  const caps = { ...campaign, budget: '1', dailyCap: '1', perTxCap: '1' }
  assert.ok(campaignInput.safeParse(caps).success)
  assert.equal(campaignInput.safeParse({ ...caps, budget: '0.9999999' }).success, false)
  assert.equal(campaignInput.safeParse({ ...caps, perTxCap: '1.0000001' }).success, false)
})

test('Reject empty oversized and malformed wallet lists', () => {
  for (const allowlist of [
    [],
    Array(101).fill(campaign.allowlist[0]),
    [['invalid', 'stellar']],
    [[proof.recipient, 'cash']],
  ]) {
    assert.equal(campaignInput.safeParse({ ...campaign, allowlist }).success, false)
  }
})

test('Reject private key shaped strings as recipient addresses', () => {
  const secret = 'S' + 'A'.repeat(55)
  assert.equal(proofInput.safeParse({ ...proof, recipient: secret }).success, false)
  assert.equal(
    campaignInput.safeParse({ ...campaign, allowlist: [[secret, 'stellar']] }).success,
    false,
  )
})

test('Accept portable approval keys and reject ambiguous identifiers', () => {
  const input = { decision: 'approve', proofId: proof.id, approvalId: 'order_12-34' }
  assert.deepEqual(approvalInput.parse(input), input)
  for (const approvalId of ['', ' 123', 'a/b', 'a'.repeat(81)]) {
    assert.equal(approvalInput.safeParse({ ...input, approvalId }).success, false)
  }
})
