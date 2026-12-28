import type { Job } from '../../shared/model.ts'
import type { Rail } from '../../shared/money.ts'

export type Outcome = { receipt: string; txHash: string } | { externalRef: string }
export type Pay = (j: Job) => Promise<Outcome>
export interface Adapter {
  fulfill: Pay
}
export class UsdcStellarAdapter implements Adapter {
  fulfill: Pay
  constructor(pay: Pay) {
    this.fulfill = pay
  }
}
export class RegionalOfframpAdapter implements Adapter {
  async fulfill(j: Job) {
    return { externalRef: 'offramp-stub-' + j.tenant + '-' + j.event.approvalId }
  }
}
export class VoucherAdapter implements Adapter {
  async fulfill(j: Job) {
    return { externalRef: 'voucher-stub-' + j.tenant + '-' + j.event.approvalId }
  }
}
export function adapters(pay: Pay): Record<Rail, Adapter> {
  return {
    stellar: new UsdcStellarAdapter(pay),
    offramp: new RegionalOfframpAdapter(),
    voucher: new VoucherAdapter(),
  }
}
