import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Plus,
  Search,
  Users,
  BookOpen,
  ArrowUpRight,
  Pencil,
  CheckCircle2,
  X,
  RefreshCw,
} from "lucide-react";
import type { Hex } from "viem";
import { useBook } from "./useBook";
import { request } from "./api";
import { config } from "./config";
import { formatRand, parseRand, randomId } from "./money";
import {
  openBook,
  notifyBook,
  saveAgreement,
  saveRepayment,
  saveCancellation,
  type LocalAgreement,
  type QueueRecord,
  type Snapshot,
  type Customer,
  type RecordState,
} from "./book";
import { lockedReason } from "./sync";
function formError(error: unknown, fallback: string) {
  return error instanceof Error &&
    /^(Enter |This amount |More than |Wait for customer|Agreement saving)/.test(
      error.message,
    )
    ? error.message
    : fallback;
}
export function toast(message: string) {
  window.dispatchEvent(new CustomEvent("nixcredo-toast", { detail: message }));
}
export function stateFor(
  agreement: LocalAgreement,
  queue: QueueRecord[],
  snapshot?: Snapshot,
): RecordState {
  if (snapshot) {
    if (snapshot.status === 3) return "Paid in full";
    if (snapshot.status === 2) return "Verified on Avalanche";
    if (snapshot.status === 4) return "Declined by customer";
    if (snapshot.status === 5) return "Cancelled";
  }
  return (
    queue.find((r) => r.action === "createIOU" && r.iouId === agreement.iouId)
      ?.state || "Saved on this phone"
  );
}
// Only credit the customer has accepted on chain (Active) is owed.
// Saved, waiting, failed, declined or cancelled records are never counted.
export function outstanding(snapshot?: Snapshot) {
  return snapshot?.status === 2
    ? BigInt(snapshot.amountCents) - BigInt(snapshot.repaidCents)
    : 0n;
}
export const isOwed = (snapshot?: Snapshot) =>
  snapshot?.status === 2 || snapshot?.status === 3;
