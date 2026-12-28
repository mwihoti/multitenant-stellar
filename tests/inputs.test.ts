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
