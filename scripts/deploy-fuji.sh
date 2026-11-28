#!/usr/bin/env bash
# Deploy NixCredo, then write shared/config.json and shared/abi/NixCredo.json (interface §6).
#
#   scripts/deploy-fuji.sh                 # Fuji, deployer from the Foundry keystore "nixcredo-deployer"
#   VERIFY=1 scripts/deploy-fuji.sh        # also verify on Routescan (not scored; may need a retry)
#
# Needs in backend/.env: GATEWAY_ADDRESS and RELAYER_ADDRESS (addresses only are read here).
# Overrides for a local test chain: RPC_URL, DEPLOY_SIGNER (forge signer flags), SHARED_DIR.
# The deployer becomes the contract owner (the only account that may call setGateway).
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
: "${GATEWAY_ADDRESS:?set GATEWAY_ADDRESS in backend/.env}"
: "${RELAYER_ADDRESS:?set RELAYER_ADDRESS in backend/.env}"

rpc="${RPC_URL:-https://api.avax-test.network/ext/bc/C/rpc}"
signer="${DEPLOY_SIGNER:---account nixcredo-deployer}"
shared="${SHARED_DIR:-$root/shared}"
chain_id="$(cast chain-id --rpc-url "$rpc")"

verify_args=()
if [ "${VERIFY:-0}" = "1" ]; then
  verify_args=(--verify --verifier etherscan
    --verifier-url "https://api.routescan.io/v2/network/testnet/evm/43113/etherscan"
    --etherscan-api-key verifyContract)
fi

cd "$root/contracts"
# shellcheck disable=SC2086 # $signer is a list of forge flags
GATEWAY_ADDRESS="$GATEWAY_ADDRESS" forge script script/Deploy.s.sol:Deploy \
  --rpc-url "$rpc" $signer --broadcast "${verify_args[@]}"

run="$root/contracts/broadcast/Deploy.s.sol/$chain_id/run-latest.json"
mkdir -p "$shared/abi"
python3 - "$run" "$root/contracts/out/NixCredo.sol/NixCredo.json" "$shared" "$chain_id" "$rpc" \
  "$GATEWAY_ADDRESS" "$RELAYER_ADDRESS" <<'EOF'
import json, sys
run, artifact, shared, chain_id, rpc, gateway, relayer = sys.argv[1:]
r = json.load(open(run))
tx = next(t for t in r["transactions"] if t["transactionType"] == "CREATE" and t["contractName"] == "NixCredo")
receipt = next(x for x in r["receipts"] if x["transactionHash"] == tx["hash"])
config = {
    "chainId": int(chain_id),
    "chainName": "Avalanche Fuji" if chain_id == "43113" else f"local chain {chain_id}",
    "rpcUrl": rpc,
    "explorerTxUrl": "https://testnet.snowtrace.io/tx/",
    "contractAddress": tx["contractAddress"],
    "gatewayAddress": gateway,
    "relayerAddress": relayer,
    "deployBlock": int(receipt["blockNumber"], 16),
    "backendUrl": "http://localhost:8787",
    "eip712": {"name": "NixCredo", "version": "1"},
    "maxClockSkewSeconds": 900,
}
json.dump(config, open(f"{shared}/config.json", "w"), indent=2); open(f"{shared}/config.json", "a").write("\n")
json.dump(json.load(open(artifact))["abi"], open(f"{shared}/abi/NixCredo.json", "w"), indent=2)
print(f"contract  {config['contractAddress']}  (block {config['deployBlock']})")
print(f"deploy tx {tx['hash']}")
print(f"wrote     {shared}/config.json and {shared}/abi/NixCredo.json")
EOF
