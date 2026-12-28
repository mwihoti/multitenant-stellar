import type { Express } from 'express'
import { z } from 'zod'
import { id, job } from '../../shared/model.ts'
import { execute, type Protocol } from '../agent/payment.ts'
import { Store, need, Problem } from './store.ts'

export function settlements(app: Express, store: Store, protocol: Protocol, token: string) {
  app.post(
    execute,
    (req, res, next) => {
      if (req.get('Authorization') !== 'Bearer ' + token)
        throw new Problem('Worker credentials required', 401)
      const { tenant, approvalId } = z.object({ tenant: id, approvalId: id }).parse(req.body)
      const signed = !!req.get('PAYMENT-SIGNATURE')
      const j = store.change(tenant, (t) => {
        const e = need(t.events.find((e) => e.approvalId === approvalId && e.status === 'RESERVED'))
        const j = job(t, e)
        if (j.campaign.paused || j.campaign.archived || j.proof.rail !== 'stellar')
          throw new Problem('Payment stopped', 409)
        // Claim before any asynchronous facilitator call. A lost response requires reconciliation.
        if (signed) e.status = 'PAYING'
        return j
      })
      return protocol.gate(j)(req, res, next)
    },
    (req, res) => {
      if (!req.get('PAYMENT-SIGNATURE')) throw new Problem('Missing payment', 402)
      res.json({ accepted: true })
    },
  )
}
