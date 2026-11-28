import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { MessageSquare, Send, WifiOff } from "lucide-react";
import { config } from "./config";
import { ServiceError } from "./api";
import {
  gateway,
  latestQuickReplies,
  type GatewayClient,
  type Phone,
  type SmsMessage,
} from "./gatewayClient";
import "./phone.css";

const POLL_MS = 2000;
const PHONE_KEY = "nixcredo-phone";
const MAX_SMS = 160;

function remembered(): string | null {
  try {
    return localStorage.getItem(PHONE_KEY);
  } catch {
    return null;
  }
}
function remember(phoneId: string) {
  try {
    localStorage.setItem(PHONE_KEY, phoneId);
  } catch {
    /* Storage can be disabled; the choice then lasts for this visit. */
  }
}
const time = (at: number) =>
  new Date(at * 1000).toLocaleTimeString("en-ZA", {
    hour: "2-digit",
    minute: "2-digit",
  });

/** Runs `tick` every POLL_MS while the tab is visible, never two at once. The signal marks a
 * result as stale (phone changed or page left) so it is dropped. */
function usePoll(
  tick: (signal: AbortSignal) => Promise<void>,
  enabled: boolean,
): () => void {
  const now = useRef<() => void>(() => {});
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let busy = false;
    let again = false;
    const controller = new AbortController();
    const run = async () => {
      if (stopped || document.hidden) return;
      if (busy) {
        again = true;
        return;
      }
      busy = true;
      try {
        await tick(controller.signal);
      } finally {
        busy = false;
        if (again && !stopped) {
          again = false;
          void run();
        }
      }
    };
    now.current = () => void run();
    void run();
    const timer = setInterval(run, POLL_MS);
    const onVisible = () => {
      if (!document.hidden) void run();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      now.current = () => {};
    };
  }, [tick, enabled]);
  return useCallback(() => now.current(), []);
}

