import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js'
import {config} from '../api/config.ts'
import {Store} from '../api/store.ts'
import {seed} from '../api/seed.ts'
import {guardrail} from './server.ts'

const {demo,tenants,path}=config()
const store=new Store(path,seed(demo))
await guardrail(store,demo?undefined:tenants).connect(new StdioServerTransport())
