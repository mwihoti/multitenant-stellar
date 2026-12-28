import type { ApprovalEvent, Campaign, Proof } from '../../shared/model.ts'
export type Modal =
  | { kind: 'new' | 'submit' }
  | { kind: 'review'; proof: Proof }
  | { kind: 'receipt'; event: ApprovalEvent }
  | { kind: 'campaign'; campaign: Campaign }
export type Open = (modal: Modal) => void
export const money = (s: string | number) =>
  Number(s).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 7 })
export function ago(time: number) {
  const minutes = Math.floor((Date.now() - time) / 60000)
  return minutes < 1
    ? 'Just now'
    : minutes < 60
      ? minutes + 'm ago'
      : minutes < 1440
        ? Math.floor(minutes / 60) + 'h ago'
        : Math.floor(minutes / 1440) + 'd ago'
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className={'avatar tint' + (name.charCodeAt(0) % 5)}>
      {name
        .split(' ')
        .map((s) => s[0])
        .slice(0, 2)
        .join('')}
    </span>
  )
}
export const rails = {
  stellar: 'Stellar USDC',
  offramp: 'Regional · stub',
  voucher: 'Voucher · stub',
}
export const waiting = (proofs: Proof[], events: ApprovalEvent[]) =>
  proofs.filter((p) => !events.some((e) => e.proofId === p.id))