export function PhonePage({ client = gateway }: { client?: GatewayClient }) {
  const [phones, setPhones] = useState<Phone[] | null>(null);
  const [phoneId, setPhoneId] = useState<string | null>(null);
  const [messages, setMessages] = useState<SmsMessage[] | null>(null);
  const [down, setDown] = useState(false);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [announce, setAnnounce] = useState("");
  const seen = useRef<Set<string> | null>(null);
  const thread = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const loadPhones = useCallback(
    async (signal: AbortSignal) => {
      try {
        const list = await client.phones();
        if (signal.aborted) return;
        setPhones(list);
        setDown(false);
        const saved = remembered();
        setPhoneId(
          (cur) =>
            cur ??
            (list.some((p) => p.phoneId === saved)
              ? saved
              : list[0]?.phoneId) ??
            null,
        );
      } catch {
        if (!signal.aborted) setDown(true);
      }
    },
    [client],
  );
  usePoll(loadPhones, phones === null);

  const loadInbox = useCallback(
    async (signal: AbortSignal) => {
      if (!phoneId) return;
      try {
        const list = await client.inbox(phoneId);
        if (signal.aborted) return;
        setDown(false);
        if (seen.current) {
          const fresh = list.filter(
            (m) => m.direction === "in" && !seen.current!.has(m.id),
          );
          if (fresh.length)
            setAnnounce(`New SMS: ${fresh[fresh.length - 1].body}`);
        }
        seen.current = new Set(list.map((m) => m.id));
        setMessages((old) =>
          old &&
          old.length === list.length &&
          old[old.length - 1]?.id === list[list.length - 1]?.id
            ? old
            : list,
        );
      } catch {
        if (!signal.aborted) setDown(true);
      }
    },
    [client, phoneId],
  );
  const refreshInbox = usePoll(loadInbox, phoneId !== null);

  useEffect(() => {
    const el = thread.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function choose(id: string) {
    if (id === phoneId) return;
    remember(id);
    seen.current = null;
    setMessages(null);
    setSendError("");
    setAnnounce("");
    setPhoneId(id);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = text.trim();
    if (!phoneId || !body || sending) return;
    // The reply may hold the PIN: clear it from the box at once and keep no copy.
    setText("");
    setSending(true);
    setSendError("");
    try {
      // The gateway's reply lands in the inbox; the refresh below shows and announces it.
      await client.send(phoneId, body);
    } catch (err) {
      setSendError(
        err instanceof ServiceError && err.code !== "NETWORK"
          ? `Not sent. ${err.message}`
          : "Not sent. The SMS service is not answering. Type the reply again in a moment.",
      );
    } finally {
      setSending(false);
      refreshInbox();
    }
  }

  function pick(prefix: string) {
    setText(prefix);
    requestAnimationFrame(() => {
      const el = input.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(prefix.length, prefix.length);
    });
  }

  const phone = phones?.find((p) => p.phoneId === phoneId);
  const chips = messages ? latestQuickReplies(messages) : [];

  return (
    <section className="sms-page">
      <div className="sms-intro">
        <p className="eyebrow">SYNTHETIC PHONES</p>
        <h1 id="page-title" tabIndex={-1}>
          SMS simulator<span className="brand-dot">.</span>
        </h1>
        <p>
          This screen plays the customer's basic phone. Messages here are
          simulated: no real SMS is sent and no real numbers are used.
        </p>
      </div>

      {down && (
        <div className="notice" role="alert">
          <WifiOff size={18} />
          <div>
            <strong>The SMS service is not answering</strong>
            <p>
              Start the backend at {config.backendUrl}. This page reconnects on
              its own every 2 seconds.
            </p>
          </div>
        </div>
      )}

      {phones && phones.length > 0 && (
        <fieldset className="sms-picker">
          <legend>Choose a phone</legend>
          {phones.map((p) => (
            <label key={p.phoneId}>
              <input
                type="radio"
                name="phone"
                value={p.phoneId}
                checked={p.phoneId === phoneId}
                onChange={() => choose(p.phoneId)}
              />
              <span>{p.label}</span>
            </label>
          ))}
        </fieldset>
      )}

      <div className="handset">
        <div className="handset-screen">
          <div className="handset-bar">
            <span>{phone?.label ?? "No phone chosen"}</span>
            <span className="handset-tag">SIMULATED</span>
          </div>
          <div className="handset-title">
            <MessageSquare size={14} aria-hidden="true" />
            Messages
          </div>

          {!phones && !down && <p className="handset-state">Loading phones…</p>}
          {!phones && down && (
            <p className="handset-state">
              No phones yet. They appear when the SMS service answers.
            </p>
          )}
          {phones && phoneId && !messages && !down && (
            <p className="handset-state">Opening messages…</p>
          )}
          {messages && messages.length === 0 && (
            <div className="handset-state">
              <strong>No messages on {phone?.label ?? "this phone"}</strong>
              <p>
                Add a customer with this phone in the credit book. The welcome
                SMS arrives here.
              </p>
            </div>
          )}
          {messages && messages.length > 0 && (
            <ol
              ref={thread}
              className="sms-thread"
              aria-label={`Messages on ${phone?.label}`}
            >
              {messages.map((m) => (
                <li key={m.id} className={`sms sms-${m.direction}`}>
                  <span className="sr-only">
                    {m.direction === "in" ? "Received" : "Sent"}:{" "}
                  </span>
                  <p>{m.body}</p>
                  <time dateTime={new Date(m.at * 1000).toISOString()}>
                    {time(m.at)}
                  </time>
                </li>
              ))}
            </ol>
          )}

          <form className="sms-compose" onSubmit={submit}>
            {chips.length > 0 && (
              <div className="sms-chips">
                <p id="chip-hint">Pick a reply, then type your 4-digit PIN.</p>
                <div>
                  {chips.map((c) => (
                    <button
                      type="button"
                      key={c.label}
                      onClick={() => pick(c.prefix)}
                      aria-describedby="chip-hint"
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <label htmlFor="sms-reply" className="sr-only">
              Reply
            </label>
            <div className="sms-row">
              <input
                id="sms-reply"
                ref={input}
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={MAX_SMS}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                inputMode="text"
                placeholder={phoneId ? "Type a reply" : "Choose a phone first"}
                disabled={!phoneId}
                aria-describedby="sms-count"
              />
              <button
                className="sms-send"
                type="submit"
                disabled={!phoneId || !text.trim() || sending}
                aria-label="Send reply"
              >
                <Send size={18} aria-hidden="true" />
              </button>
            </div>
            <p id="sms-count" className="sms-meta">
              {sending ? "Sending…" : `${text.length}/${MAX_SMS}`}
            </p>
            {sendError && (
              <p className="sms-error" role="alert">
                {sendError}
              </p>
            )}
          </form>
        </div>
      </div>
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {announce}
      </p>
    </section>
  );
}
