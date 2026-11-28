#!/usr/bin/env bash
# Send the first two transactions to the deployed contract: a synthetic R500.00 IOU (createIOU) and
# the gateway's acknowledgement (acknowledgeIOU), paid by the relayer. Prints both hashes with
# explorer links, for the README and the submission form.
#
#   scripts/first-records.sh
#
# Needs: shared/config.json (written by scripts/deploy-fuji.sh), and RELAYER_PRIVATE_KEY and
# GATEWAY_PRIVATE_KEY in backend/.env. Keys reach forge through the environment only.
# Overrides for a local test chain: RPC_URL, SHARED_DIR, ENV_FILE.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$HOME/.foundry/bin:$PATH"

env_file="${ENV_FILE:-$root/backend/.env}"
[ -f "$env_file" ] || { echo "missing $env_file (see docs/setup.md §2)" >&2; exit 1; }
# backend/.env is local and never committed, so shellcheck cannot follow it.
set -a
# shellcheck source=/dev/null
. "$env_file"
set +a
: "${RELAYER_PRIVATE_KEY:?set RELAYER_PRIVATE_KEY in backend/.env}"
: "${GATEWAY_PRIVATE_KEY:?set GATEWAY_PRIVATE_KEY in backend/.env}"

shared="${SHARED_DIR:-$root/shared}"
config="$shared/config.json"
[ -f "$config" ] || { echo "missing $config: run scripts/deploy-fuji.sh first" >&2; exit 1; }
read -r address explorer cfg_rpc < <(python3 -c 'import json,sys;c=json.load(open(sys.argv[1]));print(c["contractAddress"],c["explorerTxUrl"],c["rpcUrl"])' "$config")
rpc="${RPC_URL:-$cfg_rpc}"
chain_id="$(cast chain-id --rpc-url "$rpc")"

cd "$root/contracts"
NIXCREDO_ADDRESS="$address" forge script script/FirstRecords.s.sol:FirstRecords --rpc-url "$rpc" --broadcast

python3 - "$root/contracts/broadcast/FirstRecords.s.sol/$chain_id/run-latest.json" "$explorer" <<'EOF'
import json, sys
r = json.load(open(sys.argv[1]))
ok = {x["transactionHash"] for x in r["receipts"] if int(x["status"], 16) == 1}
for t in r["transactions"]:
    state = "ok" if t["hash"] in ok else "FAILED"
    print(f"{t['function'].split('(')[0]:<16} {state:<6} {t['hash']}  {sys.argv[2]}{t['hash']}")
EOF
