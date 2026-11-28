# Backend

Relayer and SMS-simulator gateway. Node and TypeScript with viem.
Owner: Katlego (contracts and backend lane). Contract between parts: [`../shared/interface.md`](../shared/interface.md) §4 (relay) and §5 (gateway).

## Run

Needs Node 24.

1. `npm install` (in `backend/`).
2. Create `backend/.env` (never committed):

   ```
   RELAYER_PRIVATE_KEY=0x…   # pays the Fuji test fees; fund it from the Fuji faucet
   GATEWAY_PRIVATE_KEY=0x…   # signs customer acknowledgements; must be the contract's gateway()
   ```

   The two keys must be different; the backend refuses to start otherwise, or when either is missing.
3. `shared/config.json` must exist with a non-zero `contractAddress` (the deploy script writes it; shape in interface §6).
   `CONFIG_PATH` points at another file. The ABI is read from `shared/abi/NixCredo.json`, or `ABI_PATH`, and falls back
   to the forge build output `contracts/out/NixCredo.sol/NixCredo.json`.
4. `npm run dev` (watch) or `npm start`. Listens on port 8787; `PORT` overrides.

Gateway state is saved to `backend/data/gateway.json` and every signed message to `backend/data/attestations.jsonl`
(`DATA_DIR` overrides the folder). Both are ignored by git.

## Limits

The simulator's phones are open to anyone using the demo, so the PIN checks (3 wrong PINs per record, 6 per customer) show the intended rules, not real phone security.

## Test

```
~/.foundry/bin/forge build --root contracts   # from the repo root: the tests deploy from this artifact
npm test                                      # vitest: starts anvil, deploys NixCredo, drives the backend over HTTP
npm run typecheck
```

The tests use anvil's default accounts (deployer, relayer) and fresh keys for the gateway and the merchant. Set
`ANVIL_BIN` if anvil is not in `~/.foundry/bin` or on `PATH`. From the repo root, keep the output with
`scripts/log-run.sh backend-test -- npm --prefix backend test`.
