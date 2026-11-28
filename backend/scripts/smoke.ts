// Smoke run of the whole demo flow against a running backend, over HTTP only, as the web app and the SMS
// simulator would drive it. The merchant key is fresh each run, held in memory, and never printed.
//
//   BACKEND_URL=http://localhost:8787 CONFIG_PATH=../shared/config.json npm run smoke
//
// Exits non-zero on the first unexpected result.
import { randomBytes } from "node:crypto";
import { zeroAddress, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { loadConfig } from "../src/config.js";
import { types, type PrimaryType } from "../src/types.js";

const BACKEND_URL = (process.env.BACKEND_URL ?? "http://localhost:8787").replace(/\/$/, "");
const PHONE = "sim-1";
const PIN = "4821";
const SHOP = "Mma Dineo's Spaza (synthetic)";
const POLL_MS = 2_000;
const POLL_TIMEOUT_MS = 60_000;

const config = loadConfig();
const merchant = privateKeyToAccount(generatePrivateKey());
const id32 = (): Hex => `0x${randomBytes(32).toString("hex")}`;
const nowSec = (): string => String(Math.floor(Date.now() / 1000));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class SmokeFailure extends Error {}

function line(step: string, outcome: string, extra?: string): void {
  console.log(`${step.padEnd(28)} ${outcome}${extra ? `  ${extra}` : ""}`);
}

function expect(cond: boolean, step: string, what: string, got: unknown): asserts cond {
  if (!cond) throw new SmokeFailure(`${step}: expected ${what}, got ${JSON.stringify(got)}`);
}

async function http(method: "GET" | "POST", route: string, body?: unknown): Promise<{ status: number; json: any }> {
  const res = await fetch(BACKEND_URL + route, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

async function sign(primaryType: PrimaryType, message: Record<string, string>): Promise<{ message: Record<string, string>; signature: Hex }> {
  const typed = Object.fromEntries(
    types[primaryType].map((f) => [f.name, f.type === "uint64" ? BigInt(message[f.name]!) : f.type === "uint8" ? Number(message[f.name]) : message[f.name]]),
  );
  const signature = await merchant.signTypedData({
    domain: {
      name: config.eip712.name,
      version: config.eip712.version,
      chainId: config.chainId,
      verifyingContract: config.contractAddress,
    },
    types,
    primaryType,
    message: typed as never,
  });
  return { message, signature };
}

async function relay(step: string, action: string, primaryType: PrimaryType, message: Record<string, string>) {
  const r = await http("POST", "/relay", { action, ...(await sign(primaryType, message)) });
  return { step, ...r };
}

function expectVerified(r: { step: string; status: number; json: any }): void {
  expect(r.status === 200 && r.json?.status === "verified", r.step, "verified", r.json);
  line(r.step, "verified", r.json.explorerUrl);
}

async function inboxCount(): Promise<number> {
  return ((await http("GET", `/gateway/inbox/${PHONE}`)).json.messages as unknown[]).length;
}

/** SMS received by the phone since `from` (an inbox length read earlier). */
async function newSms(from: number): Promise<string[]> {
  const msgs = (await http("GET", `/gateway/inbox/${PHONE}`)).json.messages as { direction: string; body: string }[];
  return msgs.slice(from).filter((m) => m.direction === "in").map((m) => m.body);
}

async function expectSms(step: string, from: number, ...needles: string[]): Promise<string> {
  const found = (await newSms(from)).find((b) => needles.every((n) => b.includes(n)));
  expect(found !== undefined, step, `an SMS containing ${needles.join(" + ")}`, await newSms(from));
  return found;
}

async function reply(step: string, body: string): Promise<string> {
  const r = await http("POST", "/gateway/sms/inbound", { phoneId: PHONE, body });
  expect(r.status === 200 && r.json?.ok === true, step, "the reply to be taken", r.json);
  return r.json.reply as string;
}

async function pollRecorded(step: string, id: Hex): Promise<void> {
  const deadline = Date.now() + POLL_TIMEOUT_MS;
  for (;;) {
    const r = await http("GET", `/gateway/requests?id=${id}`);
    if (r.json?.state === "recorded") return line(step, "recorded");
    expect(r.json?.state !== "failed" && r.json?.state !== "locked", step, "recorded", r.json);
    expect(Date.now() < deadline, step, `recorded within ${POLL_TIMEOUT_MS / 1000} s`, r.json);
    await sleep(POLL_MS);
  }
}

async function repayment(step: string, iouId: Hex, amountCents: string) {
  const repaymentId = id32();
  const r = await relay(step, "proposeRepayment", "Repayment", { repaymentId, iouId, amountCents, receivedAt: nowSec() });
  return { repaymentId, r };
}

async function main(): Promise<void> {
  console.log(`NixCredo smoke run against ${BACKEND_URL} (chain ${config.chainId}, contract ${config.contractAddress})`);

  // 1. health
  const h = await http("GET", "/health");
  expect(h.status === 200 && h.json?.ok === true, "1 health", "ok", h.json);
  expect(h.json.chainId === config.chainId, "1 health", `chainId ${config.chainId}`, h.json.chainId);
  expect(h.json.relayerFunded === true, "1 health", "relayerFunded true", h.json);
  line("1 health", "ok", `chainId ${h.json.chainId}, relayer funded`);

  // 2. customer and PIN
  const customerRef = id32();
  let mark = await inboxCount();
  const add = await http("POST", "/gateway/customers", { customerRef, phoneId: PHONE, shopLabel: SHOP });
  expect(add.status === 200 && add.json?.ok === true, "2 add customer", "ok", add.json);
  await expectSms("2 welcome SMS", mark, `${SHOP} added you as a credit customer`);
  line("2 add customer", "welcome SMS received");
  const pinReply = await reply("2 set PIN", `PIN ${PIN}`);
  expect(/PIN is set/.test(pinReply), "2 set PIN", "PIN is set", pinReply);
  line("2 set PIN", pinReply);

  // 3. R500.00 IOU, accepted by SMS
  const iouId = id32();
  expectVerified(
    await relay("3 createIOU R500.00", "createIOU", "IOU", {
      iouId,
      merchant: merchant.address,
      customerRef,
      customerKey: zeroAddress,
      amountCents: "50000",
      detailsHash: `0x${"0".repeat(64)}`,
      createdAt: nowSec(),
    }),
  );
  mark = await inboxCount();
  const iouReq = await http("POST", "/gateway/iou-requests", { iouId });
  expect(iouReq.status === 200 && /^SC\d{4}$/.test(iouReq.json?.refCode ?? ""), "3 IOU SMS", "a refCode SCdddd", iouReq.json);
  const iouCode: string = iouReq.json.refCode;
  await expectSms("3 IOU SMS", mark, "R500.00", iouCode);
  line("3 IOU SMS", `sent with ${iouCode} and R500.00`);
  line("3 ACCEPT", await reply("3 ACCEPT", `ACCEPT ${iouCode} ${PIN}`));
  await pollRecorded("3 IOU accepted", iouId);

  // 4. R200.00 repayment, confirmed
  const r200 = await repayment("4 repayment R200.00", iouId, "20000");
  expectVerified(r200.r);
  mark = await inboxCount();
  const req200 = await http("POST", "/gateway/repayment-requests", { repaymentId: r200.repaymentId });
  expect(req200.status === 200 && /^\d{4}$/.test(req200.json?.refCode ?? ""), "4 repayment SMS", "a refCode dddd", req200.json);
  await expectSms("4 repayment SMS", mark, "R200.00", "Still owed after this: R300.00", req200.json.refCode);
  line("4 repayment SMS", `sent with ${req200.json.refCode}, still owed R300.00`);
  line("4 YES", await reply("4 YES", `YES ${req200.json.refCode} ${PIN}`));
  await pollRecorded("4 repayment confirmed", r200.repaymentId);

  // 5. R400.00 is more than is owed: refused
  const r400 = await repayment("5 repayment R400.00", iouId, "40000");
  expect(
    r400.r.status === 422 && r400.r.json?.code === "OVERPAYMENT" && r400.r.json?.detail?.roomCents === "30000",
    "5 repayment R400.00",
    "OVERPAYMENT with roomCents 30000",
    r400.r.json,
  );
  line("5 repayment R400.00", "refused OVERPAYMENT", `roomCents ${r400.r.json.detail.roomCents}: ${r400.r.json.message}`);

  // 6. R300.00 settles the IOU
  const r300 = await repayment("6 repayment R300.00", iouId, "30000");
  expectVerified(r300.r);
  mark = await inboxCount();
  const req300 = await http("POST", "/gateway/repayment-requests", { repaymentId: r300.repaymentId });
  expect(req300.status === 200 && /^\d{4}$/.test(req300.json?.refCode ?? ""), "6 repayment SMS", "a refCode dddd", req300.json);
  await expectSms("6 repayment SMS", mark, "R300.00", "Still owed after this: R0.00", req300.json.refCode);
  line("6 repayment SMS", `sent with ${req300.json.refCode}, still owed R0.00`);
  mark = await inboxCount();
  line("6 YES", await reply("6 YES", `YES ${req300.json.refCode} ${PIN}`));
  await pollRecorded("6 repayment confirmed", r300.repaymentId);
  await expectSms("6 settled SMS", mark, `${iouCode} is paid in full and closed`);
  line("6 settled SMS", `${iouCode} is paid in full and closed`);

  // 7. receipt
  line("7 receipt", `iouId ${iouId}`, `/r/${iouId}`);
  console.log("smoke run passed");
}

main().catch((e: unknown) => {
  console.error(e instanceof SmokeFailure ? `FAILED ${e.message}` : e);
  process.exit(1);
});
