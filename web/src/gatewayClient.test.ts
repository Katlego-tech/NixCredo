import { afterEach, describe, expect, it, vi } from "vitest";
import { ServiceError } from "./api";
import { config } from "./config";
import {
  gateway,
  latestQuickReplies,
  quickReplies,
  type SmsMessage,
} from "./gatewayClient";

// Texts exactly as backend/src/gateway.ts sends them (interface §5).
const IOU_SMS =
  "NixCredo: Mma Dineo's Spaza (synthetic) records R500.00 on credit, ref SC1042. Reply ACCEPT SC1042 <PIN> or REJECT SC1042 <PIN>.";
const REPAY_SMS =
  "NixCredo: Mma Dineo's Spaza (synthetic) says you paid R200.00 cash on SC1042, ref 8214. Still owed after this: R300.00. Reply YES 8214 <PIN> or NO 8214 <PIN>.";
const WELCOME_SMS =
  "NixCredo: Your shop added you as a credit customer. Reply PIN followed by 4 digits to set your PIN, e.g. PIN 4821.";

type Call = { url: string; init?: RequestInit };
function fakeFetch(status: number, body: unknown, calls: Call[] = []) {
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(
      typeof body === "string" ? body : JSON.stringify(body),
      {
        status,
      },
    );
  });
  return calls;
}
afterEach(() => {
  vi.unstubAllGlobals();
});
const base = config.backendUrl;

describe("quickReplies", () => {
  it("offers ACCEPT and REJECT with the ref for an IOU SMS", () => {
    expect(quickReplies(IOU_SMS)).toEqual([
      { label: "ACCEPT SC1042", prefix: "ACCEPT SC1042 " },
      { label: "REJECT SC1042", prefix: "REJECT SC1042 " },
    ]);
  });
  it("offers YES and NO with the ref for a repayment SMS", () => {
    expect(quickReplies(REPAY_SMS).map((c) => c.prefix)).toEqual([
      "YES 8214 ",
      "NO 8214 ",
    ]);
  });
  it("never fills in a PIN", () => {
    for (const c of [...quickReplies(IOU_SMS), ...quickReplies(REPAY_SMS)])
      expect(c.prefix).not.toMatch(/\d{4} \d/);
  });
  it("offers nothing for the welcome, settled or reply texts", () => {
    expect(quickReplies(WELCOME_SMS)).toEqual([]);
    expect(
      quickReplies("NixCredo: SC1042 is paid in full and closed."),
    ).toEqual([]);
    expect(
      quickReplies("Thank you. IOU SC1042 for R500.00 is recorded."),
    ).toEqual([]);
  });
  it("uses only the latest SMS the phone received", () => {
    const m = (
      id: string,
      direction: "in" | "out",
      body: string,
    ): SmsMessage => ({
      id,
      direction,
      body,
      at: 1,
    });
    expect(latestQuickReplies([m("m1", "in", IOU_SMS)])).toHaveLength(2);
    // The phone's own (masked) reply does not hide the request it answers...
    expect(
      latestQuickReplies([
        m("m1", "in", IOU_SMS),
        m("m2", "out", "ACCEPT SC1042 ****"),
      ]),
    ).toHaveLength(2);
    // ...but the gateway's answer does.
    expect(
      latestQuickReplies([
        m("m1", "in", IOU_SMS),
        m("m2", "out", "ACCEPT SC1042 ****"),
        m("m3", "in", "Thank you. IOU SC1042 for R500.00 is recorded."),
      ]),
    ).toEqual([]);
    expect(latestQuickReplies([])).toEqual([]);
  });
});

describe("gateway client", () => {
  it("reads phones and an inbox from the gateway routes", async () => {
    const phones = [{ phoneId: "sim-1", label: "Phone A (synthetic)" }];
    const calls = fakeFetch(200, { phones });
    expect(await gateway.phones()).toEqual(phones);
    const messages = [{ id: "m1", direction: "in", body: "x", at: 1 }];
    fakeFetch(200, { messages }, calls);
    expect(await gateway.inbox("sim-1")).toEqual(messages);
    expect(calls.map((c) => c.url)).toEqual([
      `${base}/gateway/phones`,
      `${base}/gateway/inbox/sim-1`,
    ]);
    expect(calls[0].init?.method).toBe("GET");
  });
  it("posts a reply as JSON and returns the gateway's reply text", async () => {
    const calls = fakeFetch(200, { ok: true, reply: "Thank you." });
    expect(await gateway.send("sim-2", "ACCEPT SC1042 4821")).toBe(
      "Thank you.",
    );
    expect(calls[0].url).toBe(`${base}/gateway/sms/inbound`);
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      phoneId: "sim-2",
      body: "ACCEPT SC1042 4821",
    });
  });
  it("reads a request state by id", async () => {
    const body = {
      refCode: "SC1042",
      kind: "iou",
      state: "recorded",
      updatedAt: 1,
    };
    const calls = fakeFetch(200, body);
    expect(await gateway.request("0xab")).toEqual(body);
    expect(calls[0].url).toBe(`${base}/gateway/requests?id=0xab`);
  });
  it("turns a refusal into a ServiceError with the gateway's code", async () => {
    fakeFetch(400, {
      ok: false,
      code: "INVALID_REQUEST",
      message: '"body" must be an SMS text of 1 to 160 characters.',
    });
    const err = await gateway.send("sim-1", "x").catch((e) => e);
    expect(err).toBeInstanceOf(ServiceError);
    expect(err.code).toBe("INVALID_REQUEST");
  });
  it("reports an unreachable or malformed service as NETWORK", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    expect((await gateway.phones().catch((e) => e)).code).toBe("NETWORK");
    fakeFetch(200, { nope: 1 });
    expect((await gateway.inbox("sim-1").catch((e) => e)).code).toBe("NETWORK");
    fakeFetch(502, "Bad Gateway");
    expect((await gateway.phones().catch((e) => e)).code).toBe("NETWORK");
  });
});
