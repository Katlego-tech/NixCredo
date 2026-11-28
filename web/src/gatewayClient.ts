// Client for the SMS simulator gateway (shared/interface.md §5). Phones are simulated; no real numbers.
export interface Phone {
  phoneId: string;
  label: string;
}
export interface SmsMessage {
  id: string;
  /** Seen from the phone: "in" = received by the phone, "out" = sent by it. */
  direction: "in" | "out";
  body: string;
  /** Gateway clock, seconds. */
  at: number;
}
export type RequestState =
  "sms_sent" | "accepted" | "rejected" | "recorded" | "locked" | "failed";
export interface RequestStatus {
  refCode: string;
  kind: "iou" | "repayment";
  state: RequestState;
  updatedAt: number;
  code?: string;
}

/** The gateway could not be reached, or answered with something that is not its API. */
export class GatewayUnavailable extends Error {
  constructor() {
    super("The SMS service is not answering.");
  }
}
/** The gateway answered and refused the call (e.g. a reply longer than 160 characters). */
export class GatewayRefused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function createGatewayClient(
  baseUrl: string,
  fetchImpl: typeof fetch = (...a) => fetch(...a),
) {
  const base = baseUrl.replace(/\/+$/, "");
  async function call<T>(
    path: string,
    init: RequestInit = {},
    check: (j: Record<string, unknown>) => boolean,
  ): Promise<T> {
    let res: Response;
    let json: unknown;
    try {
      res = await fetchImpl(base + path, init);
      json = await res.json();
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") throw e;
      throw new GatewayUnavailable();
    }
    const j = (json ?? {}) as Record<string, unknown>;
    if (!res.ok) {
      if (typeof j.code === "string" && typeof j.message === "string")
        throw new GatewayRefused(res.status, j.code, j.message);
      throw new GatewayUnavailable();
    }
    if (!check(j)) throw new GatewayUnavailable();
    return j as T;
  }
  return {
    async phones(signal?: AbortSignal): Promise<Phone[]> {
      const r = await call<{ phones: Phone[] }>(
        "/gateway/phones",
        { signal },
        (j) => Array.isArray(j.phones),
      );
      return r.phones;
    },
    async inbox(phoneId: string, signal?: AbortSignal): Promise<SmsMessage[]> {
      const r = await call<{ messages: SmsMessage[] }>(
        `/gateway/inbox/${encodeURIComponent(phoneId)}`,
        { signal },
        (j) => Array.isArray(j.messages),
      );
      return r.messages;
    },
    /** Sends an SMS from the simulated phone; resolves to the gateway's reply text. */
    async send(phoneId: string, body: string): Promise<string> {
      const r = await call<{ ok: true; reply: string }>(
        "/gateway/sms/inbound",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ phoneId, body }),
        },
        (j) => j.ok === true && typeof j.reply === "string",
      );
      return r.reply;
    },
    async request(id: string, signal?: AbortSignal): Promise<RequestStatus> {
      return call<RequestStatus>(
        `/gateway/requests?id=${encodeURIComponent(id)}`,
        { signal },
        (j) => typeof j.state === "string",
      );
    },
  };
}
export type GatewayClient = ReturnType<typeof createGatewayClient>;

export interface QuickReply {
  /** Button text, e.g. "ACCEPT SC1042". */
  label: string;
  /** What goes in the reply box; the customer then types the PIN. */
  prefix: string;
}

const ASKS = [
  /Reply (ACCEPT) (SC\d{4}) <PIN> or (REJECT) \2 <PIN>\./i,
  /Reply (YES) (\d{4}) <PIN> or (NO) \2 <PIN>\./i,
];

/** Quick-reply chips for an SMS that asks for ACCEPT/REJECT or YES/NO with a ref; [] otherwise. */
export function quickReplies(body: string): QuickReply[] {
  for (const re of ASKS) {
    const m = re.exec(body);
    if (m) {
      const [, yes, ref, no] = m;
      return [yes, no].map((w) => {
        const label = `${w.toUpperCase()} ${ref.toUpperCase()}`;
        return { label, prefix: `${label} ` };
      });
    }
  }
  return [];
}

/** The chips to offer: only from the latest SMS the phone received. */
export function latestQuickReplies(messages: SmsMessage[]): QuickReply[] {
  for (let i = messages.length - 1; i >= 0; i--)
    if (messages[i].direction === "in") return quickReplies(messages[i].body);
  return [];
}
