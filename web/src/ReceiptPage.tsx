import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleSlash,
  RefreshCw,
  SearchX,
} from "lucide-react";
import { config } from "./config";
import {
  fetchReceipt,
  fetchTechnicalEvents,
  type Receipt,
  type ReceiptResult,
  type TechnicalEvent,
  type Tone,
} from "./receipt";
import "./receipt.css";

type Load =
  | { state: "loading" }
  | { state: "error" }
  | { state: "done"; result: ReceiptResult };

const toneIcon: Record<Tone, typeof CircleCheck> = {
  ok: CircleCheck,
  wait: CircleDashed,
  stop: CircleSlash,
};

export function ReceiptPage() {
  const { iouId } = useParams();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoad({ state: "loading" });
    fetchReceipt(iouId)
      .then((result) => active && setLoad({ state: "done", result }))
      .catch(() => active && setLoad({ state: "error" }));
    return () => {
      active = false;
    };
  }, [iouId, attempt]);
  useEffect(() => {
    if (load.state === "done" && load.result.kind === "found")
      document.title = `Receipt ${load.result.receipt.amount} | NixCredo`;
  }, [load]);

  return (
    <section className="receipt-page">
      <Link className="back" to="/shop">
        <ArrowLeft size={18} />
        Back to credit book
      </Link>
      <p className="eyebrow">CREDIT RECEIPT</p>
      <h1 id="page-title" tabIndex={-1}>
        Check this credit<span className="brand-dot">.</span>
      </h1>
      <p className="receipt-lede">
        Read straight from the public Avalanche record. The shop cannot change
        what this page shows.
      </p>
      <div aria-live="polite">
        {load.state === "loading" && <Loading />}
        {load.state === "error" && (
          <Problem
            title="The public record could not be reached"
            text="Check your internet connection, then try again."
            onRetry={() => setAttempt((n) => n + 1)}
          />
        )}
        {load.state === "done" && load.result.kind === "not-found" && (
          <Problem
            title={
              load.result.reason === "malformed"
                ? "This receipt link is incomplete"
                : "No credit is on record for this link"
            }
            text={
              load.result.reason === "malformed"
                ? "Ask the shop to send the receipt link again, and open it exactly as sent."
                : "Ask the shop for the receipt link again. A credit only appears here once the shop has sent it."
            }
          />
        )}
        {load.state === "done" && load.result.kind === "found" && (
          <ReceiptSlip receipt={load.result.receipt} />
        )}
      </div>
    </section>
  );
}

function Loading() {
  return (
    <div className="slip slip-loading" role="status">
      <RefreshCw size={20} className="spin" aria-hidden />
      <p>Reading the public record…</p>
    </div>
  );
}

function Problem({
  title,
  text,
  onRetry,
}: {
  title: string;
  text: string;
  onRetry?: () => void;
}) {
  return (
    <div className="slip slip-problem" role="alert">
      <SearchX size={28} aria-hidden />
      <h2>{title}</h2>
      <p>{text}</p>
      {onRetry && (
        <button className="button primary" onClick={onRetry}>
          <RefreshCw size={17} />
          Try again
        </button>
      )}
    </div>
  );
}

function ReceiptSlip({ receipt }: { receipt: Receipt }) {
  const StatusIcon = toneIcon[receipt.tone];
  return (
    <article className="slip" aria-labelledby="slip-status">
      <div className="slip-head">
        <span className="slip-brand">
          NixCredo<span className="brand-dot">.</span>
        </span>
        <span id="slip-status" className={`stamp tone-${receipt.tone}`}>
          <StatusIcon size={16} aria-hidden />
          {receipt.status}
        </span>
      </div>

      <div className="slip-owed">
        <span>Still owed</span>
        <strong>{receipt.outstanding}</strong>
        <p>{receipt.summary}</p>
      </div>

      <dl className="slip-totals">
        <div>
          <dt>Credit given</dt>
          <dd>{receipt.amount}</dd>
        </div>
        <div>
          <dt>Repaid</dt>
          <dd>{receipt.repaid}</dd>
        </div>
        {receipt.waiting && (
          <div>
            <dt>Waiting for customer</dt>
            <dd>{receipt.waiting}</dd>
          </div>
        )}
        {receipt.closedDate && (
          <div>
            <dt>
              {receipt.status === "Paid in full"
                ? "Paid in full on"
                : "Closed on"}
            </dt>
            <dd className="slip-date">{receipt.closedDate}</dd>
          </div>
        )}
      </dl>

      <h2 className="slip-section">Entries</h2>
      <ol className="slip-entries">
        {receipt.entries.map((e) => {
          const Icon = toneIcon[e.tone];
          return (
            <li key={e.key} className={`tone-${e.tone}`}>
              <div className="entry-line">
                <span className="entry-title">{e.title}</span>
                <span className="entry-leader" aria-hidden />
                <span className="entry-amount">{e.amount}</span>
              </div>
              <time className="entry-date">{e.date}</time>
              <p className="entry-state">
                <Icon size={15} aria-hidden />
                {e.state}
              </p>
              <ul className="entry-signed">
                {e.signatures.map((s) => (
                  <li key={s}>{s}</li>
                ))}
              </ul>
            </li>
          );
        })}
      </ol>

      <TechnicalDetails receipt={receipt} />
    </article>
  );
}

