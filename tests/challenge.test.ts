import { test } from 'node:test'
import assert from 'node:assert/strict'
import { seed } from '../apps/api/seed.ts'
import { job } from '../shared/model.ts'
import { encode, payer, terms } from '../apps/agent/payment.ts'
import { simulation } from '../apps/api/demo.ts'

test('tampered offers never reach the payment signer', async () => {
  const t = seed(true)[0]
  const j = job(t, t.events[0])
  let count = 0
  const protocol = simulation()
  protocol.sign = async () => {
    count++
    return {}
  }
  for (const delta of [
    { payTo: 'another' },
    { amount: '1' },
    { network: 'stellar:pubnet' },
    { asset: 'wrong' },
  ]) {
    const send = async () =>
      new Response(null, {
        status: 402,
        headers: {
          'PAYMENT-REQUIRED': encode({ x402Version: 2, accepts: [{ ...terms(j), ...delta }] }),
        },
      })
    const pay = payer('http://localhost', 'fake', protocol, async () => j.campaign, send)
    await assert.rejects(pay(j))
  }
  assert.equal(count, 0)
})
