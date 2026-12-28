import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import {
  LayoutDashboard,
  Megaphone,
  Inbox,
  ScrollText,
  ChevronsUpDown,
  Plus,
  Menu,
  X,
  Leaf,
  LogOut,
  PanelLeft,
  ChevronRight,
  FlaskConical,
} from 'lucide-react'
import { useWorkspace } from './session.ts'
import { waiting, type Modal } from './ui.tsx'
import { Stats, InboxPanel, Campaigns } from './overview.tsx'
import { Ledger } from './ledger.tsx'
import { Dialog } from './dialog.tsx'
import './style.css'

const pages = ['Overview', 'Campaigns', 'Proof inbox', 'Agent ledger']
const icons = [LayoutDashboard, Megaphone, Inbox, ScrollText]
function Brand() {
  return (
    <div className="brand">
      <svg width="32" height="32" viewBox="0 0 32 32" fill="none">
        <path fill="currentColor" d="M0 23 12 3h9L9 23zM11 29 23 9h9L20 29z" />
      </svg>
      Relay
    </div>
  )
}
function Room() {
  const { session, key, select, state: t, online, error, report, mutate } = useWorkspace()
  const [page, navigate] = useState(0)
  const [modal, open] = useState<Modal>()
  const [menu, show] = useState(false)
  const [compact, collapse] = useState(false)
  const [toast, notify] = useState('')
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 30000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => notify(''), 3500)
    return () => clearTimeout(timer)
  }, [toast])
  if (!session || !t)
    return (
      <main className="welcome">
        <Brand />
        {session && !session.demo && !key ? (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              report('')
              select(String(new FormData(e.currentTarget).get('token')))
            }}
          >
            <h2>Open your workspace</h2>
            <input name="token" type="password" placeholder="Access token" required />
            <button className="primary">Continue</button>
          </form>
        ) : (
          !error && <p>Connecting to your workspace…</p>
        )}
        <p>{error}</p>
      </main>
    )
  const queue = waiting(t.proofs, t.events)
  const go = (index: number) => {
    navigate(index)
    show(false)
  }
  return (
    <div className={'shell ' + (menu ? 'menu ' : '') + (compact ? 'compact' : '')}>
      {menu && <button aria-label="Close menu" className="scrim" onClick={() => show(false)} />}
      <aside>
        <Brand />
        <button className="mobile close" aria-label="Close" onClick={() => show(false)}>
          <X />
        </button>
        <div className="workspace">
          <span className="leaf">
            <Leaf size={18} />
          </span>
          <div>
            <strong>{t.name}</strong>
            <small>{t.sector}</small>
          </div>
          {session.demo && (
            <>
              <ChevronsUpDown size={15} />
              <select
                aria-label="Switch workspace"
                value={t.id}
                onChange={(e) => {
                  select(e.target.value)
                  go(0)
                  open(undefined)
                }}
              >
                {session.workspaces.map((w) => (
                  <option value={w.id} key={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        <label className="navlabel">Workspace</label>
        <nav>
          {pages.map((label, i) => {
            const Icon = icons[i]
            return (
              <button key={label} className={page === i ? 'chosen' : ''} onClick={() => go(i)}>
                <Icon size={18} />
                {label}
                {i === 2 && <b>{queue.length}</b>}
              </button>
            )
          })}
        </nav>
        <div className="environment">
          <strong>
            <FlaskConical size={16} />
            {session.demo ? 'Demo mode' : 'Stellar testnet'}
          </strong>
          <p>
            {session.demo
              ? 'Payments are simulated. No funds will move.'
              : 'Only use testnet funds.'}
          </p>
        </div>
        <div className="profile">
          <span>OP</span>
          <div>
            <strong>Operator</strong>
            <small>{t.name}</small>
          </div>
          {!session.demo && (
            <button aria-label="Sign out" onClick={() => select('')}>
              <LogOut size={16} />
            </button>
          )}
        </div>
      </aside>
      <main>
        <header>
          <button className="mobile" onClick={() => show(true)} aria-label="Menu">
            <Menu />
          </button>
          <button
            className="desktop"
            aria-label="Toggle sidebar"
            onClick={() => collapse(!compact)}
          >
            <PanelLeft size={18} />
          </button>
          <span>{t.name}</span>
          <ChevronRight size={14} />
          <strong>{pages[page]}</strong>
          <span className={'online ' + (online ? '' : 'offline')}>
            <i />
            {session.demo ? 'Demo · ' : 'Testnet · '}
            {online ? 'Connected' : 'Reconnecting'}
          </span>
        </header>
        <div className="body">
          <div className="heading">
            <h1>{pages[page]}</h1>
            {page !== 3 && (
              <button
                className="primary"
                onClick={() => open({ kind: page === 2 ? 'submit' : 'new' })}
              >
                <Plus size={17} />
                {page === 2 ? 'Submit proof' : 'New campaign'}
              </button>
            )}
          </div>
          {page === 0 && <Stats t={t} />}
          <div className={page === 0 ? 'columns' : 'single'}>
            {(page === 0 || page === 2) && (
              <InboxPanel t={t} open={open} full={page === 2} more={() => go(2)} />
            )}
            {(page === 0 || page === 1) && (
              <Campaigns t={t} open={open} full={page === 1} more={() => go(1)} />
            )}
          </div>
          {(page === 0 || page === 3) && (
            <Ledger t={t} open={open} full={page === 3} more={() => go(3)} />
          )}
        </div>
      </main>
      {modal && (
        <Dialog
          key={modal.kind}
          modal={modal}
          t={t}
          demo={session.demo}
          mutate={mutate}
          close={(msg) => {
            open(undefined)
            if (msg) notify(msg)
          }}
        />
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Room />)
