// Test harness: a real anvil node, NixCredo deployed from the forge artifact, the backend served over HTTP,
// and a merchant that signs exactly as the web app will (interface §2).
import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { serve, type ServerType } from "@hono/node-server";
import { createPublicClient, createWalletClient, http, toHex, zeroAddress, type Abi, type Hex } from "viem";
import { foundry } from "viem/chains";
import { generatePrivateKey, mnemonicToAccount, privateKeyToAccount, type PrivateKeyAccount } from "viem/accounts";
import { createBackend } from "../src/app.js";
import { loadConfig, REPO_DIR, type Config } from "../src/config.js";
import { types } from "../src/types.js";

// anvil's default funded accounts come from its public test mnemonic: 0 deploys, 1 relays.
const ANVIL_MNEMONIC = "test test test test test test test test test test test junk";
const anvilKey = (addressIndex: number): Hex => toHex(mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex }).getHdKey().privateKey!);
export const ANVIL_KEY_0 = anvilKey(0);
export const ANVIL_KEY_1 = anvilKey(1);

const FOUNDRY_ANVIL = path.join(os.homedir(), ".foundry", "bin", "anvil");
const ANVIL = process.env.ANVIL_BIN ?? (existsSync(FOUNDRY_ANVIL) ? FOUNDRY_ANVIL : "anvil");
const ARTIFACT = path.join(REPO_DIR, "contracts", "out", "NixCredo.sol", "NixCredo.json");

export function artifact(): { abi: Abi; bytecode: Hex } {
  if (!existsSync(ARTIFACT)) throw new Error(`Missing ${ARTIFACT}: run "forge build --root contracts" first.`);
  const a = JSON.parse(readFileSync(ARTIFACT, "utf8")) as { abi: Abi; bytecode: { object: Hex } };
  return { abi: a.abi, bytecode: a.bytecode.object };
}

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => resolve(port));
    });
  });
}

export async function startAnvil(): Promise<{ rpcUrl: string; proc: ChildProcess }> {
  const port = await freePort();
  const proc = spawn(ANVIL, ["--port", String(port), "--host", "127.0.0.1"], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("anvil did not start in 20 s")), 20_000);
    proc.stdout!.on("data", (d: Buffer) => {
      if (d.toString().includes("Listening on")) {
        clearTimeout(timer);
        resolve();
      }
    });
    proc.once("exit", (code) => reject(new Error(`anvil exited with ${code}`)));
  });
  return { rpcUrl: `http://127.0.0.1:${port}`, proc };
}

export interface World {
  rpcUrl: string;
  anvil: ChildProcess;
  config: Config;
  configPath: string;
  abi: Abi;
  gatewayKey: Hex;
  merchant: PrivateKeyAccount;
  publicClient: ReturnType<typeof createPublicClient>;
}

/** anvil + a fresh NixCredo deployment + a temp config.json in the shape of interface §6. */
export async function startWorld(): Promise<World> {
  const { rpcUrl, proc } = await startAnvil();
  const { abi, bytecode } = artifact();
  const gatewayKey = generatePrivateKey();
  const gatewayAddress = privateKeyToAccount(gatewayKey).address;
  const chain = { ...foundry, rpcUrls: { default: { http: [rpcUrl] } } };
  const publicClient = createPublicClient({ chain, transport: http(rpcUrl) });
  const deployer = createWalletClient({ account: privateKeyToAccount(ANVIL_KEY_0), chain, transport: http(rpcUrl) });
  const hash = await deployer.deployContract({ abi, bytecode, args: [gatewayAddress] });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (!receipt.contractAddress) throw new Error("deploy failed");

  const dir = mkdtempSync(path.join(os.tmpdir(), "nixcredo-test-"));
  const configPath = path.join(dir, "config.json");
  writeFileSync(
    configPath,
    JSON.stringify({
      chainId: foundry.id,
      chainName: "anvil (test)",
      rpcUrl,
      explorerTxUrl: "https://explorer.invalid/tx/",
      contractAddress: receipt.contractAddress,
      gatewayAddress,
      relayerAddress: privateKeyToAccount(ANVIL_KEY_1).address,
      deployBlock: Number(receipt.blockNumber),
      backendUrl: "http://localhost:8787",
      eip712: { name: "NixCredo", version: "1" },
      maxClockSkewSeconds: 900,
    }),
  );
  return {
    rpcUrl,
    anvil: proc,
    config: loadConfig(configPath),
    configPath,
    abi,
    gatewayKey,
    merchant: privateKeyToAccount(generatePrivateKey()),
    publicClient: publicClient as ReturnType<typeof createPublicClient>,
  };
}

export interface Service {
  url: string;
  dataDir: string;
  server: ServerType;
}

/** The backend served in-process on a free port, driven over real HTTP. */
export async function startService(world: World, relayerKey: Hex = ANVIL_KEY_1): Promise<Service> {
  const dataDir = mkdtempSync(path.join(os.tmpdir(), "nixcredo-data-"));
  const { app } = createBackend({ config: world.config, abi: world.abi, relayerKey, gatewayKey: world.gatewayKey, dataDir });
  const port = await freePort();
  const server = await new Promise<ServerType>((resolve) => {
    const s = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, () => resolve(s));
  });
  return { url: `http://127.0.0.1:${port}`, dataDir, server };
}

export async function call(base: string, method: "GET" | "POST", route: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(base + route, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json() };
}

export const id32 = (): Hex => `0x${randomBytes(32).toString("hex")}`;
export const nowSec = (): number => Math.floor(Date.now() / 1000);
export const ZERO32 = `0x${"0".repeat(64)}` as Hex;

/** Signs a typed message as the web app does: viem signTypedData, decimal-string uints in the JSON. */
export async function signed(
  world: World,
  signer: PrivateKeyAccount,
  primaryType: keyof typeof types,
  message: Record<string, string>,
): Promise<{ message: Record<string, string>; signature: Hex }> {
  const typed = Object.fromEntries(
    types[primaryType].map((f) => [f.name, f.type === "uint64" ? BigInt(message[f.name]!) : f.type === "uint8" ? Number(message[f.name]) : message[f.name]]),
  );
  const signature = await signer.signTypedData({
    domain: { name: "NixCredo", version: "1", chainId: world.config.chainId, verifyingContract: world.config.contractAddress },
    types,
    primaryType,
    message: typed as never,
  });
  return { message, signature };
}

export function iouMessage(world: World, amountCents: string, customerRef: Hex, iouId: Hex = id32()): Record<string, string> {
  return {
    iouId,
    merchant: world.merchant.address,
    customerRef,
    customerKey: zeroAddress,
    amountCents,
    detailsHash: ZERO32,
    createdAt: String(nowSec()),
  };
}
