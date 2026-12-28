import { IncomingMessage, ServerResponse } from 'node:http'
import { Duplex } from 'node:stream'
import type { Socket } from 'node:net'
import type { Express } from 'express'

// Run the Express stack, including its body parser, without binding a TCP port.
export function transport(app: Express): typeof fetch {
  return async (url, init = {}) =>
    new Promise<Response>((resolve, reject) => {
      const chunks: Buffer[] = []
      const socket = new Duplex({
        read() {},
        write(data, _, done) {
          chunks.push(Buffer.from(data))
          done()
        },
      }) as Socket
      const req = new IncomingMessage(socket)
      req.method = init.method || 'GET'
      req.url = new URL(String(url), 'http://localhost').pathname
      req.httpVersion = '1.0'
      req.httpVersionMajor = 1
      req.httpVersionMinor = 0
      req.headers = Object.fromEntries(new Headers(init.headers))
      const body = String(init.body || '')
      req.headers['content-length'] = String(Buffer.byteLength(body))
      const res = new ServerResponse(req)
      res.assignSocket(socket)
      res.on('error', reject)
      res.on('finish', () => {
        const raw = Buffer.concat(chunks)
        const bytes = raw.subarray(raw.indexOf('\r\n\r\n') + 4)
        resolve(
          new Response(bytes.length ? bytes : null, {
            status: res.statusCode,
            headers: res.getHeaders() as Record<string, string>,
          }),
        )
        socket.destroy()
      })
      req.push(Buffer.from(body))
      req.complete = true
      req.push(null)
      app(req, res)
    })
}
