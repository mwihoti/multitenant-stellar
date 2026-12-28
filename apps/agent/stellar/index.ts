import type { Config } from '../../api/config.ts'
import { execute, verifyOffer, type Protocol } from '../payment.ts'
import { network } from '../../../shared/money.ts'

// Optional dependency tree. A failed import prevents testnet startup.
const load = (name: string) => import(name)
export async function stellarProtocol(config: Config): Promise<Protocol> {
  const [
    { paymentMiddlewareFromConfig },
    { HTTPFacilitatorClient },
    { ExactStellarScheme: Server },
    { x402Client },
    { x402HTTPClient },
    { ExactStellarScheme: Client },
    { createEd25519Signer, getNetworkPassphrase },
    { Transaction, TransactionBuilder },
  ] = await Promise.all(
    [
      '@x402/express',
      '@x402/core/server',
      '@x402/stellar/exact/server',
      '@x402/core/client',
      '@x402/fetch',
      '@x402/stellar/exact/client',
      '@x402/stellar',
      '@stellar/stellar-sdk',
    ].map(load),
  )
  const exports = [
    paymentMiddlewareFromConfig,
    HTTPFacilitatorClient,
    Server,
    x402Client,
    x402HTTPClient,
    Client,
    createEd25519Signer,
    getNetworkPassphrase,
    Transaction,
    TransactionBuilder,
  ]
  if (exports.some((value) => typeof value !== 'function')) {
    throw Error('Incompatible Stellar or x402 package versions')
  }
  const facilitator = new HTTPFacilitatorClient({ url: 'https://www.x402.org/facilitator' })
  return {
    gate: (j) =>
      paymentMiddlewareFromConfig(
        {
          ['POST ' + execute]: {
            accepts: {
              scheme: 'exact',
              network,
              price: '$' + j.proof.amountUsdc,
              payTo: j.proof.recipient,
            },
          },
        },
        facilitator,
        [{ network, server: new Server() }],
      ),
    async sign(j, challenge) {
      const signer = createEd25519Signer(config[j.tenant].secret, network)
      const client = new x402Client().register(
        network,
        new Client(signer, { url: 'https://soroban-testnet.stellar.org' }),
      )
      const http = new x402HTTPClient(client)
      const required = http.getPaymentRequiredResponse((name: string) =>
        challenge.headers.get(name),
      )
      verifyOffer(j, required)
      const payload = await client.createPaymentPayload(required)
      // Stellar quickstart, SDK v17. Limit the base fee for the sponsored facilitator.
      const networkPassphrase = getNetworkPassphrase(network)
      const tx = new Transaction(payload.payload.transaction, networkPassphrase)
      const envelope = tx.toEnvelope()
      if (envelope.type !== 'envelopeTypeTx') throw Error('Unexpected envelope')
      const ext = envelope.value.tx.ext
      if (ext.type !== 'sorobanData') throw Error('Missing Soroban data')
      const transaction = TransactionBuilder.cloneFrom(tx, {
        networkPassphrase,
        fee: '1',
        sorobanData: ext.value,
      })
        .build()
        .toXDR()
      return http.encodePaymentSignatureHeader({
        ...payload,
        payload: { ...payload.payload, transaction },
      })
    },
  }
}
