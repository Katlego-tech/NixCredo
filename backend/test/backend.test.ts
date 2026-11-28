// Integration tests: real anvil, NixCredo deployed from the forge artifact, backend over HTTP.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Hex } from "viem";
import { call, id32, iouMessage, nowSec, signed, startService, startWorld, type Service, type World } from "./harness.js";

let world: World;
let svc: Service;
const PIN = "4821";
const LOCKED_RECORD = "Too many wrong PINs. Ask the shop to record it again.";
const LOCKED_CUSTOMER = "Too many wrong PINs. Ask the shop to add you again.";

beforeAll(async () => {
  world = await startWorld();
  svc = await startService(world);
});

afterAll(() => {
  svc?.server.close();
  world?.anvil.kill();
});

// ------------------------------------------------------------------ helpers

const post = (route: string, body: unknown) => call(svc.url, "POST", route, body);
const get = (route: string) => call(svc.url, "GET", route);

async function chainIOU(iouId: Hex): Promise<{ status: number; amountCents: bigint; repaidCents: bigint }> {
  return (await world.publicClient.readContract({
    address: world.config.contractAddress,
    abi: world.abi,
    functionName: "getIOU",
    args: [iouId],
  })) as { status: number; amountCents: bigint; repaidCents: bigint };
}

async function outstanding(iouId: Hex): Promise<bigint> {
  return (await world.publicClient.readContract({
    address: world.config.contractAddress,
    abi: world.abi,
    functionName: "getOutstandingBalance",
    args: [iouId],
  })) as bigint;
}

async function inbox(phoneId: string): Promise<{ id: string; direction: string; body: string; at: number }[]> {
  return (await get(`/gateway/inbox/${phoneId}`)).json.messages;
}

async function lastIn(phoneId: string): Promise<string> {
  const msgs = (await inbox(phoneId)).filter((m) => m.direction === "in");
  return msgs[msgs.length - 1]!.body;
}

async function sms(phoneId: string, body: string): Promise<string> {
  const r = await post("/gateway/sms/inbound", { phoneId, body });
  expect(r.status).toBe(200);
  return r.json.reply as string;
}

/** Links a new customer to a phone and sets the PIN by SMS. */
async function customerOn(phoneId: string): Promise<Hex> {
  const customerRef = id32();
  expect((await post("/gateway/customers", { customerRef, phoneId, shopLabel: "Mma Dineo's Spaza (synthetic)" })).json).toEqual({ ok: true });
  await sms(phoneId, `PIN ${PIN}`);
  return customerRef;
}

async function relayIOU(amountCents: string, customerRef: Hex): Promise<Hex> {
  const s = await signed(world, world.merchant, "IOU", iouMessage(world, amountCents, customerRef));
  const r = await post("/relay", { action: "createIOU", ...s });
  expect(r.json.status).toBe("verified");
  return s.message.iouId as Hex;
}

async function relayRepayment(iouId: Hex, amountCents: string): Promise<{ status: number; json: any; repaymentId: Hex }> {
  const repaymentId = id32();
  const s = await signed(world, world.merchant, "Repayment", { repaymentId, iouId, amountCents, receivedAt: String(nowSec()) });
  return { ...(await post("/relay", { action: "proposeRepayment", ...s })), repaymentId };
}

/** An IOU made by the merchant and accepted by the customer over SMS. */
async function activeIOU(amountCents: string, phoneId = "sim-1"): Promise<{ iouId: Hex; refCode: string; customerRef: Hex }> {
  const customerRef = await customerOn(phoneId);
  const iouId = await relayIOU(amountCents, customerRef);
  const { refCode } = (await post("/gateway/iou-requests", { iouId })).json;
  await sms(phoneId, `ACCEPT ${refCode} ${PIN}`);
  expect((await chainIOU(iouId)).status).toBe(2);
  return { iouId, refCode, customerRef };
}

