import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { config } from '../api/config.ts'
import { Store } from '../api/store.ts'
import { initialTenants } from '../api/seed.ts'
import { guardrail } from './server.ts'

const { demo, tenants, path } = config()
const store = new Store(path, initialTenants(demo, tenants))
await guardrail(store, demo ? undefined : tenants).connect(new StdioServerTransport())
