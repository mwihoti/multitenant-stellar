import { JSDOM } from 'jsdom'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import { seed } from '../apps/api/seed.ts'
import { Store } from '../apps/api/store.ts'
import { api } from '../apps/api/app.ts'
import { simulation } from '../apps/api/demo.ts'
import { transport } from './http.ts'
import { connect } from '../apps/agent/mcp.ts'
import { guardrail } from '../apps/mcp-guardrail/server.ts'
import { worker } from '../apps/agent/worker.ts'
import { payer } from '../apps/agent/payment.ts'

const store = new Store(':memory:', seed(true))
const mcp = await connect(guardrail(store))
const protocol = simulation()
const app = api(store, mcp.call, protocol, 'ui-test', () => drain())
const send = transport(app)
const drain = worker(
  store,
  mcp.call,
  payer('http://localhost', 'ui-test', protocol, mcp.call, send),
)
const { window } = new JSDOM(readFileSync('dist/index.html', 'utf8'), {
  runScripts: 'outside-only',
  url: 'http://localhost',
})
const { document } = window
window.HTMLDialogElement.prototype.showModal = function () {
  this.open = true
}
window.TextDecoderStream = TextDecoderStream
// Mirror the SSE snapshot transport into a readable stream without opening a port.
window.fetch = async (url, init) => {
  if (url !== '/api/events') return send(url, init)
  const id = init.headers['X-Workspace']
  return new Response(
    new ReadableStream({
      start(controller) {
        const emit = () =>
          controller.enqueue(
            new TextEncoder().encode('data: ' + JSON.stringify(store.read(id)) + '\n\n'),
          )
        store.updates.on('workspace-' + id, emit)
        init.signal.addEventListener('abort', () => {
          store.updates.off('workspace-' + id, emit)
          controller.close()
        })
        emit()
      },
    }),
  )
}
async function until(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return
    await wait(20)
  }
  throw Error('Missing expected UI state · ' + document.body.textContent.slice(-600))
}
async function click(label) {
  const button = () =>
    Array.from(document.querySelectorAll('button')).find((b) => b.textContent.trim() === label)
  await until(button)
  button().click()
  await wait(20)
}
try {
  window.eval(readFileSync('dist/index.js', 'utf8'))
  await until(() => document.querySelectorAll('.proof').length === 3)
  await click('Review')
  assert.match(document.querySelector('dialog').textContent, /JG-2048/)
  await click('Approve')
  await until(
    () =>
      document.querySelectorAll('.proof').length === 2 &&
      store.read('retail').events[0].status === 'SETTLED',
  )
  document.querySelector('button.entry').click()
  await until(() => document.querySelector('dialog')?.textContent.includes('simulated-'))
  document.querySelector('dialog button').click()
  await click('Review')
  await click('Reject')
  await until(() => document.querySelectorAll('.proof').length === 1)
  document.querySelector('.campaign').click()
  await click('Pause campaign')
  await until(() => !document.querySelector('dialog'))
  await until(() => document.querySelector('.campaign').textContent.includes('Paused'))
  await click('New campaign')
  const input = document.querySelector('input[name=name]')
  input.value = 'Local partners'
  input.form.requestSubmit()
  await until(() => document.body.textContent.includes('Local partners'))
  const picker = document.querySelector('.workspace select')
  picker.value = 'events'
  picker.dispatchEvent(new window.Event('change', { bubbles: true }))
  await until(() => document.querySelector('header')?.textContent.includes('Lantern Sessions'))
  assert.equal(document.querySelectorAll('.proof').length, 3)
  console.log('UI passed · approve, receipt, reject, pause, create and switch workspace')
} finally {
  window.close()
  await mcp.close()
  store.db.close()
}
