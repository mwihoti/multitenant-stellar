import express, { type ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import { Store, Problem } from './store.ts'
import { settlements } from './settlements.ts'
import { approve } from './approvals.ts'
import { campaigns } from './campaigns.ts'
import type { Config } from './config.ts'
import type { Call } from '../agent/mcp.ts'
import type { Protocol } from '../agent/payment.ts'

export function api(
  store: Store,
  call: Call,
  protocol: Protocol,
  token: string,
  drain: () => Promise<void>,
  live?: Config,
) {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '32kb' }))
  app.use(express.static('dist'))
  settlements(app, store, protocol, token)
  app.get('/api/session', (_, res) => {
    res.json({
      demo: !live,
      workspaces: live
        ? []
        : store.ids().map((id) => {
            const { name, sector } = store.read(id)
            return { id, name, sector }
          }),
    })
  })
  app.use('/api', (req, res, next) => {
    const tenant = live
      ? Object.keys(live).find((k) => req.get('Authorization') === 'Bearer ' + live[k].token)
      : req.get('X-Workspace')
    if (!tenant || !store.ids().includes(tenant))
      throw new Problem('Workspace access required', 401)
    res.locals.tenant = tenant
    res.set('Cache-Control', 'no-store')
    next()
  })
  campaigns(app, store, call, live)
  app.post('/api/approvals', (req, res) => {
    const event = store.change(res.locals.tenant, (t) => approve(t, req.body))
    res.json(event)
    if (event.status === 'QUEUED') void drain().catch(() => console.error('Worker stopped'))
  })
  app.get('/api/state', (_, res) => {
    res.json(store.read(res.locals.tenant))
  })
  app.get('/api/events', (req, res) => {
    const key = res.locals.tenant
    res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no' })
    const write = () => res.write('data: ' + JSON.stringify(store.read(key)) + '\n\n')
    write()
    store.updates.on('workspace-' + key, write)
    const heartbeat = setInterval(() => res.write(': connected\n\n'), 15000)
    req.on('close', () => {
      clearInterval(heartbeat)
      store.updates.off('workspace-' + key, write)
    })
  })
  const errors: ErrorRequestHandler = (e, req, res, next) => {
    if (res.headersSent) return next(e)
    if (e instanceof ZodError) return res.status(400).json({ error: e.issues[0].message })
    if (e instanceof Problem) return res.status(e.status).json({ error: e.message })
    if (e.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON' })
    res.status(503).json({ error: 'Operation unavailable. Check the guardrail and try again.' })
  }
  app.use(errors)
  return app
}
