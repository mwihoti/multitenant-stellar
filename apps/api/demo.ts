import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { terms, encode, type Protocol } from '../agent/payment.ts'
import { network } from '../../shared/money.ts'
import type { Job } from '../../shared/model.ts'

// Local protocol fixture. These signatures are unusable on Stellar.
export function simulation(): Protocol {
  const key = randomBytes(32)
  const signature = (j: Job) =>
    createHmac('sha256', key)
      .update(JSON.stringify([j.tenant, j.event.approvalId, terms(j)]))
      .digest('base64')
  return {
    async sign(j) {
      return { 'PAYMENT-SIGNATURE': signature(j) }
    },
    gate: (j) => (req, res, next) => {
      if (req.get('PAYMENT-SIGNATURE') !== signature(j)) {
        res
          .set('PAYMENT-REQUIRED', encode({ x402Version: 2, accepts: [terms(j)] }))
          .status(402)
          .end()
        return
      }
      res.set(
        'PAYMENT-RESPONSE',
        encode({ success: true, network, transaction: 'simulated-' + randomUUID() }),
      )
      next()
    },
  }
}
