import { useEffect, useState } from 'react'
import type { Tenant } from '../../shared/model.ts'

export type Session = { demo: boolean; workspaces: Pick<Tenant, 'id' | 'name' | 'sector'>[] }
export type Mutate = (path: string, body: unknown, method?: string) => Promise<void>
export function useWorkspace() {
  const [session, configure] = useState<Session>()
  const [key, select] = useState('')
  const [state, set] = useState<Tenant>()
  const [online, connect] = useState(false)
  const [error, report] = useState('')
  useEffect(() => {
    fetch('/api/session')
      .then((r) => r.json())
      .then((data: Session) => {
        configure(data)
        if (data.demo) select(data.workspaces.find((t) => t.id === 'retail')!.id)
      })
      .catch(() => report('Could not reach Relay. Reload to reconnect.'))
  }, [])
  const headers: Record<string, string> = session?.demo
    ? { 'X-Workspace': key }
    : { Authorization: 'Bearer ' + key }
  const mutate: Mutate = async (path, body, method = 'POST') => {
    const r = await fetch('/api/' + path, {
      method,
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!r.ok) throw Error((await r.json()).error)
  }
  useEffect(() => {
    set(undefined)
    connect(false)
    if (!key) return
    const controller = new AbortController()
    const signal = controller.signal
    async function listen() {
      while (!signal.aborted) {
        try {
          const res = await fetch('/api/events', { headers, signal })
          if (res.status === 401) {
            report('Check your workspace token.')
            select('')
            return
          }
          if (!res.ok || !res.body) throw Error()
          const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
          let buffer = ''
          while (!signal.aborted) {
            const { value, done } = await reader.read()
            if (done) break
            buffer += value
            const messages = buffer.split('\n\n')
            buffer = messages.pop()!
            for (const line of messages)
              if (line.startsWith('data: ') && !signal.aborted) {
                set(JSON.parse(line.slice(6)))
                connect(true)
              }
          }
        } catch {
          if (signal.aborted) return
        }
        connect(false)
        await new Promise((resolve) => setTimeout(resolve, 2000))
      }
    }
    void listen()
    return () => controller.abort()
  }, [key])
  return { session, key, select, state, online, error, report, mutate }
}
