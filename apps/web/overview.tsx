import {
  ArrowRight,
  Wallet,
  CircleDollarSign,
  CalendarDays,
  Sprout,
  Store,
  ChevronRight,
  Plus,
} from 'lucide-react'
import type { Tenant } from '../../shared/model.ts'
import { units, day } from '../../shared/money.ts'
import { Avatar, ago, money, waiting, type Open } from './ui.tsx'

export type Panel = { t: Tenant; open: Open; more: () => void; full: boolean }
export function Stats({ t }: { t: Tenant }) {
  const active = t.campaigns.filter((c) => !c.archived)
  const sum = (key: 'budget' | 'spent' | 'today' | 'dailyCap') =>
    active.reduce((n, c) => n + units(key === 'today' && c.day !== day() ? '0' : c[key]), 0) / 1e7
  const today = sum('today'),
    cap = sum('dailyCap'),
    spent = sum('spent'),
    budget = sum('budget')
  const percent = cap ? Math.round((today * 100) / cap) : 0
  return (
    <div className="stats">
      <section className="balance">
        <svg viewBox="0 0 330 150" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: 27 }, (_, n) => (
            <path
              key={n}
              d={
                'M 40 ' +
                (224 - n * 2) +
                ' Q 155 ' +
                (68 + n * 3) +
                ' 230 ' +
                (110 - n * 2) +
                ' T 360 ' +
                (-58 + n * 6)
              }
              fill="none"
              stroke="white"
              strokeWidth=".9"
              opacity=".23"
            />
          ))}
        </svg>
        <div>
          <Wallet />
          Remaining budget
        </div>
        <b>
          {money((Math.round(budget * 1e7) - Math.round(spent * 1e7)) / 1e7)} <small>USDC</small>
        </b>
        <small>
          Across {active.length} {active.length === 1 ? 'campaign' : 'campaigns'}
        </small>
      </section>
      <section>
        <div>
          <CircleDollarSign />
          Budget used
        </div>
        <b>
          {money(spent)} <small>USDC</small>
        </b>
        <small>Of {money(budget)} USDC allocated</small>
      </section>
      <section>
        <div>
          <CalendarDays />
          Daily cap <span>{percent}%</span>
        </div>
        <b>
          {money(today)} <small>/ {money(cap)} USDC</small>
        </b>
        <progress max={cap || 1} value={today} />
      </section>
    </div>
  )
}
export function InboxPanel({ t, open, full, more }: Panel) {
  const proofs = waiting(t.proofs, t.events)
  return (
    <section className="inbox">
      <div className="title">
        <h2>{full ? 'Awaiting review' : 'Proof inbox'}</h2>
        <b>{proofs.length}</b>
        {!full && (
          <button className="link" onClick={more}>
            View all <ArrowRight />
          </button>
        )}
      </div>
      {!proofs.length && <div className="empty">You’re all caught up.</div>}
      {proofs.slice(0, full ? undefined : 3).map((p) => (
        <div className="proof row" key={p.id}>
          <Avatar name={p.name} />
          <div className="flex">
            <strong>{p.name}</strong>
            <small>
              {t.campaigns.find((c) => c.id === p.campaignId)?.name} · {ago(p.created)}
            </small>
            {full && <p>{p.evidence}</p>}
          </div>
          <strong>
            {money(p.amountUsdc)} <small>USDC</small>
          </strong>
          <button className="outline" onClick={() => open({ kind: 'review', proof: p })}>
            Review
          </button>
        </div>
      ))}
      {!full && (
        <button className="add" onClick={() => open({ kind: 'submit' })}>
          <Plus size={15} /> Submit proof
        </button>
      )}
    </section>
  )
}
export function Campaigns({ t, open, full, more }: Panel) {
  const campaigns = t.campaigns.filter((c) => !c.archived)
  return (
    <section className="campaigns">
      <div className="title">
        <h2>{full ? 'All campaigns' : 'Campaigns'}</h2>
        {!full && (
          <button className="link" onClick={more}>
            View all <ArrowRight />
          </button>
        )}
      </div>
      {!campaigns.length && <div className="empty">Create your first campaign to get started.</div>}
      {campaigns.slice(0, full ? undefined : 2).map((c, i) => (
        <button
          className="campaign"
          key={c.id}
          onClick={() => open({ kind: 'campaign', campaign: c })}
        >
          <div>
            <span className={i % 2 ? 'peach' : 'mint'}>{i % 2 ? <Store /> : <Sprout />}</span>
            <strong className="flex">{c.name}</strong>
            <span className={c.paused ? 'tag gray' : 'tag'}>{c.paused ? 'Paused' : 'Active'}</span>
            <ChevronRight size={15} />
          </div>
          <small>
            Daily cap{' '}
            <span>
              {money(c.day === day() ? c.today : 0)} / {money(c.dailyCap)} USDC
            </span>
          </small>
          <progress max={Number(c.dailyCap)} value={c.day === day() ? Number(c.today) : 0} />
        </button>
      ))}
    </section>
  )
}