function attestations(): { action: string; message: Record<string, string>; signature: string; signer: string }[] {
  const file = path.join(svc.dataDir, "attestations.jsonl");
  return readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
}

// ------------------------------------------------------------------ 1. relay basics

describe("1. R500 IOU relay", () => {
  it("createIOU is verified, a retry is already_recorded, the same id with another amount is DUPLICATE_ID", async () => {
    const customerRef = id32();
    const s = await signed(world, world.merchant, "IOU", iouMessage(world, "50000", customerRef));
    const first = await post("/relay", { action: "createIOU", ...s });
    expect(first.status).toBe(200);
    expect(first.json).toMatchObject({ ok: true, status: "verified" });
    expect(first.json.txHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(first.json.blockNumber).toMatch(/^[0-9]+$/);
    expect(first.json.explorerUrl).toBe(`https://explorer.invalid/tx/${first.json.txHash}`);
    expect((await chainIOU(s.message.iouId as Hex)).status).toBe(1); // Pending

    const again = await post("/relay", { action: "createIOU", ...s });
    expect(again.status).toBe(200);
    expect(again.json).toEqual({ ok: true, status: "already_recorded" });

    const other = await signed(world, world.merchant, "IOU", { ...s.message, amountCents: "60000" });
    const dup = await post("/relay", { action: "createIOU", ...other });
    expect(dup.status).toBe(409);
    expect(dup.json).toMatchObject({ ok: false, code: "DUPLICATE_ID" });
  });
});

// ------------------------------------------------------------------ 2. refusals

describe("2. relay refusals", () => {
  it("a bad signature is BAD_SIGNATURE", async () => {
    const stranger = privateKeyToAccount(generatePrivateKey());
    const s = await signed(world, stranger, "IOU", iouMessage(world, "50000", id32())); // merchant field ≠ signer
    const r = await post("/relay", { action: "createIOU", ...s });
    expect(r.status).toBe(422);
    expect(r.json).toMatchObject({ ok: false, code: "BAD_SIGNATURE" });

    const garbage = await post("/relay", { action: "createIOU", message: iouMessage(world, "50000", id32()), signature: "0x1234" });
    expect(garbage.status).toBe(422);
    expect(garbage.json.code).toBe("BAD_SIGNATURE");
  });

  it("a malformed body is INVALID_REQUEST", async () => {
    const good = await signed(world, world.merchant, "IOU", iouMessage(world, "50000", id32()));
    const cases: unknown[] = [
      "not json",
      { action: "mintMoney", ...good },
      { action: "createIOU", message: { ...good.message, amountCents: 50000 }, signature: good.signature }, // number, not string
      { action: "createIOU", message: { ...good.message, amountCents: "-1" }, signature: good.signature },
      { action: "createIOU", message: { ...good.message, extra: "1" }, signature: good.signature },
      { action: "createIOU", message: { ...good.message, iouId: "0x12" }, signature: good.signature },
      { action: "createIOU", message: { ...good.message, amountCents: "18446744073709551616" }, signature: good.signature },
      { action: "createIOU", message: good.message },
    ];
    const { iouId: _drop, ...missing } = good.message;
    cases.push({ action: "createIOU", message: missing, signature: good.signature });
    for (const body of cases) {
      const r = await post("/relay", body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(r.json).toMatchObject({ ok: false, code: "INVALID_REQUEST" });
    }
  });

  it("proposeRepayment on a Pending IOU is WRONG_STATE; an unknown IOU is NOT_FOUND", async () => {
    const iouId = await relayIOU("50000", id32());
    const pending = await relayRepayment(iouId, "10000");
    expect(pending.status).toBe(409);
    expect(pending.json).toMatchObject({ ok: false, code: "WRONG_STATE", detail: { status: "Pending" } });

    const unknown = await relayRepayment(id32(), "10000");
    expect(unknown.status).toBe(404);
    expect(unknown.json).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("a zero amount is ZERO_VALUE and a future time is FUTURE_TIME", async () => {
    const zero = await signed(world, world.merchant, "IOU", iouMessage(world, "0", id32()));
    const z = await post("/relay", { action: "createIOU", ...zero });
    expect(z.status).toBe(422);
    expect(z.json.code).toBe("ZERO_VALUE");

    const future = await signed(world, world.merchant, "IOU", { ...iouMessage(world, "50000", id32()), createdAt: String(nowSec() + 3600) });
    const f = await post("/relay", { action: "createIOU", ...future });
    expect(f.status).toBe(422);
    expect(f.json.code).toBe("FUTURE_TIME");
  });

  it("an unfunded relayer is RELAYER_UNAVAILABLE and /health says relayerFunded false", async () => {
    const poor = await startService(world, generatePrivateKey());
    try {
      const h = await call(poor.url, "GET", "/health");
      expect(h.json.relayerFunded).toBe(false);
      const s = await signed(world, world.merchant, "IOU", iouMessage(world, "50000", id32()));
      const r = await call(poor.url, "POST", "/relay", { action: "createIOU", ...s });
      expect(r.status).toBe(503);
      expect(r.json.code).toBe("RELAYER_UNAVAILABLE");
    } finally {
      poor.server.close();
    }
  });

  it("parallel relays never collide on the relayer nonce", async () => {
    const msgs = await Promise.all(
      Array.from({ length: 5 }, () => signed(world, world.merchant, "IOU", iouMessage(world, "1000", id32()))),
    );
    const results = await Promise.all(msgs.map((s) => post("/relay", { action: "createIOU", ...s })));
    expect(results.map((r) => r.json.status)).toEqual(Array(5).fill("verified"));
  });
});

// ------------------------------------------------------------------ 3. gateway full flow

describe("3. gateway full flow", () => {
  it("welcome → PIN 4821 → IOU SMS with SC code and R500.00 → ACCEPT → recorded, Active, attested", async () => {
    const phones = await get("/gateway/phones");
    expect(phones.json).toEqual({
      phones: [
        { phoneId: "sim-1", label: "Phone A (synthetic)" },
        { phoneId: "sim-2", label: "Phone B (synthetic)" },
      ],
    });

    const customerRef = id32();
    const add = await post("/gateway/customers", { customerRef, phoneId: "sim-1", shopLabel: "Mma Dineo's Spaza (synthetic)" });
    expect(add.json).toEqual({ ok: true });
    expect(await lastIn("sim-1")).toBe(
      "NixCredo: Mma Dineo's Spaza (synthetic) added you as a credit customer. Reply PIN followed by 4 digits to set your PIN, e.g. PIN 4821.",
    );
    expect(await sms("sim-1", "pin   4821")).toMatch(/PIN is set/);

    const iouId = await relayIOU("50000", customerRef);
    const req = await post("/gateway/iou-requests", { iouId });
    expect(req.status).toBe(200);
    const refCode: string = req.json.refCode;
    expect(refCode).toMatch(/^SC[1-9][0-9]{3}$/);
    expect(await lastIn("sim-1")).toBe(
      `NixCredo: Mma Dineo's Spaza (synthetic) records R500.00 on credit, ref ${refCode}. Reply ACCEPT ${refCode} <PIN> or REJECT ${refCode} <PIN>.`,
    );
    expect((await get(`/gateway/requests?id=${iouId}`)).json).toMatchObject({ refCode, kind: "iou", state: "sms_sent" });

    const reply = await sms("sim-1", ` accept ${refCode.toLowerCase()}  4821 `);
    expect(reply).toBe(`Thank you. IOU ${refCode} for R500.00 is recorded.`);
    expect(await lastIn("sim-1")).toBe(reply);

    const status = (await get(`/gateway/requests?id=${iouId}`)).json;
    expect(status).toMatchObject({ refCode, kind: "iou", state: "recorded" });
    expect(typeof status.updatedAt).toBe("number");
    expect((await chainIOU(iouId)).status).toBe(2); // Active

    const line = attestations().find((a) => a.action === "acknowledgeIOU" && a.message.iouId === iouId);
    expect(line).toBeDefined();
    expect(line!.message).toMatchObject({ iouId, amountCents: "50000", ackType: "1" });
    expect(line!.signer).toBe(privateKeyToAccount(world.gatewayKey).address);
    expect(line!.signature).toMatch(/^0x[0-9a-f]{130}$/);
  });
});

// ------------------------------------------------------------------ 4. repayments

describe("4. repayments", () => {
  it("R200 → Still owed R300.00 → YES; R400 is OVERPAYMENT (room 30000); R300 → YES → Settled", async () => {
    const { iouId, refCode } = await activeIOU("50000");

    const r200 = await relayRepayment(iouId, "20000");
    expect(r200.json.status).toBe("verified");
    const req = await post("/gateway/repayment-requests", { repaymentId: r200.repaymentId });
    const code: string = req.json.refCode;
    expect(code).toMatch(/^[1-9][0-9]{3}$/);
    expect(await lastIn("sim-1")).toBe(
      `NixCredo: Mma Dineo's Spaza (synthetic) says you paid R200.00 cash on ${refCode}, ref ${code}. Still owed after this: R300.00. Reply YES ${code} <PIN> or NO ${code} <PIN>.`,
    );
    expect(await sms("sim-1", `YES ${code} ${PIN}`)).toMatch(/is recorded\. Still owed: R300\.00\.$/);
    expect(await outstanding(iouId)).toBe(30000n);
    expect((await get(`/gateway/requests?id=${r200.repaymentId}`)).json).toMatchObject({ kind: "repayment", state: "recorded" });

    const r400 = await relayRepayment(iouId, "40000");
    expect(r400.status).toBe(422);
    expect(r400.json).toEqual({ ok: false, code: "OVERPAYMENT", message: "Amount is more than what is still owed.", detail: { roomCents: "30000" } });

    const r300 = await relayRepayment(iouId, "30000");
    expect(r300.json.status).toBe("verified");
    const code2: string = (await post("/gateway/repayment-requests", { repaymentId: r300.repaymentId })).json.refCode;
    expect(await lastIn("sim-1")).toContain("Still owed after this: R0.00.");
    await sms("sim-1", `yes ${code2} ${PIN}`);
    const iou = await chainIOU(iouId);
    expect(iou.status).toBe(3); // Settled
    expect(iou.repaidCents).toBe(50000n);
    expect(await lastIn("sim-1")).toBe(`NixCredo: ${refCode} is paid in full and closed.`);
  });
});

// ------------------------------------------------------------------ 5. declines

describe("5. declines", () => {
  it("REJECT makes the IOU Rejected", async () => {
    const customerRef = await customerOn("sim-2");
    const iouId = await relayIOU("50000", customerRef);
    const { refCode } = (await post("/gateway/iou-requests", { iouId })).json;
    expect(await sms("sim-2", `REJECT ${refCode} ${PIN}`)).toBe(`IOU ${refCode} is declined. Nothing is owed on it.`);
    expect((await chainIOU(iouId)).status).toBe(4); // Rejected
    expect((await get(`/gateway/requests?id=${iouId}`)).json).toMatchObject({ state: "recorded", answer: "reject" });
  });

  it("NO makes the repayment Rejected and the balance does not change", async () => {
    const { iouId } = await activeIOU("50000", "sim-2");
    const rep = await relayRepayment(iouId, "20000");
    const { refCode } = (await post("/gateway/repayment-requests", { repaymentId: rep.repaymentId })).json;
    expect(await sms("sim-2", `NO ${refCode} ${PIN}`)).toMatch(/is declined/);
    const stored = (await world.publicClient.readContract({
      address: world.config.contractAddress,
      abi: world.abi,
      functionName: "getRepayment",
      args: [rep.repaymentId],
    })) as { status: number };
    expect(stored.status).toBe(3); // Rejected
    expect(await outstanding(iouId)).toBe(50000n);
  });
});

// ------------------------------------------------------------------ 6. PIN rules

describe("6. PIN rules", () => {
  it("3 wrong PINs lock the record for good", async () => {
    const customerRef = await customerOn("sim-1");
    const iouId = await relayIOU("50000", customerRef);
    const { refCode } = (await post("/gateway/iou-requests", { iouId })).json;
    expect(await sms("sim-1", `ACCEPT ${refCode} 1111`)).toBe("Wrong PIN. 2 tries left.");
    expect(await sms("sim-1", `ACCEPT ${refCode} 2222`)).toBe("Wrong PIN. 1 try left.");
    expect(await sms("sim-1", `ACCEPT ${refCode} 3333`)).toBe(LOCKED_RECORD);
    expect((await get(`/gateway/requests?id=${iouId}`)).json.state).toBe("locked");
    expect(await sms("sim-1", `ACCEPT ${refCode} ${PIN}`)).toBe(LOCKED_RECORD);
    expect((await chainIOU(iouId)).status).toBe(1); // still Pending
  });

  it("a reply from sim-2 to sim-1's code is not for this phone and counts no attempt", async () => {
    await customerOn("sim-2");
    const customerRef = await customerOn("sim-1");
    const iouId = await relayIOU("50000", customerRef);
    const { refCode } = (await post("/gateway/iou-requests", { iouId })).json;
    for (let i = 0; i < 4; i++) {
      expect(await sms("sim-2", `ACCEPT ${refCode} 9999`)).toBe("This reference is not for this phone.");
    }
    expect((await get(`/gateway/requests?id=${iouId}`)).json.state).toBe("sms_sent");
    expect(await sms("sim-1", `ACCEPT ${refCode} 1111`)).toBe("Wrong PIN. 2 tries left."); // first counted attempt
    expect(await sms("sim-1", `ACCEPT ${refCode} ${PIN}`)).toMatch(/is recorded\.$/);
  });

  it("a reply to an answered code is already answered", async () => {
    const { refCode } = await activeIOU("50000");
    expect(await sms("sim-1", `ACCEPT ${refCode} ${PIN}`)).toBe("This reference is already answered.");
    expect(await sms("sim-1", `REJECT ${refCode} ${PIN}`)).toBe("This reference is already answered.");
  });

  it("only simulated phones are accepted", async () => {
    expect((await post("/gateway/customers", { customerRef: id32(), phoneId: "+27821234567" })).status).toBe(400);
    expect((await post("/gateway/sms/inbound", { phoneId: "+27821234567", body: "PIN 1234" })).status).toBe(400);
    expect((await get("/gateway/inbox/sim-9")).status).toBe(404);
  });

  it("PINs are stored only as a salted scrypt", async () => {
    const state = JSON.parse(readFileSync(path.join(svc.dataDir, "gateway.json"), "utf8"));
    const customers = Object.values(state.customers) as { pin: { salt: string; hash: string } | null }[];
    expect(customers.length).toBeGreaterThan(0);
    for (const c of customers) {
      expect(c.pin).not.toBeNull();
      expect(c.pin!.salt).toMatch(/^[0-9a-f]{32}$/);
      expect(c.pin!.hash).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(existsSync(path.join(svc.dataDir, "attestations.jsonl"))).toBe(true);
  });

  it("no SMS uses a banned word (interface §7)", async () => {
    const banned = /wallet|gas|avax|address|hash|transaction|block|token|crypto|private key|seed|0x/i;
    for (const phone of ["sim-1", "sim-2"]) {
      for (const m of await inbox(phone)) if (m.direction === "in") expect(m.body).not.toMatch(banned);
    }
  });
});

// ------------------------------------------------------------------ 7. health

describe("7. /health", () => {
  it("has the interface §4 shape", async () => {
    const h = await get("/health");
    expect(h.status).toBe(200);
    expect(h.json).toEqual({ ok: true, chainId: 31337, contractAddress: world.config.contractAddress, relayerFunded: true });
  });
});

// ------------------------------------------------------------------ 8. review fixes

describe("8. review fixes", () => {
  it("test_relink_refused_while_request_open", async () => {
    const customerRef = await customerOn("sim-1");
    const iouId = await relayIOU("50000", customerRef);
    const { refCode } = (await post("/gateway/iou-requests", { iouId })).json;

    const relink = await post("/gateway/customers", { customerRef, phoneId: "sim-2" });
    expect(relink.status).toBe(409);
    expect(relink.json).toEqual({ ok: false, code: "WRONG_STATE", message: "This customer has a request waiting for an answer." });

    // The link and the PIN are unchanged: sim-1 can still answer.
    expect(await sms("sim-1", `ACCEPT ${refCode} ${PIN}`)).toMatch(/is recorded\.$/);
  });

  it("test_request_stays_bound_to_original_phone", async () => {
    const customerRef = await customerOn("sim-1");
    const iouId = await relayIOU("50000", customerRef);
    const { refCode } = (await post("/gateway/iou-requests", { iouId })).json;
    for (const wrong of ["1111", "2222", "3333"]) await sms("sim-1", `ACCEPT ${refCode} ${wrong}`);
    expect((await get(`/gateway/requests?id=${iouId}`)).json.state).toBe("locked");

    // Nothing is open any more, so the relink is allowed; the customer sets a PIN on sim-2.
    expect((await post("/gateway/customers", { customerRef, phoneId: "sim-2" })).status).toBe(200);
    await sms("sim-2", "PIN 5555");

    // The old code was sent to sim-1 and stays bound to it.
    expect(await sms("sim-2", `ACCEPT ${refCode} 5555`)).toBe("This reference is not for this phone.");
    expect((await chainIOU(iouId)).status).toBe(1);

    // A new record after the relink goes to sim-2 and works only there.
    const fresh = (await post("/gateway/iou-requests", { iouId: await relayIOU("50000", customerRef) })).json.refCode as string;
    expect(await sms("sim-1", `ACCEPT ${fresh} ${PIN}`)).toBe("This reference is not for this phone.");
    expect(await sms("sim-2", `ACCEPT ${fresh} 5555`)).toMatch(/is recorded\.$/);
  });

  it("test_reply_marked_recorded_when_chain_already_has_it", async () => {
    // Seam for "the gateway's relay mined but timed out": its signed message reaches the chain
    // before the gateway relays, so the gateway's own relay is refused with WRONG_STATE.
    const gatewaySigner = privateKeyToAccount(world.gatewayKey);
    const customerRef = await customerOn("sim-1");
    const iouId = await relayIOU("50000", customerRef);
    const { refCode } = (await post("/gateway/iou-requests", { iouId })).json;
    const ack = await signed(world, gatewaySigner, "Acknowledgement", { iouId, amountCents: "50000", ackType: "1", respondedAt: String(nowSec()) });
    expect((await post("/relay", { action: "acknowledgeIOU", ...ack })).json.status).toBe("verified");

    expect(await sms("sim-1", `ACCEPT ${refCode} ${PIN}`)).toBe(`Thank you. IOU ${refCode} for R500.00 is recorded.`);
    expect((await get(`/gateway/requests?id=${iouId}`)).json).toMatchObject({ state: "recorded" });

    // Same for the final repayment: recorded, the normal reply, and the Settled SMS.
    const rep = await relayRepayment(iouId, "50000");
    const code = (await post("/gateway/repayment-requests", { repaymentId: rep.repaymentId })).json.refCode as string;
    const conf = await signed(world, gatewaySigner, "RepaymentConfirmation", {
      repaymentId: rep.repaymentId, iouId, amountCents: "50000", ackType: "1", respondedAt: String(nowSec()),
    });
    expect((await post("/relay", { action: "confirmRepayment", ...conf })).json.status).toBe("verified");

    expect(await sms("sim-1", `YES ${code} ${PIN}`)).toBe(`Thank you. Payment ${code} of R500.00 on ${refCode} is recorded. Still owed: R0.00.`);
    expect((await get(`/gateway/requests?id=${rep.repaymentId}`)).json).toMatchObject({ state: "recorded" });
    expect(await lastIn("sim-1")).toBe(`NixCredo: ${refCode} is paid in full and closed.`);
  });

  it("test_inbound_pin_is_masked_in_inbox_and_state", async () => {
    const customerRef = await customerOn("sim-1"); // sends "PIN 4821"
    const iouId = await relayIOU("50000", customerRef);
    const { refCode } = (await post("/gateway/iou-requests", { iouId })).json;
    await sms("sim-1", ` accept  ${refCode} ${PIN} `);
    await sms("sim-1", "hello 4821"); // not a command: stored as it is

    const sent = (await inbox("sim-1")).filter((m) => m.direction === "out").map((m) => m.body);
    expect(sent).toContain("PIN ****");
    expect(sent).toContain(` accept  ${refCode} **** `);
    const state = JSON.parse(readFileSync(path.join(svc.dataDir, "gateway.json"), "utf8"));
    const stored = Object.values(state.inboxes as Record<string, { direction: string; body: string }[]>)
      .flat()
      .filter((m) => m.direction === "out")
      .map((m) => m.body);
    // Every message a phone sent (inbox response and gateway.json), across all tests, has no PIN in it.
    for (const body of [...sent, ...stored].filter((b) => b !== "hello 4821")) expect(body).not.toContain(PIN);
    expect(stored).toContain("hello 4821");
  });

  it("test_lock_reissue_cycle_cannot_reset_attempts", async () => {
    const customerRef = await customerOn("sim-1");
    const iouId = await relayIOU("50000", customerRef);
    const { refCode } = (await post("/gateway/iou-requests", { iouId })).json;
    const signedBefore = attestations().length;
    for (const wrong of ["1111", "2222"]) await sms("sim-1", `ACCEPT ${refCode} ${wrong}`);
    expect(await sms("sim-1", `ACCEPT ${refCode} 3333`)).toBe(LOCKED_RECORD);

    for (let cycle = 0; cycle < 3; cycle++) {
      // Reissuing never gives a fresh budget: no new code, the record stays locked.
      const again = await post("/gateway/iou-requests", { iouId });
      expect(again.status).toBe(409);
      expect(again.json).toEqual({ ok: false, code: "WRONG_STATE", message: "Too many wrong PINs on this record. Cancel it and record it again." });
      // The 4th+ guess, even the right PIN, is refused before any PIN check.
      expect(await sms("sim-1", `ACCEPT ${refCode} ${cycle === 2 ? PIN : "4444"}`)).toBe(LOCKED_RECORD);
    }
    expect((await get(`/gateway/requests?id=${iouId}`)).json).toMatchObject({ refCode, state: "locked" });
    expect(attestations().length).toBe(signedBefore); // nothing signed
    expect((await chainIOU(iouId)).status).toBe(1); // nothing relayed
  });

  it("test_customer_wide_wrong_pin_cap", async () => {
    const customerRef = await customerOn("sim-1");
    const codes: { iouId: Hex; refCode: string }[] = [];
    for (let i = 0; i < 4; i++) {
      const iouId = await relayIOU("10000", customerRef);
      codes.push({ iouId, refCode: (await post("/gateway/iou-requests", { iouId })).json.refCode });
    }
    // 2 wrong PINs on each of 3 records = 6 for this customer; no record reaches its own 3.
    expect(await sms("sim-1", `ACCEPT ${codes[0]!.refCode} 1111`)).toBe("Wrong PIN. 2 tries left.");
    expect(await sms("sim-1", `ACCEPT ${codes[0]!.refCode} 1112`)).toBe("Wrong PIN. 1 try left.");
    expect(await sms("sim-1", `ACCEPT ${codes[1]!.refCode} 1113`)).toBe("Wrong PIN. 2 tries left.");
    expect(await sms("sim-1", `ACCEPT ${codes[1]!.refCode} 1114`)).toBe("Wrong PIN. 1 try left.");
    expect(await sms("sim-1", `ACCEPT ${codes[2]!.refCode} 1115`)).toBe("Wrong PIN. 1 try left."); // 1 left for the customer
    expect(await sms("sim-1", `ACCEPT ${codes[2]!.refCode} 1116`)).toBe(LOCKED_CUSTOMER);

    // The PIN is disabled: even the right PIN on an untouched record is refused, and nothing is signed.
    const signedBefore = attestations().length;
    expect(await sms("sim-1", `ACCEPT ${codes[3]!.refCode} ${PIN}`)).toBe(LOCKED_CUSTOMER);
    expect(await sms("sim-1", `ACCEPT ${codes[2]!.refCode} ${PIN}`)).toBe(LOCKED_CUSTOMER);
    expect(attestations().length).toBe(signedBefore);
    expect((await chainIOU(codes[3]!.iouId)).status).toBe(1);

    // The merchant adds the customer again: welcome SMS, a new PIN, and answers work.
    expect((await post("/gateway/customers", { customerRef, phoneId: "sim-1" })).json).toEqual({ ok: true });
    expect(await lastIn("sim-1")).toMatch(/added you as a credit customer/);
    expect(await sms("sim-1", "PIN 7777")).toMatch(/PIN is set/);
    expect(await sms("sim-1", `ACCEPT ${codes[3]!.refCode} 7777`)).toMatch(/is recorded\.$/);
  });

  it("test_duplicate_with_different_field_is_duplicate_id", async () => {
    const s = await signed(world, world.merchant, "IOU", iouMessage(world, "50000", id32()));
    expect((await post("/relay", { action: "createIOU", ...s })).json.status).toBe("verified");
    const changes: Record<string, string> = {
      merchant: privateKeyToAccount(generatePrivateKey()).address,
      customerRef: id32(),
      customerKey: privateKeyToAccount(generatePrivateKey()).address,
      amountCents: "50001",
      detailsHash: id32(),
      createdAt: String(Number(s.message.createdAt) - 10),
    };
    for (const [field, value] of Object.entries(changes)) {
      const changed = await signed(world, world.merchant, "IOU", { ...s.message, [field]: value });
      const r = await post("/relay", { action: "createIOU", ...changed });
      expect(r.json.code, field).toBe("DUPLICATE_ID");
    }
    const upper = { ...s.message, merchant: s.message.merchant!.toLowerCase(), customerRef: s.message.customerRef!.toUpperCase().replace("0X", "0x") };
    expect((await post("/relay", { action: "createIOU", message: upper, signature: s.signature })).json).toEqual({ ok: true, status: "already_recorded" });

    const { iouId } = await activeIOU("50000");
    const repaymentId = id32();
    const rep = await signed(world, world.merchant, "Repayment", { repaymentId, iouId, amountCents: "10000", receivedAt: String(nowSec()) });
    expect((await post("/relay", { action: "proposeRepayment", ...rep })).json.status).toBe("verified");
    const repChanges: Record<string, string> = {
      iouId: id32(),
      amountCents: "10001",
      receivedAt: String(Number(rep.message.receivedAt) - 10),
    };
    for (const [field, value] of Object.entries(repChanges)) {
      const changed = await signed(world, world.merchant, "Repayment", { ...rep.message, [field]: value });
      const r = await post("/relay", { action: "proposeRepayment", ...changed });
      expect(r.json.code, field).toBe("DUPLICATE_ID");
    }
    expect((await post("/relay", { action: "proposeRepayment", ...rep })).json).toEqual({ ok: true, status: "already_recorded" });
  });
});
