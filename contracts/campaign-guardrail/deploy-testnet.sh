#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ADMIN:?Supply a Stellar CLI admin identity name}"
: "${AGENT:?Supply a Stellar CLI agent identity name}"
: "${RECIPIENT:?Supply an approved G address}"
[[ "$RECIPIENT" =~ ^G[A-Z2-7]{55}$ ]] || { echo 'Invalid recipient format' >&2; exit 1; }
admin_address=$(stellar keys address "$ADMIN")
agent_address=$(stellar keys address "$AGENT")
cargo test
stellar contract build
stellar contract deploy --network testnet --source "$ADMIN" \
  --wasm target/wasm32v1-none/release/campaign_guardrail.wasm -- \
  --admin "$admin_address" --agent "$agent_address" \
  --budget "${BUDGET_UNITS:-100000000}" --daily "${DAILY_UNITS:-20000000}" \
  --single "${SINGLE_UNITS:-10000000}" --allowlist "[[\"$RECIPIENT\",\"stellar\"]]"
