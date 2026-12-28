import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { config } from './config.ts'
import { api } from './app.ts'
import { Store } from './store.ts'
import { initialTenants } from './seed.ts'
import { simulation } from './demo.ts'
import { connect } from '../agent/mcp.ts'
import { guardrail } from '../mcp-guardrail/server.ts'
import { recover, worker } from '../agent/worker.ts'
import { payer } from '../agent/payment.ts'
import { stellarProtocol } from '../agent/stellar/index.ts'

const { demo, path, tenants } = config()
const live = demo ? undefined : tenants
const port = Number(process.env.PORT || 4120)
const origin = 'http://127.0.0.1:' + port
const store = new Store(path, initialTenants(demo, tenants))
const token = randomBytes(32).toString('hex')
const protocol = live ? await stellarProtocol(live) : simulation()
const mcp = await connect(guardrail(store, live))
const drain = worker(store, mcp.call, payer(origin, token, protocol, mcp.call))
const app = api(store, mcp.call, protocol, token, drain, live)
createServer(app).listen(port, '127.0.0.1', () => {
  recover(store)
  console.log('Relay · ' + (demo ? 'Local simulation' : 'Stellar testnet') + ' · ' + origin)
  void drain()
})
