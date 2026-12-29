# Relay

Relay is an approval-to-settlement control room for independent merchants and communities. An operator reviews evidence, then an agent checks a campaign's policy and pays an approved reward. The default mode is a local simulation. Only testnet mode loads Stellar dependencies or uses signing credentials.

## Run the local demo

Use Node 24.12+ with native TypeScript stripping and SQLite, or Node 26. Run from the repository root.

```sh
npm ci
npm run dev
```

Open [Relay on port 4120](http://127.0.0.1:4120). The server listens on loopback. In a sandbox that blocks listening sockets use the in-process tests below. The API hosts the React build, the worker and the local MCP server in one process. Use one API instance per database.

1. Select Juniper Goods, Orbit Studio or Lantern Sessions from the sidebar. These represent a retail shop, SaaS creator program and event series.
2. Review Amina's proof in Juniper Goods. Approve it and open the newest ledger row to see the simulated receipt, transaction reference and processing time. Reject another proof to see the difference.
3. Open a campaign to pause or resume it, inspect its approved wallets or increase its spending limit. The daily counter resets at midnight UTC.
4. Create a campaign with a daily limit of 10 USDC and a per-reward limit of 10. Submit and approve two 6 USDC proofs with the same approved sample address. The second approval is blocked. Change the last letter of the sample address to another valid base32 letter for an unapproved recipient test.
5. Select the regional or voucher rail when creating a demo campaign to try a stub. Both reserve budget and return an external reference. They issue no real credit.

Demo wallets are synthetic, historical balances are opening fixtures, and simulated 402 signatures are local only. Demo uses an unrestricted workspace selector and must remain private. Its data is in `demo.sqlite`. Testnet uses `testnet.sqlite`. Seeds run only for missing tenants.

## Verify

```sh
npm run build
npm test
npm run test:ui
rustc --test contracts/campaign-guardrail/src/limits.rs -o /tmp/relay-limits
/tmp/relay-limits
cargo test --manifest-path contracts/campaign-guardrail/Cargo.toml
```

| Check | Evidence |
| --- | --- |
| Happy path | The test observes MCP policy, reservation, HTTP 402, a final MCP read, one simulated signature, HTTP 200 and the persisted PAYMENT-RESPONSE with txHash and latencyMs. |
| Fail closed | Daily and lifetime exhaustion, per-transfer limits, unapproved wallet, pause, MCP outage, late pause and altered payment terms never reach the payment signer. |
| Replay | Sequential retries and eight concurrent submissions produce one payment. A reused ID with a changed decision or proof is rejected. A second approval ID on an already reviewed proof is rejected. |
| Adapters and storage | Tests cover UTC rollover, tenant boundaries, archive rules, funding precision, both stub references and worker credentials. |
| UI | The compiled React application runs in jsdom with Express, MCP, SQLite and a simulated SSE stream. It exercises approval, receipt, rejection, pause, campaign creation and switching tenants. |
| Rust | Standalone boundary checks run without external crates. Full contract tests use the Soroban test environment for authorization, replay, limits, pause and UTC rollover. |

The local tests use Node HTTP request and response objects, an in-memory SQLite database, the MCP SDK and a simulated facilitator. They do not establish testnet compatibility. The testnet dependency tree, Wasm build, deployment, networked browser flow and live settlement require separate verification.

## Stellar testnet setup

1. This repository registers `stellar-raven` in `.codex/config.toml`. From a trusted checkout, complete OAuth with `codex mcp login stellar-raven`. If the client requires a global entry, first run `codex mcp add stellar-raven --url https://raven.stellar.org/mcp`. Check `codex mcp list` and use Raven search to check the x402 quickstart, Soroban authorization and testnet USDC before deployment. See [Stellar's Raven setup](https://developers.stellar.org/docs/build/building-with-ai).
2. Install Rust, the wasm32v1-none target, and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli/stellar-cli). Run `npm run install:testnet` for the isolated packages under `apps/agent/stellar`. Testnet startup fails if these modules are missing. There is no automatic simulation fallback.
3. Use dedicated testnet identities for the administrator and the guardrail agent. Use a separate payer keypair per tenant. Fund accounts with test XLM, add USDC trustlines to payer and recipient and fund the payer using [Stellar Lab](https://lab.stellar.org/) and the [Circle faucet](https://faucet.circle.com/). Never use production secrets.
4. Deploy a separate guardrail for every campaign. The helper runs the full Rust tests first. Supply existing funded CLI identity names and a real recipient address.

```sh
ADMIN=shop-admin AGENT=shop-agent RECIPIENT=G_REPLACE_ME \
  bash contracts/campaign-guardrail/deploy-testnet.sh
```

The helper defaults to a 10 USDC budget, 2 USDC daily cap and 1 USDC per transaction. Override BUDGET_UNITS, DAILY_UNITS and SINGLE_UNITS in integer units of 0.0000001 USDC. Edit the constructor allowlist for additional recipient and rail pairs. The contract uses the ledger timestamp and requires administrator authorization for pause and budget changes, and agent authorization for settlement. See [Soroban authorization](https://developers.stellar.org/docs/learn/fundamentals/contract-development/authorization).

5. Copy `.env.example` to `.env`, set MODE=testnet and configure TENANTS_JSON. Each unique workspace ID maps to an optional name and sector, a random bearer token of at least 32 characters, admin and agent CLI identities, the paying account's testnet secret and a list of trusted deployed contract IDs. Keep the file private. Use different tokens, wallets and contracts per tenant. Workspace IDs and display names are stored when first provisioned.
6. Start the app, sign in with the operator token, choose **New campaign** and enter a name and authorized contract ID. Relay imports the on-chain limits. Submit a small proof to the approved address and approve it. Compare the receipt hash and balance changes with the testnet ledger, then retry the same approval ID and verify there is only one transfer.

The integration follows [Stellar's x402 quickstart](https://developers.stellar.org/docs/build/agentic-payments/x402/quickstart-guide) and [asset reference](https://developers.stellar.org/docs/build/agentic-payments/x402). It uses stellar:testnet, RPC https://soroban-testnet.stellar.org, facilitator https://www.x402.org/facilitator and USDC contract `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`. Verify facilitator support and fee policy before relying on it.

## HTTP and MCP

In demo mode send `X-Workspace: retail`, `creator` or `events`. Testnet uses `Authorization: Bearer <operator-token>` and ignores workspace headers. JSON monetary fields are positive decimal strings with at most seven fractional digits. All budget calculations use integer units. Approval IDs are unique within a tenant.

| Method and path | Purpose |
| --- | --- |
| GET /api/session | Mode and demo workspace choices |
| GET /api/state, GET /api/events | Workspace snapshot and live SSE updates, including block reasons and receipts |
| GET, POST /api/campaigns | List or create a campaign. Demo expects name, budget, dailyCap, perTxCap and allowlist pairs. Testnet expects name and contractId. |
| GET, PATCH, DELETE /api/campaigns/:id | Read via MCP, rename or toggle paused, archive a paused campaign after outstanding reviews are resolved |
| POST /api/campaigns/:id/fund | Add amountUsdc to the spending limit |
| POST /api/proofs | Submit campaignId, name, evidence, recipient, amountUsdc and optional rail (stellar, offramp or voucher) |
| POST /api/approvals | Store approvalId, proofId and decision (approve or reject). The persisted ApprovalEvent is the queue item. |
| POST /api/settlements/execute | Worker-only, requires a private process token and a reserved approval. The server derives the terms from storage. An unsigned request receives 402, a signed retry can claim the job once. |

Example with the initial demo seed, using a fresh proof if the first one has already been reviewed.

```sh
curl -N -H 'X-Workspace: retail' http://127.0.0.1:4120/api/events
# In a second terminal
curl -H 'X-Workspace: retail' -H 'Content-Type: application/json' \
  -d '{"approvalId":"first-review","proofId":"proof-0","decision":"approve"}' \
  http://127.0.0.1:4120/api/approvals
```

The agent uses the MCP SDK's linked transport. For a trusted standalone stdio client, run `node --env-file-if-exists=.env apps/mcp-guardrail/main.ts` from the root. The **read**, **pause** and **fund** tools use tenant and campaignId. The **policy** and **settle_reward** tools take tenant and approvalId and load the exact pending job from SQLite. The CLI simulates read-only calls with --send no and submits authorized mutations with --send yes. Only give stdio access to trusted operators with authority over all configured campaigns.

## Operational limits

- Funding changes an authorization ceiling. Actual USDC must be deposited separately into the tenant's paying wallet. The policy contract does not custody tokens. The classic Stellar key signs the x402 transfer and can spend outside this application if compromised.
- The policy transaction reserves spend before the independent x402 payment. These two transactions are not atomic. A failed or interrupted payment can leave budget reserved. A late pause can also leave a reservation. Never clear it or retry a transfer without reconciling the contract and payer ledger. Ambiguous outcomes enter REVIEW. The worker does not automatically retry them.
- The database is a single-process MVP. Back it up along with contract IDs. The UI shows the latest stored snapshot, updated through the app and at policy checks. Direct external changes can take time to appear. Read the campaign through MCP for current policy. Monitor Soroban storage expiry and maintain contract and replay records.
- Use only testnet credentials. Before any production rollout, independently review the contract, signer isolation, key management, reconciliation, tenant permissions, facilitator and deployment configuration.
# multitenant-stellar
