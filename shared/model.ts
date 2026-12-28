import { z } from 'zod'
import { positive, rail, units } from './money.ts'

export const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
export const wallet = z.string().regex(/^G[A-Z2-7]{55}$/)
export const name = z.string().trim().min(2).max(72)
export const campaignInput = z
  .object({
    name,
    budget: positive,
    perTxCap: positive,
    dailyCap: positive,
    allowlist: z
      .array(z.tuple([wallet, rail]))
      .min(1)
      .max(100),
    contractId: z
      .string()
      .regex(/^C[A-Z2-7]{55}$/)
      .optional(),
  })
  .refine(
    (c) => units(c.perTxCap) <= units(c.dailyCap) && units(c.dailyCap) <= units(c.budget),
    'Set the reward limit at or below the daily cap and the daily cap within budget',
  )

export const proofInput = z.object({
  campaignId: id,
  name,
  recipient: wallet,
  rail: rail.default('stellar'),
  amountUsdc: positive,
  evidence: z.string().trim().min(3).max(500),
})
export const approvalInput = z.object({
  approvalId: id,
  proofId: id,
  decision: z.enum(['approve', 'reject']),
})

export type Campaign = z.infer<typeof campaignInput> & {
  id: string
  paused: boolean
  spent: string
  today: string
  day: number
  archived?: boolean
}
export type Proof = z.infer<typeof proofInput> & { id: string; created: number }
export type ApprovalEvent = z.infer<typeof approvalInput> & {
  status:
    | 'REJECTED'
    | 'QUEUED'
    | 'CHECKING'
    | 'RESERVED'
    | 'PAYING'
    | 'POLICY_BLOCKED'
    | 'SETTLED'
    | 'REVIEW'
  created: number
  reason?: string
  receipt?: string
  txHash?: string
  latencyMs?: number
  externalRef?: string
}
export type Tenant = {
  id: string
  name: string
  sector: string
  campaigns: Campaign[]
  proofs: Proof[]
  events: ApprovalEvent[]
}
export type Job = { tenant: string; campaign: Campaign; proof: Proof; event: ApprovalEvent }
export function job(t: Tenant, e: ApprovalEvent): Job {
  const proof = t.proofs.find((p) => p.id === e.proofId)!
  return {
    tenant: t.id,
    event: e,
    proof,
    campaign: t.campaigns.find((c) => c.id === proof.campaignId)!,
  }
}
