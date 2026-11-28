// SMS simulator gateway calls (shared/interface.md §5), built on api.ts `request`.
// Phones are simulated; no real numbers are sent or stored.
import { request, ServiceError } from "./api";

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

/** A reply that is not the gateway's shape is treated like an unreachable service. */
function shaped<T>(data: T, ok: boolean): T {
  if (!ok)
    throw new ServiceError(
      "NETWORK",
      "The service returned an unreadable reply.",
    );
  return data;
}

export const gateway = {
  async phones(): Promise<Phone[]> {
    const r = await request<{ phones?: Phone[] }>("/gateway/phones");
    return shaped(r.phones as Phone[], Array.isArray(r?.phones));
  },
  async inbox(phoneId: string): Promise<SmsMessage[]> {
    const r = await request<{ messages?: SmsMessage[] }>(
      `/gateway/inbox/${encodeURIComponent(phoneId)}`,
    );
    return shaped(r.messages as SmsMessage[], Array.isArray(r?.messages));
  },
  /** Sends an SMS from the simulated phone; resolves to the gateway's reply text. */
  async send(phoneId: string, body: string): Promise<string> {
    const r = await request<{ ok?: boolean; reply?: string }>(
      "/gateway/sms/inbound",
      { phoneId, body },
    );
    return shaped(r.reply as string, typeof r?.reply === "string");
  },
  async request(id: string): Promise<RequestStatus> {
    const r = await request<RequestStatus>(
      `/gateway/requests?id=${encodeURIComponent(id)}`,
    );
    return shaped(r, typeof r?.state === "string");
  },
};
export type GatewayClient = typeof gateway;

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
