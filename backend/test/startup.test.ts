// Start-up checks and money formatting (no chain needed).
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { generatePrivateKey } from "viem/accounts";
import { describe, expect, it } from "vitest";
import { loadAbi, loadConfig, loadKeys, StartupError } from "../src/config.js";
import { formatRand } from "../src/money.js";

const tmp = () => mkdtempSync(path.join(os.tmpdir(), "nixcredo-cfg-"));

describe("config", () => {
  it("fails clearly when config.json is missing", () => {
    expect(() => loadConfig(path.join(tmp(), "config.json"))).toThrow(/Config not found/);
  });

  it("fails clearly when contractAddress is zero", () => {
    const file = path.join(tmp(), "config.json");
    writeFileSync(
      file,
      JSON.stringify({ chainId: 43113, rpcUrl: "http://x", explorerTxUrl: "https://e/tx/", contractAddress: "0x0000000000000000000000000000000000000000" }),
    );
    expect(() => loadConfig(file)).toThrow(/contractAddress" is zero/);
  });

  it("loads the ABI from the forge build output when shared/abi is absent", () => {
    const abi = loadAbi(path.join(tmp(), "none.json"));
    expect(abi.some((x) => "name" in x && x.name === "acknowledgeIOU")).toBe(true);
  });
});

describe("keys", () => {
  it("refuses missing keys", () => {
    expect(() => loadKeys({})).toThrow(StartupError);
    expect(() => loadKeys({ RELAYER_PRIVATE_KEY: generatePrivateKey() })).toThrow(/GATEWAY_PRIVATE_KEY is not set/);
  });

  it("refuses equal keys without printing them", () => {
    const k = generatePrivateKey();
    let message = "";
    try {
      loadKeys({ RELAYER_PRIVATE_KEY: k, GATEWAY_PRIVATE_KEY: k.toUpperCase().replace("0X", "0x") });
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toMatch(/same key/);
    expect(message.toLowerCase()).not.toContain(k.slice(2));
  });

  it("accepts two different keys", () => {
    const a = generatePrivateKey();
    const b = generatePrivateKey();
    expect(loadKeys({ RELAYER_PRIVATE_KEY: a, GATEWAY_PRIVATE_KEY: b })).toEqual({ relayerKey: a, gatewayKey: b });
  });
});

describe("money", () => {
  it("formats rand with two decimals using integer maths", () => {
    expect(formatRand(50000n)).toBe("R500.00");
    expect(formatRand(30005n)).toBe("R300.05");
    expect(formatRand(0n)).toBe("R0.00");
    expect(formatRand(99n)).toBe("R0.99");
  });
});
