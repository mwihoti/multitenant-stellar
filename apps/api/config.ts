import { z } from 'zod'
import { id, name } from '../../shared/model.ts'

const identity = z.string().regex(/^[a-zA-Z][\w-]{0,60}$/)
const settings = z.object({
  name: name.optional(),
  sector: name.optional(),
  token: z.string().min(32),
  admin: identity,
  agent: identity,
  secret: z.string().regex(/^S[A-Z2-7]{55}$/),
  contracts: z.array(z.string().regex(/^C[A-Z2-7]{55}$/)).min(1),
})
export type Settings = z.infer<typeof settings>
export type Config = Record<string, Settings>
export function config() {
  const mode = z.enum(['demo', 'testnet']).parse(process.env.MODE ?? 'demo')
  const demo = mode === 'demo'
  const tenants: Config = demo
    ? {}
    : z.record(id, settings).parse(JSON.parse(process.env.TENANTS_JSON || '{}'))
  const rows = Object.entries(tenants)
  if (!demo && !rows.length) throw Error('Configure at least one testnet workspace')
  for (const values of [
    rows.map(([, s]) => s.token),
    rows.flatMap(([, s]) => s.contracts),
    rows.map(([, s]) => s.secret),
  ])
    if (new Set(values).size !== values.length)
      throw Error('Separate tenant credentials, wallets and contracts required')
  return { demo, tenants, path: mode + '.sqlite' }
}
