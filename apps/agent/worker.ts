import { z } from 'zod'
import { job, campaignInput, type ApprovalEvent } from '../../shared/model.ts'
import { day, decimal, units } from '../../shared/money.ts'
import { Store, need } from '../api/store.ts'
import { check, reasons } from '../mcp-guardrail/policy.ts'
import { adapters, type Pay } from './adapters.ts'
import type { Call } from './mcp.ts'

export const snapshot = campaignInput.safeExtend({
  id: z.string(),
  paused: z.boolean(),
  spent: decimal,
  today: decimal,
  day: z.number().int(),
})
const assessment = z.object({ code: z.number().int().min(0).max(5), campaign: snapshot })

export class LateDenial extends Error {}

// The contract has already counted this reservation. Recheck without adding it twice.
export async function beforeSignature(call: Call, j: ReturnType<typeof job>) {
  const c = snapshot.parse(await call('read', { tenant: j.tenant, campaignId: j.campaign.id }))
  if (c.id !== j.campaign.id || c.contractId !== j.campaign.contractId || day() !== c.day)
    throw Error()
  if (c.paused) throw new LateDenial(reasons[1])
  if (!c.allowlist.some(([a, r]) => a === j.proof.recipient && r === j.proof.rail))
    throw new LateDenial(reasons[2])
  const n = units(j.proof.amountUsdc)
  if (n <= 0 || n > units(c.perTxCap)) throw new LateDenial(reasons[3])
  if (
    units(c.today) < n ||
    units(c.today) > units(c.dailyCap) ||
    units(c.spent) < n ||
    units(c.spent) > units(c.budget)
  )
    throw Error()
}

export function worker(store: Store, call: Call, pay: Pay) {
  const rails = adapters(pay)
  let running = false
  async function processOne(tenant: string, approvalId: string) {
    const start = performance.now()
    const request = { tenant, approvalId }
    const j = store.change(tenant, (t) => {
      const e = need(t.events.find((e) => e.approvalId === approvalId && e.status === 'QUEUED'))
      e.status = 'CHECKING'
      return job(t, e)
    })
    const finish = (change: Partial<ApprovalEvent>) =>
      store.change(tenant, (t) => {
        const e = need(t.events.find((e) => e.approvalId === approvalId))
        Object.assign(e, change, { latencyMs: Math.round(performance.now() - start) })
      })
    let reserving = false
    try {
      const { code, campaign } = assessment.parse(await call('policy', request))
      if (campaign.id !== j.campaign.id || campaign.contractId !== j.campaign.contractId)
        throw Error()
      const denial = code || check(campaign, j.proof)
      if (denial) return finish({ status: 'POLICY_BLOCKED', reason: reasons[denial] })
      reserving = true
      const reserved = z
        .object({ code: z.number().int().min(0).max(5) })
        .parse(await call('settle_reward', request))
      if (reserved.code) throw new LateDenial(reasons[reserved.code])
      const result = await rails[j.proof.rail].fulfill(j)
      finish({ status: 'SETTLED', ...result })
    } catch (error) {
      if (error instanceof LateDenial)
        return finish({ status: 'POLICY_BLOCKED', reason: error.message })
      finish(
        reserving
          ? {
              status: 'REVIEW',
              reason: 'Check the reservation and payment before taking further action',
            }
          : { status: 'POLICY_BLOCKED', reason: 'Could not verify campaign policy' },
      )
    }
  }
  return async function drain() {
    if (running) return
    running = true
    try {
      for (;;) {
        let found = false
        for (const tenant of store.ids()) {
          const next = store.read(tenant).events.findLast((e) => e.status === 'QUEUED')
          if (next) {
            found = true
            await processOne(tenant, next.approvalId)
          }
        }
        if (!found) return
      }
    } finally {
      running = false
    }
  }
}

export function recover(store: Store) {
  for (const tenant of store.ids())
    store.change(tenant, (t) => {
      for (const e of t.events)
        if (['CHECKING', 'RESERVED', 'PAYING'].includes(e.status)) {
          e.status = 'REVIEW'
          e.reason = 'Interrupted job. Reconcile with the ledger before retrying.'
        }
    })
}
