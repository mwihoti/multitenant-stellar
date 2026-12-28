import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { id, job, type Tenant } from '../../shared/model.ts'
import { positive, units, usdc } from '../../shared/money.ts'
import { Store, need } from '../api/store.ts'
import type { Config } from '../api/config.ts'
import { check, reserve } from './policy.ts'
import { Stellar } from './stellar.ts'

const scope = { tenant: id, campaignId: id }
const request = { tenant: id, approvalId: id }
const reply = (data: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(data) }],
})
const campaign = (t: Tenant, key: string) =>
  need(t.campaigns.find((c) => c.id === key && !c.archived))
function pending(t: Tenant, key: string) {
  return job(
    t,
    need(
      t.events.find(
        (e) => e.approvalId === key && e.status === 'CHECKING' && e.decision === 'approve',
      ),
    ),
  )
}
export function guardrail(store: Store, live?: Config) {
  const server = new McpServer({ name: 'campaign-guardrail', version: '1.0.0' })
  const chain = (tenant: string, contract?: string) =>
    live ? new Stellar(live[tenant], contract) : null
  server.registerTool('read', { inputSchema: scope }, async ({ tenant, campaignId }) => {
    const c = campaign(store.read(tenant), campaignId)
    const remote = chain(tenant, c.contractId)
    return reply(remote ? { ...c, ...(await remote.read()) } : c)
  })
  server.registerTool(
    'pause',
    { inputSchema: { ...scope, paused: z.boolean() } },
    async ({ tenant, campaignId, paused }) => {
      const c = campaign(store.read(tenant), campaignId)
      await chain(tenant, c.contractId)?.admin('pause', String(paused))
      store.change(tenant, (t) => {
        campaign(t, campaignId).paused = paused
      })
      return reply(true)
    },
  )
  server.registerTool(
    'fund',
    { inputSchema: { ...scope, amountUsdc: positive } },
    async ({ tenant, campaignId, amountUsdc }) => {
      const c = campaign(store.read(tenant), campaignId)
      usdc(units(c.budget) + units(amountUsdc))
      await chain(tenant, c.contractId)?.admin('fund', amountUsdc)
      store.change(tenant, (t) => {
        const current = campaign(t, campaignId)
        current.budget = usdc(units(current.budget) + units(amountUsdc))
      })
      return reply(true)
    },
  )
  server.registerTool('policy', { inputSchema: request }, async ({ tenant, approvalId }) => {
    const j = pending(store.read(tenant), approvalId)
    const remote = chain(tenant, j.campaign.contractId)
    const c = remote ? { ...j.campaign, ...(await remote.read()) } : j.campaign
    if (remote) store.change(tenant, (t) => Object.assign(campaign(t, c.id), c))
    const code = check(c, j.proof) || (remote ? await remote.evaluate(j, false) : 0)
    return reply({ code, campaign: c })
  })
  server.registerTool('settle_reward', { inputSchema: request }, async ({ tenant, approvalId }) => {
    const j = pending(store.read(tenant), approvalId)
    const remote = chain(tenant, j.campaign.contractId)
    const before = remote ? { ...j.campaign, ...(await remote.read()) } : j.campaign
    const code = check(before, j.proof)
    if (code) return reply({ code })
    if (remote) await remote.evaluate(j, true)
    const state = await remote?.read()
    store.change(tenant, (t) => {
      const current = pending(t, approvalId)
      if (state) Object.assign(current.campaign, state)
      else reserve(current.campaign, current.proof)
      current.event.status = 'RESERVED'
    })
    return reply({ code: 0 })
  })
  return server
}
