import { approvalInput, type ApprovalEvent, type Tenant } from '../../shared/model.ts'
import { need, Problem } from './store.ts'

export function approve(t: Tenant, input: unknown) {
  const a = approvalInput.parse(input)
  const existing = t.events.find((e) => e.approvalId === a.approvalId)
  if (existing) {
    if (existing.proofId !== a.proofId || existing.decision !== a.decision)
      throw new Problem('This approval ID is already in use', 409)
    return existing
  }
  const p = need(t.proofs.find((p) => p.id === a.proofId))
  need(t.campaigns.find((c) => c.id === p.campaignId && !c.archived))
  if (t.events.some((e) => e.proofId === p.id)) throw new Problem('Proof already reviewed', 409)
  const e: ApprovalEvent = {
    ...a,
    created: Date.now(),
    status: a.decision === 'approve' ? 'QUEUED' : 'REJECTED',
  }
  t.events.unshift(e)
  return e
}
