import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { day, rail, units, usdc } from '../../shared/money.ts'
import { wallet, type Job } from '../../shared/model.ts'
import type { Settings } from '../api/config.ts'

const integer = z
  .union([z.string().regex(/^\d+$/), z.number()])
  .transform(Number)
  .pipe(z.number().int().nonnegative())
const snapshot = z.object({
  total_budget: integer,
  spent_total: integer,
  per_tx_cap: integer,
  daily_cap: integer,
  spent_today: integer,
  last_reset_day: integer,
  paused: z.boolean(),
  allowlist: z.array(z.tuple([wallet, rail])),
})

export class Stellar {
  settings: Settings
  contract: string
  constructor(settings: Settings, contract?: string) {
    if (!contract || !settings.contracts.includes(contract))
      throw Error('Contract outside workspace')
    this.settings = settings
    this.contract = contract
  }
  async invoke(method: string, args: string[] = [], role?: 'admin' | 'agent') {
    const { stdout } = await promisify(execFile)(
      'stellar',
      [
        'contract',
        'invoke',
        '--contract-id',
        this.contract,
        '--source',
        this.settings[role ?? 'agent'],
        '--network',
        'testnet',
        '--send',
        role ? 'yes' : 'no',
        '--',
        method,
        ...args,
      ],
      {
        timeout: 45000,
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
        },
      },
    )
    return JSON.parse(stdout)
  }
  async read() {
    const s = snapshot.parse(await this.invoke('read'))
    if (s.last_reset_day !== day()) throw Error('Unexpected ledger day')
    return {
      budget: usdc(s.total_budget),
      spent: usdc(s.spent_total),
      perTxCap: usdc(s.per_tx_cap),
      dailyCap: usdc(s.daily_cap),
      today: usdc(s.spent_today),
      day: s.last_reset_day,
      paused: s.paused,
      allowlist: s.allowlist,
    }
  }
  async admin(method: 'pause' | 'fund', value: string) {
    const args =
      method === 'fund'
        ? ['--amount', String(units(value))]
        : ['--value', value === 'true' ? '1' : '0']
    return z.literal(true).parse(await this.invoke(method, args, 'admin'))
  }
  async evaluate(j: Job, commit: boolean) {
    const args = [
      '--recipient',
      j.proof.recipient,
      '--rail',
      j.proof.rail,
      '--amount',
      String(units(j.proof.amountUsdc)),
    ]
    if (!commit)
      return z
        .number()
        .int()
        .min(0)
        .max(5)
        .parse(await this.invoke('policy', args))
    const key = createHash('sha256')
      .update(JSON.stringify([j.tenant, j.event.approvalId]))
      .digest('hex')
    z.literal(true).parse(await this.invoke('settle_reward', [...args, '--approval', key], 'agent'))
    return 0
  }
}
