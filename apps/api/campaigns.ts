import type { Express } from 'express'
import { z } from 'zod'
import { campaignInput, id, name, proofInput, type Campaign } from '../../shared/model.ts'
import { day, positive } from '../../shared/money.ts'
import { Store, need, Problem } from './store.ts'
import type { Config } from './config.ts'
import { Stellar } from '../mcp-guardrail/stellar.ts'
import type { Call } from '../agent/mcp.ts'

export function campaigns(app: Express, store: Store, call: Call, live?: Config) {
  app.get('/api/campaigns', (_, res) => {
    res.json(store.read(res.locals.tenant).campaigns.filter((c) => !c.archived))
  })
  app.post('/api/campaigns', async (req, res) => {
    const tenant = res.locals.tenant
    const input = live
      ? {
          name: name.parse(req.body.name),
          contractId: id.parse(req.body.contractId),
          ...(await new Stellar(live[tenant], req.body.contractId).read()),
        }
      : campaignInput.parse(req.body)
    const c: Campaign = {
      spent: '0',
      today: '0',
      day: day(),
      paused: false,
      ...input,
      id: crypto.randomUUID(),
    }
    if (!live) delete c.contractId
    store.change(tenant, (t) => {
      if (c.contractId && t.campaigns.some((other) => other.contractId === c.contractId))
        throw new Problem('Contract already registered', 409)
      t.campaigns.unshift(c)
    })
    res.status(201).json(c)
  })
  app.get('/api/campaigns/:key', async (req, res) => {
    res.json(
      await call('read', { tenant: res.locals.tenant, campaignId: id.parse(req.params.key) }),
    )
  })
  app.patch('/api/campaigns/:key', async (req, res) => {
    const tenant = res.locals.tenant,
      campaignId = id.parse(req.params.key)
    const change = z
      .object({ paused: z.boolean().optional(), name: name.optional() })
      .strict()
      .parse(req.body)
    if (change.paused !== undefined)
      await call('pause', { tenant, campaignId, paused: change.paused })
    res.json(
      store.change(tenant, (t) => {
        const c = need(t.campaigns.find((c) => c.id === campaignId && !c.archived))
        if (change.name) c.name = change.name
        return c
      }),
    )
  })
  app.post('/api/campaigns/:key/fund', async (req, res) => {
    res.json(
      await call('fund', {
        tenant: res.locals.tenant,
        campaignId: id.parse(req.params.key),
        amountUsdc: positive.parse(req.body.amountUsdc),
      }),
    )
  })
  app.delete('/api/campaigns/:key', (req, res) => {
    store.change(res.locals.tenant, (t) => {
      const c = need(t.campaigns.find((c) => c.id === req.params.key && !c.archived))
      const open = t.proofs.some(
        (p) =>
          p.campaignId === c.id &&
          !t.events.some(
            (e) =>
              e.proofId === p.id && ['REJECTED', 'POLICY_BLOCKED', 'SETTLED'].includes(e.status),
          ),
      )
      if (!c.paused || open)
        throw new Problem('Pause the campaign and resolve outstanding proofs first', 409)
      c.archived = true
    })
    res.status(204).end()
  })
  app.post('/api/proofs', (req, res) => {
    const input = proofInput.parse(req.body)
    res.status(201).json(
      store.change(res.locals.tenant, (t) => {
        need(t.campaigns.find((c) => c.id === input.campaignId && !c.archived))
        const proof = { ...input, id: crypto.randomUUID(), created: Date.now() }
        t.proofs.unshift(proof)
        return proof
      }),
    )
  })
}