const explorerTx = (hash: string) => `${config.explorerTxUrl}${hash}`;
const explorerAddress = (a: string) =>
  `${config.explorerTxUrl.replace(/tx\/?$/, "address/")}${a}`;

function TechnicalDetails({ receipt }: { receipt: Receipt }) {
  const [events, setEvents] = useState<
    | { state: "idle" | "loading" | "error" }
    | { state: "done"; list: TechnicalEvent[] }
  >({ state: "idle" });
  const lookUp = useCallback(() => {
    setEvents({ state: "loading" });
    fetchTechnicalEvents(receipt)
      .then((list) => setEvents({ state: "done", list }))
      .catch(() => setEvents({ state: "error" }));
  }, [receipt]);
  const r = receipt.record;
  const rows: [string, string, string?][] = [
    ["Receipt id (iouId)", receipt.iouId],
    [
      "Contract",
      config.contractAddress ?? "",
      config.contractAddress
        ? explorerAddress(config.contractAddress)
        : undefined,
    ],
    ["Merchant signer", r.merchant, explorerAddress(r.merchant)],
    ["Customer ref", r.customerRef],
    [
      "Details hash",
      /^0x0+$/.test(r.detailsHash)
        ? "None (no items note on record)"
        : r.detailsHash,
    ],
    ["Chain", `Avalanche Fuji (${config.chainId})`],
  ];
  if (r.customerKey !== "0x0000000000000000000000000000000000000000")
    rows.splice(4, 0, [
      "Customer key",
      r.customerKey,
      explorerAddress(r.customerKey),
    ]);
  return (
    <details
      className="slip-tech"
      onToggle={(e) => {
        if (
          (e.currentTarget as HTMLDetailsElement).open &&
          events.state === "idle"
        )
          lookUp();
      }}
    >
      <summary>
        <ChevronRight size={16} aria-hidden className="tech-chevron" />
        Technical details
      </summary>
      <dl>
        {rows.map(([k, v, href]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              {href ? (
                <a href={href} target="_blank" rel="noreferrer">
                  {v}
                </a>
              ) : (
                v
              )}
            </dd>
          </div>
        ))}
        {receipt.repayments.map((p, i) => (
          <div key={p.id}>
            <dt>Repayment {i + 1} id</dt>
            <dd>{p.id}</dd>
          </div>
        ))}
      </dl>
      <h3>Events on Fuji</h3>
      {events.state === "loading" && (
        <p role="status">Searching the event log…</p>
      )}
      {events.state === "error" && (
        <p>
          The event log could not be searched.{" "}
          <button className="tech-retry" onClick={lookUp}>
            Search again
          </button>
        </p>
      )}
      {events.state === "done" &&
        (events.list.length ? (
          <ul className="tech-events">
            {events.list.map((ev) => (
              <li key={`${ev.txHash}-${ev.name}`}>
                <span>{ev.name}</span>
                {ev.signer && <small>signer {ev.signer}</small>}
                <a
                  href={explorerTx(ev.txHash)}
                  target="_blank"
                  rel="noreferrer"
                >
                  {ev.txHash}
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p>No matching events were found near the recorded times.</p>
        ))}
    </details>
  );
}
