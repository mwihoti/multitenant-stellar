import { useEffect, useRef, useState } from 'react'
import { Check, Pause, Play, X } from 'lucide-react'
import type { Tenant } from '../../shared/model.ts'
import { day } from '../../shared/money.ts'
import { money, Avatar, rails, type Modal } from './ui.tsx'
import { Status } from './ledger.tsx'
import type { Mutate } from './session.ts'

type Props = {
  t: Tenant
  demo: boolean
  modal: Modal
  mutate: Mutate
  close: (msg?: string) => void
}
const titles = {
  new: 'New campaign',
  submit: 'Submit proof',
  review: 'Review proof',
  receipt: 'Payment details',
  campaign: 'Campaign settings',
}
const amount = {
  type: 'number',
  step: '0.0000001',
  min: '0.0000001',
  max: '99999999',
  required: true,
}
const fields = (form: HTMLFormElement) =>
  Object.fromEntries(new FormData(form)) as Record<string, string>
const options = Object.entries(rails).map(([k, v]) => (
  <option key={k} value={k}>
    {v}
  </option>
))

export function Dialog({ t, demo, modal: m, mutate, close }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, report] = useState('')
  const [busy, lock] = useState(false)
  const [selected, choose] = useState(t.campaigns.find((c) => !c.archived)?.id)
  const event =
    m.kind === 'receipt' ? t.events.find((e) => e.approvalId === m.event.approvalId) : undefined
  const proof = m.kind === 'review' ? m.proof : t.proofs.find((p) => p.id === event?.proofId)
  const c = t.campaigns.find(
    (c) => c.id === (m.kind === 'campaign' ? m.campaign.id : proof?.campaignId || selected),
  )
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  async function send(path: string, data: unknown, message: string, method = 'POST') {
    if (busy) return
    lock(true)
    report('')
    try {
      await mutate(path, data, method)
      close(message)
    } catch (e) {
      report(e instanceof Error ? e.message : 'Could not complete your request')
      lock(false)
    }
  }
  function decide(decision: string) {
    void send(
      'approvals',
      { proofId: proof!.id, approvalId: crypto.randomUUID(), decision },
      decision === 'approve'
        ? 'Approved. Check the agent ledger for the result.'
        : 'Proof rejected',
    )
  }
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="title">
        <h2>{titles[m.kind]}</h2>
        <button disabled={busy} onClick={() => close()} aria-label="Close">
          <X size={19} />
        </button>
      </div>
      <fieldset disabled={busy}>
        {m.kind === 'new' && (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const { name, budget, perTxCap, dailyCap, addresses, rail, contractId } = fields(
                e.currentTarget,
              )
              void send(
                'campaigns',
                demo
                  ? {
                      name,
                      budget,
                      perTxCap,
                      dailyCap,
                      allowlist: addresses
                        .trim()
                        .split(/\s+/)
                        .map((a) => [a, rail]),
                    }
                  : { name, contractId },
                'Campaign created',
              )
            }}
          >
            <label>
              Campaign name
              <input
                required
                minLength={2}
                maxLength={72}
                name="name"
                placeholder="e.g. Summer referrals"
              />
            </label>
            {demo ? (
              <>
                <label>
                  Budget in USDC
                  <input {...amount} name="budget" defaultValue="500" />
                </label>
                <div className="pair">
                  <label>
                    Daily cap
                    <input {...amount} name="dailyCap" defaultValue="100" />
                  </label>
                  <label>
                    Per reward
                    <input {...amount} name="perTxCap" defaultValue="25" />
                  </label>
                </div>
                <label>
                  Reward rail<select name="rail">{options}</select>
                </label>
                <label>
                  Approved wallets
                  <textarea
                    required
                    name="addresses"
                    placeholder="One Stellar G address per line"
                    defaultValue={t.campaigns[0]?.allowlist[0]?.[0]}
                  />
                </label>
                <small>Demo only. Edit the sample address or add more wallets.</small>
              </>
            ) : (
              <>
                <label>
                  Deployed guardrail
                  <input name="contractId" required pattern="C[A-Z2-7]{55}" placeholder="C…" />
                </label>
                <small>
                  Relay imports limits and approved recipients from this testnet contract. Fund the
                  paying wallet separately.
                </small>
              </>
            )}
            <button className="primary">Create campaign</button>
          </form>
        )}
        {m.kind === 'submit' &&
          (!c ? (
            <p>Create a campaign first.</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void send('proofs', fields(e.currentTarget), 'Proof added to the inbox')
              }}
            >
              <label>
                Campaign
                <select name="campaignId" value={selected} onChange={(e) => choose(e.target.value)}>
                  {t.campaigns
                    .filter((c) => !c.archived)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Recipient name
                <input required minLength={2} maxLength={72} name="name" />
              </label>
              <label>
                Stellar wallet
                <input
                  key={c.id}
                  name="recipient"
                  required
                  defaultValue={demo ? c.allowlist[0][0] : ''}
                  pattern="G[A-Z2-7]{55}"
                  placeholder="G…"
                />
              </label>
              <div className="pair">
                <label>
                  Reward in USDC
                  <input name="amountUsdc" {...amount} />
                </label>
                <label>
                  Rail
                  <select key={c.id} name="rail" defaultValue={c.allowlist[0][1]}>
                    {options}
                  </select>
                </label>
              </div>
              <label>
                Evidence
                <textarea
                  name="evidence"
                  required
                  minLength={3}
                  maxLength={500}
                  placeholder="Order number, check-in record or referral link"
                />
              </label>
              <button className="primary">Submit proof</button>
            </form>
          ))}
        {proof && c && (
          <>
            <div className="person">
              <Avatar name={proof.name} />
              <div className="flex">
                <strong>{proof.name}</strong>
                <small>{c.name}</small>
              </div>
              <strong>{money(proof.amountUsdc)} USDC</strong>
            </div>
            <label>Evidence</label>
            <p className="evidence">{proof.evidence}</p>
            <label>{rails[proof.rail]} · recipient</label>
            <code>{proof.recipient}</code>
            {m.kind === 'review' && (
              <>
                <p>
                  {c.paused
                    ? 'This campaign is paused. The agent will block payment.'
                    : 'Approval sends this reward to the agent for policy checks.'}
                </p>
                <div className="pair">
                  <button className="outline" onClick={() => decide('reject')}>
                    Reject
                  </button>
                  <button className="primary" onClick={() => decide('approve')}>
                    <Check size={16} />
                    Approve
                  </button>
                </div>
              </>
            )}
            {event && (
              <div className="details">
                <Status event={event} />
                <p>{event.reason}</p>
                <label>Approval ID</label>
                <code>{event.approvalId}</code>
                {event.latencyMs !== undefined && <p>Agent time · {event.latencyMs} ms</p>}
                {event.txHash && (
                  <>
                    <label>{demo ? 'Simulation reference' : 'Transaction hash'}</label>
                    <code>{event.txHash}</code>
                  </>
                )}
                {event.externalRef && <code>{event.externalRef}</code>}
                {event.receipt && (
                  <details>
                    <summary>Payment receipt</summary>
                    <code>{event.receipt}</code>
                  </details>
                )}
              </div>
            )}
          </>
        )}
        {m.kind === 'campaign' && c && (
          <>
            <h3>{c.name}</h3>
            <p>
              {money(c.spent)} of {money(c.budget)} USDC used
            </p>
            <p>
              Today · {money(c.day === day() ? c.today : 0)} / {money(c.dailyCap)} USDC
            </p>
            <small>Resets at 00:00 UTC · {money(c.perTxCap)} USDC max per reward</small>
            <details>
              <summary>Approved wallets ({c.allowlist.length})</summary>
              {c.allowlist.map(([a, r], i) => (
                <code key={i}>
                  {r} · {a}
                </code>
              ))}
            </details>
            <button
              className="outline"
              onClick={() =>
                send(
                  'campaigns/' + c.id,
                  { paused: !c.paused },
                  c.paused ? 'Campaign resumed' : 'Campaign paused',
                  'PATCH',
                )
              }
            >
              {c.paused ? <Play size={15} /> : <Pause size={15} />}
              {c.paused ? 'Resume' : 'Pause'} campaign
            </button>
            <form
              className="fund"
              onSubmit={(e) => {
                e.preventDefault()
                void send(
                  'campaigns/' + c.id + '/fund',
                  fields(e.currentTarget),
                  'Budget increased',
                )
              }}
            >
              <label>
                Increase budget in USDC
                <input {...amount} name="amountUsdc" placeholder="100" />
              </label>
              <small>This raises the spending limit. It does not deposit funds.</small>
              <button className="primary">Add budget</button>
            </form>
          </>
        )}
      </fieldset>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {busy && <p className="busy">Working…</p>}
    </dialog>
  )
}
