import { isAddress, zeroAddress, type Address } from "viem";
declare const __SHARED_CONFIG__: Record<string, unknown>;
export function loadConfig(raw: Record<string, unknown>) {
  if (raw.chainId !== 43113)
    throw new Error("Only the supported test network may be used.");
  const rpcUrl = String(raw.rpcUrl);
  if (new URL(rpcUrl).protocol !== "https:")
    throw new Error("A secure connection is required.");
  const contractAddress =
    typeof raw.contractAddress === "string" &&
    isAddress(raw.contractAddress) &&
    raw.contractAddress !== zeroAddress
      ? (raw.contractAddress as Address)
      : null;
  return {
    chainId: 43113 as const,
    rpcUrl,
    contractAddress,
    backendUrl:
      import.meta.env.VITE_BACKEND_URL ||
      String(raw.backendUrl || "http://localhost:8787"),
    deployBlock: BigInt(String(raw.deployBlock || 0)),
    explorerTxUrl: String(
      raw.explorerTxUrl ||
        `${raw.explorerUrl || "https://testnet.snowtrace.io"}/tx/`,
    ),
  };
}
export const config = loadConfig(__SHARED_CONFIG__);
export function signingDomain(cfg: ReturnType<typeof loadConfig> = config) {
  if (!cfg.contractAddress)
    throw new Error(
      "Agreement saving will be available when setup is complete.",
    );
  return {
    name: "NixCredo",
    version: "1",
    chainId: cfg.chainId,
    verifyingContract: cfg.contractAddress,
  } as const;
}
