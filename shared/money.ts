import { z } from 'zod'

export const network = 'stellar:testnet'
export const asset = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'
export const rail = z.enum(['stellar', 'offramp', 'voucher'])
export type Rail = z.infer<typeof rail>
export const decimal = z.string().regex(/^(0|[1-9]\d{0,7})(\.\d{1,7})?$/, { abort: true })
export const positive = decimal.refine((v) => units(v) > 0, 'Enter a positive USDC amount')

export function units(value: string) {
  const [whole, fraction = ''] = decimal.parse(value).split('.')
  return Number(whole + fraction.padEnd(7, '0'))
}

export function usdc(n: number) {
  if (!Number.isSafeInteger(n) || n < 0) throw Error('Invalid amount')
  return decimal.parse(Math.floor(n / 1e7) + '.' + String(n % 1e7).padStart(7, '0'))
}

export const day = () => Math.floor(Date.now() / 86400000)
