import { describe, expect, it } from "vitest";
import {
  createGatewayClient,
  GatewayRefused,
  GatewayUnavailable,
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
  return (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
}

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

describe("createGatewayClient", () => {
  it("reads phones and an inbox from the gateway routes", async () => {
    const calls: Call[] = [];
    const phones = [{ phoneId: "sim-1", label: "Phone A (synthetic)" }];
    expect(
      await createGatewayClient(
        "http://gw/",
        fakeFetch(200, { phones }, calls),
      ).phones(),
    ).toEqual(phones);
    const messages = [{ id: "m1", direction: "in", body: "x", at: 1 }];
    expect(
      await createGatewayClient(
        "http://gw",
        fakeFetch(200, { messages }, calls),
      ).inbox("sim-1"),
    ).toEqual(messages);
    expect(calls.map((c) => c.url)).toEqual([
      "http://gw/gateway/phones",
      "http://gw/gateway/inbox/sim-1",
    ]);
  });
  it("posts a reply as JSON and returns the gateway's reply text", async () => {
    const calls: Call[] = [];
    const c = createGatewayClient(
      "http://gw",
      fakeFetch(200, { ok: true, reply: "Thank you." }, calls),
    );
    expect(await c.send("sim-2", "ACCEPT SC1042 4821")).toBe("Thank you.");
    expect(calls[0].url).toBe("http://gw/gateway/sms/inbound");
    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      phoneId: "sim-2",
      body: "ACCEPT SC1042 4821",
    });
  });
  it("reads a request state by id", async () => {
    const calls: Call[] = [];
    const body = {
      refCode: "SC1042",
      kind: "iou",
      state: "recorded",
      updatedAt: 1,
    };
    expect(
      await createGatewayClient(
        "http://gw",
        fakeFetch(200, body, calls),
      ).request("0xab"),
    ).toEqual(body);
    expect(calls[0].url).toBe("http://gw/gateway/requests?id=0xab");
  });
  it("turns a refusal into GatewayRefused with the gateway's message", async () => {
    const c = createGatewayClient(
      "http://gw",
      fakeFetch(400, {
        ok: false,
        code: "INVALID_REQUEST",
        message: '"body" must be an SMS text of 1 to 160 characters.',
      }),
    );
    const err = await c.send("sim-1", "x").catch((e) => e);
    expect(err).toBeInstanceOf(GatewayRefused);
    expect(err.code).toBe("INVALID_REQUEST");
    expect(err.message).toContain("160 characters");
  });
  it("reports an unreachable or malformed service as GatewayUnavailable", async () => {
    const down = (async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    await expect(
      createGatewayClient("http://gw", down).phones(),
    ).rejects.toBeInstanceOf(GatewayUnavailable);
    await expect(
      createGatewayClient("http://gw", fakeFetch(200, { nope: 1 })).inbox(
        "sim-1",
      ),
    ).rejects.toBeInstanceOf(GatewayUnavailable);
    await expect(
      createGatewayClient("http://gw", fakeFetch(502, "Bad Gateway")).phones(),
    ).rejects.toBeInstanceOf(GatewayUnavailable);
  });
  it("lets an aborted poll stay an abort", async () => {
    const aborting = (async () => {
      throw new DOMException("aborted", "AbortError");
    }) as unknown as typeof fetch;
    const err = await createGatewayClient("http://gw", aborting)
      .inbox("sim-1")
      .catch((e) => e);
    expect(err.name).toBe("AbortError");
  });
});
