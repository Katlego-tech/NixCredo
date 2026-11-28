// Start-up inputs: shared/config.json (interface §6), the contract ABI, and the two keys from backend/.env.
// Every failure here is a clear message; no key value is ever put into a message.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Abi } from "viem";
import { getAddress, isAddress, zeroAddress } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "./types.js";

/** The backend package folder (backend/), whether run from src/ with tsx or elsewhere. */
export const BACKEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_DIR = path.resolve(BACKEND_DIR, "..");

export interface Config {
  chainId: number;
  chainName: string;
  rpcUrl: string;
  explorerTxUrl: string;
  contractAddress: Hex;
  gatewayAddress: Hex;
  relayerAddress: Hex;
  deployBlock: number;
  backendUrl: string;
  eip712: { name: string; version: string };
  maxClockSkewSeconds: number;
}

export class StartupError extends Error {
  override name = "StartupError";
}

function addressOrZero(value: unknown, field: string, file: string): Hex {
  if (value === undefined || value === null || value === "") return zeroAddress;
  if (typeof value !== "string" || !isAddress(value, { strict: false })) {
    throw new StartupError(`${file}: "${field}" is not a valid address.`);
  }
  return getAddress(value);
}

export function loadConfig(configPath = process.env.CONFIG_PATH ?? path.join(REPO_DIR, "shared", "config.json")): Config {
  if (!existsSync(configPath)) {
    throw new StartupError(
      `Config not found at ${configPath}. The deploy script writes shared/config.json after the Fuji deploy ` +
        `(shape in shared/interface.md §6); set CONFIG_PATH to use another file.`,
    );
  }
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(configPath, "utf8")) as Record<string, unknown>;
  } catch (e) {
    throw new StartupError(`${configPath} is not valid JSON: ${(e as Error).message}`);
  }
  const need = (field: string, kind: "string" | "number"): void => {
    if (typeof raw[field] !== kind || (kind === "string" && raw[field] === "")) {
      throw new StartupError(`${configPath}: "${field}" is missing or not a ${kind} (see shared/interface.md §6).`);
    }
  };
  need("chainId", "number");
  need("rpcUrl", "string");
  need("explorerTxUrl", "string");
  const contractAddress = addressOrZero(raw.contractAddress, "contractAddress", configPath);
  if (contractAddress === zeroAddress) {
    throw new StartupError(
      `${configPath}: "contractAddress" is zero or empty. Deploy NixCredo first; the deploy script writes the address.`,
    );
  }
  const eip712 = (raw.eip712 ?? {}) as { name?: unknown; version?: unknown };
  return {
    chainId: raw.chainId as number,
    chainName: typeof raw.chainName === "string" ? raw.chainName : `chain ${String(raw.chainId)}`,
    rpcUrl: raw.rpcUrl as string,
    explorerTxUrl: raw.explorerTxUrl as string,
    contractAddress,
    gatewayAddress: addressOrZero(raw.gatewayAddress, "gatewayAddress", configPath),
    relayerAddress: addressOrZero(raw.relayerAddress, "relayerAddress", configPath),
    deployBlock: typeof raw.deployBlock === "number" ? raw.deployBlock : 0,
    backendUrl: typeof raw.backendUrl === "string" ? raw.backendUrl : "http://localhost:8787",
    eip712: {
      name: typeof eip712.name === "string" ? eip712.name : "NixCredo",
      version: typeof eip712.version === "string" ? eip712.version : "1",
    },
    maxClockSkewSeconds: typeof raw.maxClockSkewSeconds === "number" ? raw.maxClockSkewSeconds : 900,
  };
}

/** ABI from ABI_PATH or shared/abi/NixCredo.json (a plain array); else the forge build output. */
export function loadAbi(abiPath = process.env.ABI_PATH ?? path.join(REPO_DIR, "shared", "abi", "NixCredo.json")): Abi {
  const forgeOut = path.join(REPO_DIR, "contracts", "out", "NixCredo.sol", "NixCredo.json");
  const file = existsSync(abiPath) ? abiPath : existsSync(forgeOut) ? forgeOut : undefined;
  if (!file) {
    throw new StartupError(
      `ABI not found at ${abiPath} nor at ${forgeOut}. Run the deploy script, or "forge build --root contracts".`,
    );
  }
  const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
  const abi = Array.isArray(parsed) ? parsed : (parsed as { abi?: unknown }).abi;
  if (!Array.isArray(abi) || !abi.some((x) => (x as { name?: string }).name === "createIOU")) {
    throw new StartupError(`${file} does not hold the NixCredo ABI.`);
  }
  return abi as Abi;
}

export interface Keys {
  relayerKey: Hex;
  gatewayKey: Hex;
}

const KEY_RE = /^0x[0-9a-fA-F]{64}$/;

/** Reads RELAYER_PRIVATE_KEY and GATEWAY_PRIVATE_KEY; refuses missing, malformed or equal keys. */
export function loadKeys(env: NodeJS.ProcessEnv = process.env): Keys {
  const read = (name: string): Hex => {
    const v = env[name]?.trim();
    if (!v) throw new StartupError(`${name} is not set. Put it in backend/.env (see backend/README.md).`);
    if (!KEY_RE.test(v)) throw new StartupError(`${name} must be 0x followed by 64 hex characters.`);
    return v.toLowerCase() as Hex;
  };
  const relayerKey = read("RELAYER_PRIVATE_KEY");
  const gatewayKey = read("GATEWAY_PRIVATE_KEY");
  if (relayerKey === gatewayKey) {
    throw new StartupError("RELAYER_PRIVATE_KEY and GATEWAY_PRIVATE_KEY are the same key. They must be two different keys.");
  }
  return { relayerKey, gatewayKey };
}

/** If the config names the gateway or relayer address, the keys must match it. */
export function checkKeysMatchConfig(config: Config, keys: Keys): void {
  const gateway = privateKeyToAccount(keys.gatewayKey).address;
  const relayer = privateKeyToAccount(keys.relayerKey).address;
  if (config.gatewayAddress !== zeroAddress && config.gatewayAddress !== gateway) {
    throw new StartupError(`GATEWAY_PRIVATE_KEY does not belong to config.gatewayAddress ${config.gatewayAddress}.`);
  }
  if (config.relayerAddress !== zeroAddress && config.relayerAddress !== relayer) {
    throw new StartupError(`RELAYER_PRIVATE_KEY does not belong to config.relayerAddress ${config.relayerAddress}.`);
  }
}
