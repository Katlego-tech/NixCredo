import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  NavLink,
  Link,
  Routes,
  Route,
  useLocation,
} from "react-router-dom";
import {
  Store,
  MessageSquare,
  Sun,
  Moon,
  Wifi,
  WifiOff,
  Plus,
  ArrowLeft,
  Users,
  BookOpen,
  RefreshCw,
  X,
  Search,
  ChevronRight,
} from "lucide-react";
import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-sans/700.css";
import "@fontsource/geist-sans/900.css";
import "@fontsource/geist-mono/400.css";
import { config } from "./config";
import "./style.css";
import { useBook, useQueueSync, needsSync } from "./useBook";
import { syncQueue } from "./sync";
function App() {
  useQueueSync();
  const book = useBook();
  const [theme, setTheme] = useState(
    document.documentElement.dataset.theme || "dark",
  );
  const [online, setOnline] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [query, setQuery] = useState("");
  const location = useLocation();
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("nixcredo-theme", theme);
    } catch {
      /* Storage can be disabled. */
    }
  }, [theme]);
  useEffect(() => {
    let active = true;
    let controller: AbortController | undefined;
    async function check() {
      controller?.abort();
      controller = new AbortController();
      try {
        if (!navigator.onLine) throw Error();
        const r = await fetch(`${config.backendUrl}/health`, {
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(5000),
          ]),
        });
        const h = await r.json();
        if (active)
          setOnline(
            r.ok &&
              h.ok === true &&
              h.chainId === 43113 &&
              !!config.contractAddress &&
              h.contractAddress?.toLowerCase() ===
                config.contractAddress.toLowerCase(),
          );
      } catch {
        if (active) setOnline(false);
      }
    }
    void check();
    const timer = setInterval(check, 10000);
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    return () => {
      active = false;
      controller?.abort();
      clearInterval(timer);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
    };
  }, []);
  useEffect(() => {
    document.title = `${location.pathname === "/phone" ? "SMS simulator" : "Your shop credit book"} | NixCredo`;
    document.getElementById("page-title")?.focus();
  }, [location.pathname]);
  const nav = (
    <>
      <NavLink to="/shop">
        <Store size={20} />
        Credit book
      </NavLink>
      <NavLink to="/phone">
        <MessageSquare size={20} />
        SMS simulator
      </NavLink>
    </>
  );
  const unavailable =
    "Available after secure saving and the customer service are connected.";
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <Link className="brand" to="/shop">
          <img src="/icon.svg" alt="" />
          NixCredo<span className="brand-dot">.</span>
        </Link>
        <p className="eyebrow">YOUR SHOP, IN BALANCE</p>
        <nav aria-label="Main navigation">{nav}</nav>
        <div className="sidebar-foot">
          <span className="red-dot" />
          Made for the everyday shop.<small>Credit recorded. Trust kept.</small>
        </div>
      </aside>
      <div className="workspace">
        <header>
          <span className="header-label">Your shop credit book</span>
          <div className="header-tools">
            <button
              className="button secondary"
              onClick={() => setDrawer(true)}
            >
              <RefreshCw size={16} />
              {book.queue.filter(needsSync).length} pending
            </button>
            <span className={`connection ${online ? "online" : ""}`}>
              {online ? <Wifi size={16} /> : <WifiOff size={16} />}{" "}
              {online ? "Online" : "Offline"}
            </span>
            <button
              className="icon-button"
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun size={19} /> : <Moon size={19} />}
            </button>
          </div>
        </header>
        <main id="main">
          <Routes>
            <Route
              path="/shop"
              element={
                <>
                  <div className="page-heading">
                    <div>
                      <p className="eyebrow">THE EVERYDAY CREDIT BOOK</p>
                      <h1 id="page-title" tabIndex={-1}>
                        Your shop, at a glance
                        <span className="brand-dot">.</span>
                      </h1>
                      <p>Keep track of credit. Stay close to your customers.</p>
                    </div>
                    <Link className="button primary" to="/shop/iou/new">
                      <Plus size={18} />
                      New agreement
                    </Link>
                  </div>
                  {(!config.contractAddress || !online) && (
                    <div className="notice">
                      <WifiOff size={18} />
                      <div>
                        <strong>
                          {config.contractAddress
                            ? "Waiting for your shop service"
                            : "Your credit book is getting ready"}
                        </strong>
                        <p>
                          {config.contractAddress
                            ? "The service is unavailable. Please try again shortly."
                            : "Setup is still in progress. No agreements have been recorded on this phone."}
                        </p>
                      </div>
                    </div>
                  )}
                  <section className="stats" aria-label="Shop totals">
                    {[
                      ["Outstanding credit", "Amount still owed"],
                      ["Confirmed repayments", "Accepted by your customers"],
                      ["Customers", "People in your credit book"],
                    ].map(([label, help]) => (
                      <div key={label}>
                        <span>{label}</span>
                        <strong aria-label="Not available">&mdash;</strong>
                        <small>{help}</small>
                      </div>
                    ))}
                  </section>
                  <section className="records">
                    <div className="section-heading">
                      <div>
                        <h2>Customers</h2>
                        <p>A little credit. A lasting relationship.</p>
                      </div>
                      <Link
                        className="button secondary"
                        to="/shop/customers/new"
                      >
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
                          : "Keep a local nickname and link a synthetic phone to request confirmation."}
                      </p>
                      {!query && (
                        <Link to="/shop/customers/new" className="text-link">
                          Add a customer
                          <ChevronRight size={16} />
                        </Link>
                      )}
                    </div>
                  </section>
                  <section className="records">
                    <div className="section-heading">
                      <div>
                        <h2>Recent agreements</h2>
                        <p>Your latest credit, all in one place.</p>
                      </div>
                      <BookOpen size={20} />
                    </div>
                    <div className="empty compact">
                      <p>
                        Your agreements will appear here once secure saving is
                        available.
                      </p>
                    </div>
                  </section>
                </>
              }
            />
            <Route
              path="/shop/customers/new"
              element={
                <Pending
                  title="Add customer"
                  text="Choose a local nickname and a synthetic phone. Customer linking is waiting for the gateway service."
                >
                  <label>
                    Customer nickname
                    <input
                      placeholder="For example, Customer T."
                      maxLength={40}
                    />
                  </label>
                  <label>
                    Synthetic phone
                    <select disabled>
                      <option>Phones unavailable</option>
                    </select>
                  </label>
                  <p>
                    Nicknames stay on this phone. Use synthetic customer
                    information only. The customer will set a PIN and confirm
                    each agreement by reply.
                  </p>
                  <button
                    className="button primary"
                    disabled
                    title={unavailable}
                  >
                    Add customer
                  </button>
                </Pending>
              }
            />
            <Route
              path="/shop/iou/new"
              element={
                <Pending
                  title="New credit agreement"
                  text="Record interest-free credit and ask your customer to confirm."
                >
                  <label>
                    Customer
                    <select disabled>
                      <option>Add a customer first</option>
                    </select>
                  </label>
                  <label>
                    Credit amount (rand)
                    <input inputMode="decimal" placeholder="0.00" />
                  </label>
                  <label>
                    Items or notes (optional)
                    <textarea placeholder="Kept on this phone only" />
                  </label>
                  <p>
                    Secure offline saving must be ready before you can create an
                    agreement. Your customer must acknowledge the amount.
                  </p>
                  <button
                    className="button primary"
                    disabled
                    title={unavailable}
                  >
                    Create agreement
                  </button>
                </Pending>
              }
            />
            <Route
              path="/shop/iou/:iouId"
              element={
                <Pending
                  title="Agreement details"
                  text="Agreement records are unavailable until secure saving is connected."
                />
              }
            />
            <Route
              path="/phone"
              element={
                <Pending
                  title="SMS simulator"
                  text="A synthetic phone for customer confirmations. No real SMS is sent."
                >
                  <label>
                    Synthetic phone
                    <select disabled>
                      <option>Waiting for available phones</option>
                    </select>
                  </label>
                  <div className="empty">
                    <MessageSquare size={30} />
                    <h3>Connect to receive messages</h3>
                    <p>
                      The gateway service must be available to load your
                      conversations.
                    </p>
                  </div>
                  <label>
                    Reply
                    <input disabled placeholder="Connect to send a reply" />
                  </label>
                  <button disabled className="button primary">
                    Send
                  </button>
                </Pending>
              }
            />
            <Route
              path="/r/:iouId"
              element={
                <Pending
                  title="Verification receipt"
                  text="Verification is unavailable. Deployment setup must be completed before this receipt can be checked."
                />
              }
            />
            <Route
              path="*"
              element={
                <Pending
                  title="Your credit book"
                  text="Open your shop to get started."
                >
                  <Link className="button primary" to="/shop">
                    Open credit book
                  </Link>
                </Pending>
              }
            />
          </Routes>
          <footer>
            <span>NixCredo</span> Simple credit. Shared understanding.
          </footer>
        </main>
      </div>
      <nav className="bottom-nav" aria-label="Mobile navigation">
        {nav}
        <button onClick={() => setDrawer(true)}>
          <RefreshCw size={20} />
          Sync
        </button>
      </nav>
      {drawer && <SyncDrawer onClose={() => setDrawer(false)} />}
    </>
  );
}
function SyncDrawer({ onClose }: { onClose: () => void }) {
  const book = useBook();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="drawer"
      aria-label="Offline sync"
      onClose={onClose}
    >
      <button
        className="icon-button"
        onClick={() => ref.current?.close()}
        aria-label="Close sync panel"
      >
        <X />
      </button>
      <h2>Offline sync</h2>
      <button className="button secondary" onClick={() => void syncQueue()}>
        Sync now
      </button>
      {book.error && <p role="alert">{book.error}</p>}
      {book.queue.length === 0 ? (
        <p>No saved records waiting to sync.</p>
      ) : (
        <ul className="queue-list">
          {book.queue.map((r) => (
            <li key={r.seq}>
              <strong>
                {r.action.includes("Repayment")
                  ? "Cash repayment"
                  : "Credit agreement"}
              </strong>
              <span>{r.state}</span>
              {r.reason && <p>{r.reason}</p>}
            </li>
          ))}
        </ul>
      )}
      <p>Your saved records stay on this phone until they can be sent.</p>
    </dialog>
  );
}
function Pending({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: React.ReactNode;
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
      <p>{text}</p>
      {children && <form onSubmit={(e) => e.preventDefault()}>{children}</form>}
    </section>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
);
if ("serviceWorker" in navigator)
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {
      /* Offline caching is unavailable on this browser. */
    });
  });
