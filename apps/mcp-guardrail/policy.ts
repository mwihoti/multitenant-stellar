import { day, units, usdc } from '../../shared/money.ts'
import type { Campaign, Proof } from '../../shared/model.ts'
export const reasons = [
  '',
  'Campaign paused',
  'Recipient and rail are not on the allowlist',
  'Reward exceeds the per-payment limit',
  'Daily cap exceeded',
  'Campaign budget exhausted',
]

export function check(c: Campaign, p: Proof) {
  if (c.paused || c.archived) return 1
  if (!c.allowlist.some(([address, rail]) => address === p.recipient && rail === p.rail)) return 2
  const amount = units(p.amountUsdc)
  if (amount <= 0 || amount > units(c.perTxCap)) return 3
  if (c.day !== day() || amount > units(c.dailyCap) - units(c.today)) return 4
  if (amount > units(c.budget) - units(c.spent)) return 5
  return 0
}
export function reserve(c: Campaign, p: Proof) {
  const code = check(c, p)
  if (code) throw Error(reasons[code])
  c.today = usdc(units(c.today) + units(p.amountUsdc))
  c.spent = usdc(units(c.spent) + units(p.amountUsdc))
}
