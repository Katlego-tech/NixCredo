// Entry point: load backend/.env, shared/config.json and the ABI, check the keys, then serve on PORT (8787).
import path from "node:path";
import { serve } from "@hono/node-server";
import dotenv from "dotenv";
import { zeroAddress } from "viem";
import { createBackend } from "./app.js";
import { makeChain } from "./chain.js";
import { BACKEND_DIR, StartupError, checkKeysMatchConfig, loadAbi, loadConfig, loadKeys } from "./config.js";

async function main(): Promise<void> {
  dotenv.config({ path: path.join(BACKEND_DIR, ".env"), quiet: true });
  const config = loadConfig();
  const abi = loadAbi();
  const keys = loadKeys();
  checkKeysMatchConfig(config, keys);

  const { app, relayer, gateway } = createBackend({
    config,
    abi,
    ...keys,
    dataDir: process.env.DATA_DIR ?? path.join(BACKEND_DIR, "data"),
  });

  // The contract's gateway() must be our gateway key, or every acceptance would be refused.
  try {
    const onChain = (await makeChain(config, abi).publicClient.readContract({
      address: config.contractAddress,
      abi,
      functionName: "gateway",
    })) as string;
    if (onChain !== zeroAddress && onChain !== gateway.account.address) {
      throw new StartupError(`The contract's gateway is ${onChain}, but GATEWAY_PRIVATE_KEY belongs to ${gateway.account.address}.`);
    }
  } catch (e) {
    if (e instanceof StartupError) throw e;
    console.warn(`warning: could not read gateway() from ${config.rpcUrl}; continuing.`);
  }

  const port = Number(process.env.PORT ?? 8787);
  serve({ fetch: app.fetch, port }, () => {
    console.log(`NixCredo backend on http://localhost:${port}`);
    console.log(`  chain ${config.chainId}, contract ${config.contractAddress}`);
    console.log(`  relayer ${relayer.account.address}, gateway ${gateway.account.address}`);
  });
}

main().catch((e: unknown) => {
  console.error(e instanceof StartupError ? `Cannot start: ${e.message}` : e);
  process.exit(1);
});
