import { useState } from 'react'
import { ArrowRight, ChevronRight, CheckCircle2, ShieldX, Clock3, Ban } from 'lucide-react'
import type { ApprovalEvent } from '../../shared/model.ts'
import { ago, money, rails } from './ui.tsx'
import type { Panel } from './overview.tsx'

const labels = {
  REVIEW: 'Needs review',
  SETTLED: 'Settled',
  REJECTED: 'Rejected',
  POLICY_BLOCKED: 'Blocked',
  QUEUED: 'Queued',
  CHECKING: 'Checking',
  RESERVED: 'Reserved',
  PAYING: 'Paying',
}
export function Status({ event: e }: { event: ApprovalEvent }) {
  const Icon =
    e.status === 'SETTLED'
      ? CheckCircle2
      : e.status === 'POLICY_BLOCKED'
        ? ShieldX
        : e.status === 'REJECTED'
          ? Ban
          : Clock3
  return (
    <span className={'tag ' + e.status}>
      <Icon size={13} />
      {e.externalRef ? 'Stub issued' : labels[e.status]}
    </span>
  )
}
export function Ledger({ t, open, full, more }: Panel) {
  const [filter, set] = useState('')
  const items = t.events.filter((e) => !filter || filter === e.status)
  return (
    <section className="ledger">
      <div className="title">
        <h2>{full ? 'All activity' : 'Agent ledger'}</h2>
        {full ? (
          <select
            aria-label="Filter by status"
            value={filter}
            onChange={(e) => set(e.target.value)}
          >
            <option value="">All statuses</option>
            {Object.entries(labels).map(([k, v]) => (
              <option value={k} key={k}>
                {v}
              </option>
            ))}
          </select>
        ) : (
          <button className="link" onClick={more}>
            View all <ArrowRight />
          </button>
        )}
      </div>
      <div className="entry legend">
        <span>Recipient</span>
        <span>Campaign</span>
        <span>Reward</span>
        <span>Rail</span>
        <span>Status</span>
        <span>Time</span>
      </div>
      {!items.length && <div className="empty">No activity to show.</div>}
      {items.slice(0, full ? undefined : 4).map((e) => {
        const p = t.proofs.find((p) => p.id === e.proofId)!
        return (
          <button
            className="entry"
            key={e.approvalId}
            onClick={() => open({ kind: 'receipt', event: e })}
          >
            <strong>{p.name}</strong>
            <span>{t.campaigns.find((c) => c.id === p.campaignId)?.name}</span>
            <strong>
              {money(p.amountUsdc)} <small>USDC</small>
            </strong>
            <span>{rails[p.rail]}</span>
            <Status event={e} />
            <small>{ago(e.created)}</small>
            <ChevronRight size={15} />
          </button>
        )
      })}
    </section>
  )
}
