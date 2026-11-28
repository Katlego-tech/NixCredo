# Setup: the steps people do by hand

These are the steps Katlego and Kamo do themselves. Everything here uses the Avalanche Fuji test network. No real funds.

**Key rule:** make new keys for today. Never use a personal wallet, and never put a private key in the repository, a chat or a screenshot.

## 1. Both: wallet and test AVAX

1. Install a browser wallet. The Avalanche faucet works with the Core wallet (core.app). MetaMask is also accepted by the organisers.
2. Create a new wallet for today.
3. Switch the wallet to the Fuji test network. In Core, turn on testnet mode in the settings.
4. Sign in at <https://build.avax.network> and open the faucet: <https://build.avax.network/console/primary-network/faucet>.
5. Connect the wallet and request test AVAX on the C-Chain.
6. Check that it arrived: paste your address into <https://explorer-test.avax.network>.

If you add Fuji to MetaMask by hand, use these values:

| Field | Value |
|---|---|
| Network name | Avalanche Fuji C-Chain |
| RPC URL | `https://api.avax-test.network/ext/bc/C/rpc` |
| Chain ID | `43113` |
| Symbol | `AVAX` |
| Explorer | `https://explorer-test.avax.network` |

NixCredo's users never need a wallet. These wallets are only for getting test AVAX to the keys below.

## 2. Katlego: tools and keys

1. Put Foundry on the path:

   ```bash
   echo 'export PATH="$HOME/.foundry/bin:$PATH"' >> ~/.bashrc && source ~/.bashrc
   forge --version
   ```

2. Create three keys. Each command prints an address and a private key.

   ```bash
   cast wallet new    # deployer: deploys the contract
   cast wallet new    # relayer: pays the fees for users
   cast wallet new    # gateway: signs customer acknowledgements
   ```

3. Store the deployer key in Foundry's encrypted keystore:

   ```bash
   cast wallet import nixcredo-deployer --interactive
   ```

4. Copy `.env.example` to `backend/.env` and paste the relayer and gateway private keys and their addresses there. `backend/.env` is ignored by git. Check with `git status` that it does not appear.
5. Send test AVAX from your wallet to the **deployer** address and the **relayer** address. The gateway key needs none, because it only signs.
6. Check the balances:

   ```bash
   cast balance <address> --ether --rpc-url https://api.avax-test.network/ext/bc/C/rpc
   ```

7. Deploy and send the first two transactions (asks for the keystore password):

   ```bash
   scripts/log-run.sh deploy -- scripts/deploy-fuji.sh          # writes shared/config.json and shared/abi/NixCredo.json
   scripts/log-run.sh first-records -- scripts/first-records.sh # createIOU + acknowledgeIOU; prints both hashes
   ```

   Put the contract address and both hashes in the README status table (task K6), and commit
   `shared/config.json`, `shared/abi/` and `contracts/broadcast/*/43113/`.

## 3. Kamo: repository and tools

1. Send Katlego your GitHub username so you can be added to the repository.
2. Clone it and check the tools:

   ```bash
   git clone --recurse-submodules git@github.com:Katlego-tech/NixCredo.git
   node --version    # 20 or newer
   ```

3. Send any spare test AVAX from your wallet to the **relayer** address Katlego gives you. This doubles the fee budget.
4. Close other apps while building. Run one Codex session, the web dev server and one browser window.

## 4. Both: during the day

| When | Step |
|---|---|
| 09:45 briefing | Write down the submission rules, the judging criteria and the presentation length. |
| 10:15 | Read `shared/interface.md` together and agree it. After that, a change needs both of you. |
| About 11:30 | First deploy to Fuji. Katlego shares the contract address in `shared/config.json`. |
| 12:30 | Final deploy. The contract does not change after this. |
| 13:15 | Decide what gets cut. |
| 15:00 | Stop adding features. |
| 15:10 and 15:25 | Rehearse the demo twice, from a fresh start. |
| 15:35 | Submit. Submissions close at 15:50. |
| 16:15 | Present. |

## 5. Both: for the demo

- Charge two phones and bring a charger.
- Have a phone hotspot ready in case the venue network fails.
- Keep the explorer page for the contract open in a tab.
- Fill in the status table at the top of `README.md`: contract address, live link and example transactions.
- Use invented names only. No real customer, shop or phone number appears anywhere.

## 6. After the event

- Move any leftover test AVAX back to your wallet if you want to reuse it.
- Delete `backend/.env`. The keys were for today only.

## 7. Logs

Every run is logged so a failure can be read afterwards.

**On this machine.** Start any command through the wrapper:

```bash
scripts/log-run.sh test   -- forge test -vvv --root contracts
scripts/log-run.sh deploy -- forge script ... --root contracts
scripts/log-run.sh relay  -- npm --prefix backend run dev
```

Each run writes `logs/<date>-<time>-<name>.log` with the command, the commit, the output and the exit code. `logs/latest-<name>.log` points at the newest one. The `logs/` folder is not committed. Never pass a private key on the command line, because it would be written to the log.

**On GitHub.** The `checks` workflow runs on every pull request and on `main`. It scans for secrets, then builds and tests the contracts. Its full output is saved as an artifact named `logs-<run id>-<attempt>` and kept for 90 days. Open the run under the Actions tab and download it from the Artifacts section.

**Deploy records.** Foundry writes every broadcast transaction to `contracts/broadcast/`. The Fuji records (chain 43113) are committed, because they are evidence of the deployment.
