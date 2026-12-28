import type { Config } from './config.ts'
import { day } from '../../shared/money.ts'
import type { Tenant, Proof } from '../../shared/model.ts'

const sample = (letter: string) => 'G' + letter.repeat(55)
export const workspaces = [
  ['retail', 'Juniper Goods', 'Retail shop', 'Friends of Juniper', 'Weekend pop-up'],
  ['creator', 'Orbit Studio', 'SaaS creator program', 'Creator partners', 'Product tutorials'],
  ['events', 'Lantern Sessions', 'Event series', 'Bring a friend', 'Community hosts'],
]
export function seed(demo: boolean): Tenant[] {
  return workspaces.map(([id, name, sector, primary, secondary], index) => {
    const t: Tenant = { id, name, sector, campaigns: [], proofs: [], events: [] }
    if (!demo) return t
    const now = Date.now()
    const names = [
      'Amina Kamau',
      'Noah Mwangi',
      'Zuri Ali',
      'Lena Okafor',
      'Sam Kimani',
      'Ivy Chen',
      'Eli Otieno',
      'Jo Rivera',
    ]
    const evidence = [
      [
        'Referred order #JG-2048 · first purchase',
        'In-store invite · receipt #JG-2046',
        'Referred order #JG-2041 · first purchase',
      ],
      [
        'Trial converted · account #OR-81',
        'Published a walkthrough · post #OR-34',
        'New team signup · account #OR-77',
      ],
      [
        'Guest check-in · ticket #LS-14',
        'Hosted a meetup · session #LS-45',
        'Guest check-in · ticket #LS-21',
      ],
    ][index]
    const recipients = names.map((_, i) => sample('ABCDEFGH'[i]))
    t.campaigns = [primary, secondary].map((name, i) => ({
      id: 'program-' + i,
      name,
      budget: i ? '500' : '2000',
      dailyCap: i ? '50' : '200',
      perTxCap: '25',
      paused: false,
      spent: i ? '62' : '375',
      today: i ? '12' : '25',
      day: day(),
      allowlist: recipients.filter((_, j) => j !== 5).map((address) => [address, 'stellar']),
    }))
    t.proofs = names.map((name, i): Proof => ({
      id: 'proof-' + i,
      name: names[(i + index * 2) % 8],
      campaignId: t.campaigns[i % 2].id,
      recipient: recipients[i],
      rail: 'stellar',
      evidence: evidence[i % 3],
      amountUsdc: ['15', '12', '10', '12', '15', '10', '10', '8'][i],
      created: now - [4, 12, 26, 36, 58, 75, 90, 1450][i] * 60000,
    }))
    t.events = t.proofs.slice(3).map((p, i) => ({
      approvalId: 'demo-' + i,
      proofId: p.id,
      decision: i === 4 ? 'reject' : 'approve',
      created: p.created + 60000,
      status: i === 4 ? 'REJECTED' : i === 2 ? 'POLICY_BLOCKED' : 'SETTLED',
      ...(i === 2
        ? { reason: 'Recipient and rail are not on the allowlist' }
        : i === 4
          ? {}
          : {
              txHash: 'simulated-' + id + '-' + i,
              receipt: 'Demo history',
              latencyMs: 430 + 113 * i,
            }),
    }))
    return t
  })
}

export function initialTenants(demo: boolean, tenants: Config): Tenant[] {
  if (demo) return seed(true)
  return Object.entries(tenants).map(([id, settings]) => ({
    id,
    name: settings.name ?? id,
    sector: settings.sector ?? 'Community',
    campaigns: [],
    proofs: [],
    events: [],
  }))
}
