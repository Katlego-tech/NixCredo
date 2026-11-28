import { describe, it, expect } from "vitest";
import { formatRand, parseRand, randomId } from "./money";
import { types } from "./typedData";
import { loadConfig, signingDomain } from "./config";
describe("integer rand amounts", () => {
  it("formats cents without floating point", () => {
    expect(formatRand(50000n)).toBe("R500.00");
    expect(formatRand(1n)).toBe("R0.01");
    expect(parseRand("500.00")).toBe(50000n);
    expect(parseRand("0.29")).toBe(29n);
    expect(formatRand(18446744073709551615n)).toBe("R184467440737095516.15");
  });
  it("refuses unsafe inputs", () => {
    for (const s of ["0", "-1", "1.001", "1e3", "NaN", "184467440737095516.16"])
      expect(() => parseRand(s)).toThrow();
  });
});
it("uses random 32 byte identifiers", () => {
  expect(randomId()).toMatch(/^0x[0-9a-f]{64}$/);
  expect(randomId()).not.toBe(randomId());
});
it("matches every frozen type string", () => {
  const expected = {
    IOU: "bytes32 iouId,address merchant,bytes32 customerRef,address customerKey,uint64 amountCents,bytes32 detailsHash,uint64 createdAt",
    Acknowledgement:
      "bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt",
    IOURejection: "bytes32 iouId,uint8 ackType,uint64 respondedAt",
    IOUCancellation: "bytes32 iouId",
    Repayment:
      "bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint64 receivedAt",
    RepaymentConfirmation:
      "bytes32 repaymentId,bytes32 iouId,uint64 amountCents,uint8 ackType,uint64 respondedAt",
    RepaymentRejection:
      "bytes32 repaymentId,bytes32 iouId,uint8 ackType,uint64 respondedAt",
    RepaymentCancellation: "bytes32 repaymentId,bytes32 iouId",
  };
  for (const [name, fields] of Object.entries(types))
    expect(fields.map((f) => `${f.type} ${f.name}`).join(",")).toBe(
      expected[name as keyof typeof expected],
    );
});
it("refuses placeholder deployments and unsupported networks", () => {
  const base = {
    chainId: 43113,
    rpcUrl: "https://api.avax-test.network/ext/bc/C/rpc",
  };
  expect(() =>
    signingDomain(loadConfig({ ...base, contractAddress: "" })),
  ).toThrow();
  expect(() =>
    signingDomain(
      loadConfig({
        ...base,
        contractAddress: "0x0000000000000000000000000000000000000000",
      }),
    ),
  ).toThrow();
  expect(() => loadConfig({ chainId: 1 })).toThrow();
});
it("builds the signing domain from the deployment (interface §1)", () => {
  const contractAddress = "0x67efeFA2B3c3ca55804b53fF4B5DBe618b40c4BB";
  const cfg = loadConfig({
    chainId: 43113,
    rpcUrl: "https://api.avax-test.network/ext/bc/C/rpc",
    contractAddress,
  });
  expect(signingDomain(cfg)).toEqual({
    name: "NixCredo",
    version: "1",
    chainId: 43113,
    verifyingContract: contractAddress,
  });
});