export function reference(iouId: string, queue: QueueRecord[]) {
  return (
    queue.find((r) => r.iouId === iouId && r.action === "createIOU")?.refCode ||
    "Reference pending"
  );
}
export const SHOP_LABEL_KEY = "nixcredo-shop-label";
function savedShopLabel() {
  try {
    return localStorage.getItem(SHOP_LABEL_KEY) || "";
  } catch {
    return "";
  }
}
export function Status({ state }: { state: string }) {
  return (
    <span
      className={`record-status ${state === "Verified on Avalanche" || state === "Paid in full" ? "success" : state === "Failed" || state === "Declined by customer" ? "danger" : ""}`}
    >
      <span />
      {state}
    </span>
  );
}
export function FormPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section className="form-page">
      <Link className="back" to="/shop">
        <ArrowLeft size={18} />
        Back to credit book
      </Link>
      <h1 id="page-title" tabIndex={-1}>
        {title}
      </h1>
      <p>{description}</p>
      {children}
    </section>
  );
}
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="action-modal"
      aria-labelledby={id}
      onClose={onClose}
    >
      <div className="section-heading">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close dialog"
          onClick={() => ref.current?.close()}
        >
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function BookError({ error }: { error: string }) {
  return error ? (
    <div role="alert" className="notice error">
      <p>{error}</p>
    </div>
  ) : null;
}
function Loading() {
  return (
    <div
      className="loading-lines"
      role="status"
      aria-label="Loading saved records"
    >
      <span />
      <span />
      <span />
    </div>
  );
}
export function Dashboard() {
  const book = useBook();
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<Customer>();
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState("");
  const snapshots = new Map(book.snapshots.map((s) => [s.iouId, s]));
  const total = book.agreements.reduce(
    (sum, a) => sum + outstanding(snapshots.get(a.iouId)),
    0n,
  );
  const repaid = book.snapshots.reduce(
    (sum, s) => sum + BigInt(s.repaidCents),
    0n,
  );
  const customers = book.customers.filter((c) =>
    c.nickname.toLocaleLowerCase().includes(query.toLocaleLowerCase().trim()),
  );
  async function rename(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const value = nickname.trim();
    if (!value) {
      setError("Enter a customer nickname.");
      return;
    }
    try {
      await (
        await openBook()
      ).put("customers", { ...editing, nickname: value });
      notifyBook();
      setEditing(undefined);
      toast("Nickname updated on this phone.");
    } catch {
      setError("Could not save the nickname on this phone.");
    }
  }
  return (
    <>
      <div className="page-heading">
        <div>
          <p className="eyebrow">THE EVERYDAY CREDIT BOOK</p>
          <h1 id="page-title" tabIndex={-1}>
            Your shop, at a glance<span className="brand-dot">.</span>
          </h1>
          <p>Keep track of credit. Stay close to your customers.</p>
        </div>
        <Link className="button primary" to="/shop/iou/new">
          <Plus size={18} />
          New agreement
        </Link>
      </div>
      <BookError error={book.error} />
      {book.loading ? (
        <Loading />
      ) : book.error ? null : (
        <>
          {" "}
          <section className="stats" aria-label="Shop totals">
            <div>
              <span>Outstanding credit</span>
              <strong>{formatRand(total)}</strong>
              <small>Amount still owed</small>
            </div>
            <div>
              <span>Confirmed repayments</span>
              <strong>{formatRand(repaid)}</strong>
              <small>Accepted by your customers</small>
            </div>
            <div>
              <span>Customers</span>
              <strong>{book.customers.length}</strong>
              <small>People in your credit book</small>
            </div>
          </section>
          <section className="records">
            <div className="section-heading">
              <div>
                <h2>Customers</h2>
                <p>A little credit. A lasting relationship.</p>
              </div>
              <Link className="button secondary" to="/shop/customers/new">
                <Plus size={17} />
                Add customer
              </Link>
            </div>
            <label className="search">
              <Search size={18} />
              <span className="sr-only">Search customers</span>
              <input
                placeholder="Search by nickname"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
            {customers.length === 0 ? (
              <div className="empty">
                <Users size={30} />
                <h3>
                  {query
                    ? "No matching customers"
                    : "Start with your first customer"}
                </h3>
                <p>
                  {query
                    ? "Try a different nickname."
                    : "Keep a local nickname and link a synthetic phone for customer confirmations."}
                </p>
                {!query && (
                  <Link className="text-link" to="/shop/customers/new">
                    Add a customer
                    <Plus size={16} />
                  </Link>
                )}
              </div>
            ) : (
              <table className="record-table">
                <caption className="sr-only">Customer balances</caption>
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Agreements</th>
                    <th>Outstanding</th>
                    <th>
                      <span className="sr-only">Manage customer</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((customer) => {
                    const agreements = book.agreements.filter(
                      (a) => a.customerRef === customer.customerRef,
                    );
                    const balance = agreements.reduce(
                      (sum, a) => sum + outstanding(snapshots.get(a.iouId)),
                      0n,
                    );
                    return (
                      <tr key={customer.customerRef}>
                        <td>
                          <strong>{customer.nickname}</strong>
                          <div className="customer-agreements">
                            {agreements.map((a) => (
                              <Link key={a.iouId} to={`/shop/iou/${a.iouId}`}>
                                {reference(a.iouId, book.queue)}
                              </Link>
                            ))}
                          </div>
                        </td>
                        <td data-label="Agreements">{agreements.length}</td>
                        <td data-label="Outstanding" className="money">
                          {formatRand(balance)}
                        </td>
                        <td>
                          <button
                            className="icon-button"
                            aria-label={`Edit ${customer.nickname}`}
                            onClick={() => {
                              setEditing(customer);
                              setNickname(customer.nickname);
                              setError("");
                            }}
                          >
                            <Pencil size={16} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
          <section className="records">
            <div className="section-heading">
              <div>
                <h2>Recent agreements</h2>
                <p>Your latest credit, all in one place.</p>
              </div>
              <BookOpen size={20} />
            </div>
            {book.agreements.length === 0 ? (
              <div className="empty compact">
                <p>
                  No agreements yet. Create one when a customer buys on credit.
                </p>
              </div>
            ) : (
              <div className="agreement-list">
                {[...book.agreements]
                  .sort((a, b) =>
                    BigInt(a.createdAt) > BigInt(b.createdAt) ? -1 : 1,
                  )
                  .map((a) => (
                    <Link
                      className="agreement-row"
                      to={`/shop/iou/${a.iouId}`}
                      key={a.iouId}
                    >
                      <div>
                        <strong>
                          {book.customers.find(
                            (c) => c.customerRef === a.customerRef,
                          )?.nickname || "Customer"}
                        </strong>
                        <small>
                          {reference(a.iouId, book.queue)} ·{" "}
                          {new Date(
                            Number(a.createdAt) * 1000,
                          ).toLocaleDateString("en-ZA")}
                        </small>
                      </div>
                      <Status
                        state={stateFor(a, book.queue, snapshots.get(a.iouId))}
                      />
                      {isOwed(snapshots.get(a.iouId)) ? (
                        <strong className="money">
                          {formatRand(outstanding(snapshots.get(a.iouId)))}
                        </strong>
                      ) : (
                        <span className="money muted">Not owed</span>
                      )}
                      <ArrowUpRight size={18} />
                    </Link>
                  ))}
              </div>
            )}
          </section>
        </>
      )}
      {editing && (
        <Modal
          title="Edit customer nickname"
          onClose={() => setEditing(undefined)}
        >
          <form onSubmit={rename}>
            <label>
              Customer nickname
              <input
                autoFocus
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                maxLength={40}
                required
              />
            </label>
            <p>
              Nicknames are saved on this phone only. Use synthetic information.
            </p>
            <BookError error={error} />
            <button className="button primary">Save nickname</button>
          </form>
        </Modal>
      )}
    </>
  );
}
export function AddCustomer() {
  const navigate = useNavigate();
  const [phones, setPhones] = useState<{ phoneId: string; label: string }[]>(
    [],
  );
  const [phoneId, setPhoneId] = useState("");
  const [nickname, setNickname] = useState("");
  const [shopLabel, setShopLabel] = useState(savedShopLabel);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const customerRef = useRef(randomId());
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    void request<{ phones: { phoneId: string; label: string }[] }>(
      "/gateway/phones",
    )
      .then((data) => {
        if (active) {
          setPhones(data.phones);
          setPhoneId(data.phones[0]?.phoneId || "");
        }
      })
      .catch(() => {
        if (active)
          setError(
            "Could not load synthetic phones. Connect to the shop service and try again.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!nickname.trim() || !phoneId) {
      setError("Enter a nickname and choose a synthetic phone.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const db = await openBook();
      const label = shopLabel.trim();
      const result = await request<{ ok: boolean }>("/gateway/customers", {
        customerRef: customerRef.current,
        phoneId,
        ...(label ? { shopLabel: label } : {}),
      });
      if (!result.ok) throw Error();
      try {
        if (label) localStorage.setItem(SHOP_LABEL_KEY, label);
        else localStorage.removeItem(SHOP_LABEL_KEY);
      } catch {
        /* The name is asked for again next time. */
      }
      await db.put("customers", {
        customerRef: customerRef.current,
        nickname: nickname.trim(),
        phoneId,
      });
      notifyBook();
      toast("Customer added. Their synthetic phone has the PIN setup message.");
      navigate("/shop");
    } catch {
      setError(
        "Could not link this customer. Check the service connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <FormPage
      title="Add customer"
      description="A nickname for your book. A synthetic phone for their confirmation."
    >
      <form onSubmit={submit}>
        <label>
          Shop name
          <input
            autoComplete="off"
            value={shopLabel}
            onChange={(e) => setShopLabel(e.target.value)}
            maxLength={60}
            placeholder="For example, Mma Dineo's Spaza (synthetic)"
            aria-describedby="shop-label-help"
          />
        </label>
        <small id="shop-label-help">
          Shown in the customer's SMS. Use a made-up name. Left empty, the SMS
          says "Your shop".
        </small>
        <label>
          Customer nickname
          <input
            autoComplete="off"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            maxLength={40}
            required
            placeholder="For example, Customer T."
          />
        </label>
        <label>
          Synthetic phone
          <select
            value={phoneId}
            disabled={loading || busy || phones.length === 0}
            onChange={(e) => setPhoneId(e.target.value)}
            required
          >
            {phones.length === 0 ? (
              <option value="">
                {loading ? "Loading available phones…" : "Phones unavailable"}
              </option>
            ) : (
              phones.map((phone) => (
                <option key={phone.phoneId} value={phone.phoneId}>
                  {phone.label}
                </option>
              ))
            )}
          </select>
        </label>
        <div className="form-explanation">
          <CheckCircle2 size={20} />
          <p>
            The customer will receive a PIN setup message. They must confirm
            each credit agreement and cash repayment by reply. Nicknames stay on
            this phone. Do not enter real personal information.
          </p>
        </div>
        <BookError error={error} />
        {error && phones.length === 0 && (
          <button
            type="button"
            className="button secondary"
            disabled={loading}
            onClick={() => setAttempt(attempt + 1)}
          >
            <RefreshCw size={16} />
            Reload phones
          </button>
        )}
        <button
          className="button primary"
          disabled={busy || loading || phones.length === 0}
        >
          {busy ? "Adding customer…" : "Add customer"}
        </button>
      </form>
    </FormPage>
  );
}
export function NewAgreement() {
  const book = useBook();
  const navigate = useNavigate();
  const [customerRef, setCustomerRef] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  let cents: bigint | undefined;
  try {
    cents = parseRand(amount);
  } catch {
    /* Incomplete amount remains editable. */
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    if (!book.customers.some((c) => c.customerRef === customerRef)) {
      setError("Choose a customer for this agreement.");
      return;
    }
    setBusy(true);
    try {
      const id = await saveAgreement(
        customerRef as Hex,
        parseRand(amount),
        notes.trim(),
      );
      toast("Saved on this phone. Customer confirmation is required.");
      navigate(`/shop/iou/${id}`);
    } catch (e) {
      setError(
        formError(
          e,
          "Could not save the agreement on this phone. Check available storage and try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <FormPage
      title="New credit agreement"
      description="Record the credit now. Your customer confirms the amount."
    >
      <BookError error={book.error} />
      {book.loading ? (
        <Loading />
      ) : book.customers.length === 0 ? (
        <div className="empty">
          <Users size={30} />
          <h3>Add a customer first</h3>
          <p>
            Link a synthetic phone so the customer can confirm their credit.
          </p>
          <Link className="button primary" to="/shop/customers/new">
            Add customer
          </Link>
        </div>
      ) : (
        <form onSubmit={submit}>
          <label>
            Customer
            <select
              value={customerRef}
              onChange={(e) => setCustomerRef(e.target.value)}
              required
              disabled={busy}
            >
              <option value="">Choose a customer</option>
              {book.customers.map((c) => (
                <option key={c.customerRef} value={c.customerRef}>
                  {c.nickname}
                </option>
              ))}
            </select>
          </label>
          <label>
            Credit amount (rand)
            <div className="currency-control">
              <span>R</span>
              <input
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                required
                disabled={busy}
                aria-describedby="amount-help"
              />
            </div>
          </label>
          <small id="amount-help">
            Enter rand and cents, for example 500.00.
          </small>
          <label>
            Items or notes (optional)
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={1000}
              placeholder="For example, groceries"
              disabled={busy}
            />
          </label>
          <div className="agreement-summary">
            <span>Credit amount</span>
            <strong>{cents ? formatRand(cents) : "R0.00"}</strong>
            <p>No interest or fees. Notes stay on this phone.</p>
          </div>
          <div className="form-explanation">
            <CheckCircle2 size={20} />
            <p>
              The agreement is saved on this phone first. When connected, a
              confirmation request is sent to the customer. Credit is verified
              only after they accept.
            </p>
          </div>
          <BookError error={error} />
          {!config.contractAddress && (
            <p>Agreement saving is unavailable until setup is complete.</p>
          )}
          <button
            className="button primary"
            disabled={busy || !config.contractAddress}
          >
            {busy ? "Saving agreement…" : "Create agreement"}
          </button>
          <Link className="button secondary" to="/shop">
            Cancel
          </Link>
        </form>
      )}
    </FormPage>
  );
}
export function AgreementDetails() {
  const { iouId = "" } = useParams();
  const book = useBook();
  const [repayOpen, setRepayOpen] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<{
    repaymentId?: Hex;
  } | null>(null);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const agreement = book.agreements.find((a) => a.iouId === iouId);
  const snapshot = book.snapshots.find((s) => s.iouId === iouId);
  const customer = book.customers.find(
    (c) => c.customerRef === agreement?.customerRef,
  );
  const queue = book.queue.filter((r) => r.iouId === iouId);
  const creation = queue.find((r) => r.action === "createIOU");
  if (book.loading) return <Loading />;
  if (book.error) return <BookError error={book.error} />;
  if (!agreement)
    return (
      <FormPage
        title="Agreement not found"
        description="This agreement is not saved in the credit book on this phone."
      >
        <Link className="button primary" to="/shop">
          Open credit book
        </Link>
      </FormPage>
    );
  const state = stateFor(agreement, queue, snapshot);
  const original = BigInt(agreement.amountCents);
  const repaid = BigInt(snapshot?.repaidCents || 0);
  const owed = outstanding(snapshot);
  const localPending = queue
    .filter(
      (r) =>
        r.action === "proposeRepayment" &&
        !snapshot?.repayments?.some((p) => p.repaymentId === r.id) &&
        !["Failed", "Declined by customer", "Cancelled"].includes(r.state),
    )
    .reduce((sum, r) => sum + BigInt(r.message.amountCents), 0n);
  const pending = BigInt(snapshot?.pendingCents || 0) + localPending;
  const available = owed > pending ? owed - pending : 0n;
  const payments = (snapshot?.repayments || []).map((p) => ({
    id: p.repaymentId,
    amount: p.amountCents,
    at: p.receivedAt,
    state:
      p.status === 2
        ? "Verified on Avalanche"
        : p.status === 3
          ? "Declined by customer"
          : p.status === 4
            ? "Cancelled"
            : "Waiting for customer",
    proposed: p.status === 1,
  }));
  for (const r of queue.filter(
    (r) =>
      r.action === "proposeRepayment" && !payments.some((p) => p.id === r.id),
  )) {
    payments.push({
      id: r.id,
      amount: r.message.amountCents,
      at: r.message.receivedAt,
      state: r.state,
      proposed: false,
    });
  }
  payments.sort((a, b) =>
    BigInt(a.at) < BigInt(b.at) ? -1 : BigInt(a.at) > BigInt(b.at) ? 1 : 0,
  );
  const cancellationPending = (repaymentId?: Hex) =>
    queue.some(
      (r) =>
        r.action === (repaymentId ? "cancelRepayment" : "cancelIOU") &&
        (!repaymentId || r.id === repaymentId) &&
        !["Failed", "Cancelled"].includes(r.state),
    );
  async function repay(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const value = parseRand(amount);
      if (value > available)
        throw Error(
          `More than what is still owed (${formatRand(available)} left).`,
        );
      await saveRepayment(iouId as Hex, value);
      setRepayOpen(false);
      setAmount("");
      toast(
        "Saved on this phone. The repayment counts after customer confirmation.",
      );
    } catch (e) {
      setError(
        formError(
          e,
          "Could not save this repayment on this phone. Please try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  async function cancel(e: FormEvent) {
    e.preventDefault();
    if (busy || !cancelTarget) return;
    setBusy(true);
    setError("");
    try {
      await saveCancellation(iouId as Hex, cancelTarget.repaymentId);
      setCancelTarget(null);
      toast(
        "Cancellation saved on this phone. It will be sent when connected.",
      );
    } catch {
      setError("Could not save the cancellation. Please try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="detail-page">
      <Link className="back" to="/shop">
        <ArrowLeft size={18} />
        Back to credit book
      </Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">AGREEMENT {reference(iouId, queue)}</p>
          <h1 id="page-title" tabIndex={-1}>
            {customer?.nickname || "Customer"}
          </h1>
          <p>
            Created{" "}
            {new Date(Number(agreement.createdAt) * 1000).toLocaleString(
              "en-ZA",
            )}
          </p>
        </div>
        <Status state={state} />
      </div>
      {queue
        .filter((r) => r.reason === lockedReason && r.state !== "Cancelled")
        .map((r) => (
          <div key={r.seq} role="alert" className="notice error">
            <p>
              {r.action === "createIOU"
                ? "This credit agreement"
                : `The ${formatRand(r.message.amountCents)} cash repayment`}{" "}
              cannot be confirmed: too many wrong PINs were sent.{" "}
              <strong>Cancel and record it again.</strong>
            </p>
          </div>
        ))}
      {snapshot && (
        <p className="last-updated">
          Last updated{" "}
          {new Date(snapshot.checkedAt).toLocaleTimeString("en-ZA")}
        </p>
      )}
      <section className="balance-section">
        <span>Outstanding balance</span>
        {isOwed(snapshot) ? (
          <strong>{formatRand(owed)}</strong>
        ) : (
          <>
            <strong>Not owed yet</strong>
            <p>
              {state === "Declined by customer" || state === "Cancelled"
                ? `${state}. Nothing is owed on this agreement.`
                : `${state}. Credit counts as owed only after the customer accepts it.`}
            </p>
          </>
        )}
        <div className="repayment-progress">
          <div className="progress-label">
            <span>Confirmed repayments</span>
            <span>
              {formatRand(repaid)} of {formatRand(original)}
            </span>
          </div>
          <progress
            max="10000"
            value={String(original ? (repaid * 10000n) / original : 0n)}
            aria-label="Confirmed repayment progress"
          />
        </div>
      </section>
      <section className="detail-totals">
        <div>
          <span>Original credit</span>
          <strong>{formatRand(original)}</strong>
        </div>
        <div>
          <span>Confirmed repayments</span>
          <strong>{formatRand(repaid)}</strong>
        </div>
        <div>
          <span>Pending repayments</span>
          <strong>{formatRand(pending)}</strong>
        </div>
      </section>
      {snapshot?.status === 3 ? (
        <div className="settled-notice">
          <CheckCircle2 size={20} />
          <div>
            <strong>Paid in full</strong>
            <p>Your customer has confirmed the final repayment.</p>
          </div>
        </div>
      ) : (
        <>
          <button
            className="button primary cash-action"
            disabled={snapshot?.status !== 2 || available === 0n}
            onClick={() => {
              setError("");
              setAmount("");
              setRepayOpen(true);
            }}
          >
            <Plus size={18} />
            Record cash repayment
          </button>
          {snapshot?.status !== 2 && (
            <p className="action-help">
              Cash repayments become available after the customer accepts this
              agreement.
            </p>
          )}
          {snapshot?.status === 2 && available === 0n && (
            <p className="action-help">
              The remaining amount is waiting for customer confirmation.
            </p>
          )}
        </>
      )}
      <section className="records repayment-history">
        <div className="section-heading">
          <div>
            <h2>Repayment history</h2>
            <p>Pending repayments do not reduce the outstanding balance.</p>
          </div>
        </div>
        {payments.length === 0 ? (
          <div className="empty compact">
            <BookOpen size={24} />
            <p>No cash repayments recorded yet.</p>
          </div>
        ) : (
          <table className="record-table repayment-table">
            <caption className="sr-only">Chronological cash repayments</caption>
            <thead>
              <tr>
                <th>Received</th>
                <th>Amount</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p.id}>
                  <td data-label="Received">
                    {new Date(Number(p.at) * 1000).toLocaleString("en-ZA")}
                  </td>
                  <td data-label="Amount" className="money">
                    {formatRand(p.amount)}
                  </td>
                  <td>
                    <Status state={p.state} />
                    {queue.find(
                      (r) => r.id === p.id && r.action === "proposeRepayment",
                    )?.reason &&
                      queue.find(
                        (r) => r.id === p.id && r.action === "proposeRepayment",
                      )?.reason !== lockedReason && (
                        <p className="row-reason">
                          {
                            queue.find(
                              (r) =>
                                r.id === p.id &&
                                r.action === "proposeRepayment",
                            )?.reason
                          }
                        </p>
                      )}
                  </td>
                  <td>
                    {p.proposed && (
                      <button
                        className="button secondary"
                        disabled={cancellationPending(p.id)}
                        onClick={() => {
                          setError("");
                          setCancelTarget({ repaymentId: p.id });
                        }}
                      >
                        {cancellationPending(p.id)
                          ? "Cancellation saved"
                          : "Cancel repayment"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {agreement.notes && (
        <section className="local-notes">
          <h2>Items or notes</h2>
          <p>{agreement.notes}</p>
          <small>Saved on this phone only.</small>
        </section>
      )}
      <div className="detail-actions">
        <Link className="button secondary" to={`/r/${iouId}`}>
          <ArrowUpRight size={17} />
          Public receipt
        </Link>
        {snapshot?.status === 1 && creation?.relayed && (
          <button
            className="button secondary"
            disabled={cancellationPending()}
            onClick={() => {
              setError("");
              setCancelTarget({});
            }}
          >
            {cancellationPending() ? "Cancellation saved" : "Cancel agreement"}
          </button>
        )}
      </div>
      {queue
        .filter((r) => r.state === "Failed")
        .map((r) => (
          <BookError
            key={r.seq}
            error={r.reason || "This saved record could not be accepted."}
          />
        ))}
      {repayOpen && (
        <Modal
          title="Record cash repayment"
          onClose={() => setRepayOpen(false)}
        >
          <form onSubmit={repay}>
            <div className="modal-balances">
              <div>
                <span>Outstanding balance</span>
                <strong>{formatRand(owed)}</strong>
              </div>
              <div>
                <span>Available after pending repayments</span>
                <strong>{formatRand(available)}</strong>
              </div>
            </div>
            <label>
              Cash received (rand)
              <div className="currency-control">
                <span>R</span>
                <input
                  autoFocus
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  required
                  disabled={busy}
                  aria-describedby="repay-help"
                />
              </div>
            </label>
            <p id="repay-help">
              Record only cash you have received. The customer must confirm
              before this repayment reduces the balance.
            </p>
            <BookError error={error} />
            <button className="button primary" disabled={busy}>
              {busy ? "Saving repayment…" : "Confirm cash repayment"}
            </button>
          </form>
        </Modal>
      )}
      {cancelTarget && (
        <Modal
          title={
            cancelTarget.repaymentId ? "Cancel repayment?" : "Cancel agreement?"
          }
          onClose={() => setCancelTarget(null)}
        >
          <form onSubmit={cancel}>
            <p>
              {cancelTarget.repaymentId
                ? "This will cancel the pending cash repayment. It will not change the confirmed balance."
                : "This agreement can be cancelled only while it is waiting for customer acceptance."}
            </p>
            <BookError error={error} />
            <button className="button primary" disabled={busy}>
              {busy ? "Saving cancellation…" : "Confirm cancellation"}
            </button>
            <button
              className="button secondary"
              type="button"
              onClick={() => setCancelTarget(null)}
            >
              Keep record
            </button>
          </form>
        </Modal>
      )}
    </section>
  );
}
