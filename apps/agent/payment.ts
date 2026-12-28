import { z } from 'zod'
import type { RequestHandler } from 'express'
import type { Job } from '../../shared/model.ts'
import { network, asset, units } from '../../shared/money.ts'
import { beforeSignature } from './worker.ts'
import type { Call } from './mcp.ts'
import type { Pay } from './adapters.ts'

export const execute = '/api/settlements/execute'
export type Protocol = {
  gate: (j: Job) => RequestHandler
  sign: (j: Job, res: Response) => Promise<Record<string, string>>
}
export function terms(j: Job) {
  return {
    network,
    asset,
    scheme: 'exact',
    payTo: j.proof.recipient,
    amount: String(units(j.proof.amountUsdc)),
  }
}
export function verifyOffer(j: Job, r: unknown) {
  z.object({
    x402Version: z.literal(2),
    accepts: z.tuple([
      z.object({
        scheme: z.literal('exact'),
        network: z.literal(network),
        asset: z.literal(asset),
        amount: z.literal(terms(j).amount),
        payTo: z.literal(j.proof.recipient),
      }),
    ]),
  }).parse(r)
}
export const encode = (data: unknown) => Buffer.from(JSON.stringify(data)).toString('base64')
export const decode = (s: string) => JSON.parse(Buffer.from(s, 'base64').toString())
export function payer(
  origin: string,
  token: string,
  protocol: Protocol,
  call: Call,
  send = fetch,
): Pay {
  return async (j) => {
    const post = (headers: Record<string, string> = {}) =>
      send(origin + execute, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(90000),
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({ tenant: j.tenant, approvalId: j.event.approvalId }),
      })
    const challenge = await post()
    if (challenge.status !== 402) throw Error('Expected a payment challenge')
    verifyOffer(j, decode(challenge.headers.get('PAYMENT-REQUIRED') || ''))
    await beforeSignature(call, j)
    const signed = await protocol.sign(j, challenge)
    const response = await post(signed)
    const receipt = response.headers.get('PAYMENT-RESPONSE')
    if (!response.ok || !receipt) throw Error('Missing settlement confirmation')
    const result = z
      .object({
        success: z.literal(true),
        network: z.literal(network),
        transaction: z.string().min(1),
      })
      .parse(decode(receipt))
    return { receipt, txHash: result.transaction }
  }
}
