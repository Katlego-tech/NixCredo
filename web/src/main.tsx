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
  RefreshCw,
  X,
  ArrowLeft,
} from "lucide-react";
import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-sans/700.css";
import "@fontsource/geist-sans/900.css";
import "@fontsource/geist-mono/400.css";
import "./style.css";
import { useBook, useQueueSync, needsSync } from "./useBook";
import { syncQueue } from "./sync";
import { backendAvailable } from "./api";
import {
  Dashboard,
  AddCustomer,
  NewAgreement,
  AgreementDetails,
  Status,
} from "./MerchantScreens";
import { formatRand } from "./money";
function App() {
  useQueueSync();
  const book = useBook();
  const [theme, setTheme] = useState(
    document.documentElement.dataset.theme || "dark",
  );
  const [online, setOnline] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [message, setMessage] = useState("");
  const location = useLocation();
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("nixcredo-theme", theme);
    } catch {
      /* Theme still works when storage is unavailable. */
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute("content", theme === "dark" ? "#080808" : "#F5F5F5");
  }, [theme]);
  useEffect(() => {
    let active = true;
    let checking = false;
    const check = async () => {
      if (checking) return;
      checking = true;
      const available = await backendAvailable();
      if (active) setOnline(available);
      checking = false;
    };
    void check();
    const timer = setInterval(check, 10000);
    window.addEventListener("online", check);
    window.addEventListener("offline", check);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("online", check);
      window.removeEventListener("offline", check);
    };
  }, []);
  useEffect(() => {
    document.title = `${location.pathname === "/phone" ? "SMS simulator" : "Your shop credit book"} | NixCredo`;
    document.getElementById("page-title")?.focus();
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [location.pathname]);
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const show = (event: Event) => {
      clearTimeout(timeout);
      setMessage((event as CustomEvent<string>).detail);
      timeout = setTimeout(() => setMessage(""), 6000);
    };
    window.addEventListener("nixcredo-toast", show);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener("nixcredo-toast", show);
    };
  }, []);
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
              className="button secondary queue-trigger"
              onClick={() => setDrawer(true)}
              aria-label={`Open sync panel, ${book.queue.filter(needsSync).length} pending records`}
            >
              <RefreshCw size={16} />
              {book.queue.filter(needsSync).length}
              <span> pending</span>
            </button>
            <span
              className={`connection ${online ? "online" : ""}`}
              role="status"
            >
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
          {!online && (
            <div className="offline-banner">
              <WifiOff size={16} />
              <span>
                Offline. Saved records stay on this phone and sync when the
                service reconnects.
              </span>
            </div>
          )}
          <Routes>
            <Route path="/shop" element={<Dashboard />} />
            <Route path="/shop/customers/new" element={<AddCustomer />} />
            <Route path="/shop/iou/new" element={<NewAgreement />} />
            <Route path="/shop/iou/:iouId" element={<AgreementDetails />} />
            <Route
              path="/phone"
              element={
                <Unavailable
                  title="SMS simulator"
                  text="The SMS simulator is not included in this update."
                />
              }
            />
            <Route
              path="/r/:iouId"
              element={
                <Unavailable
                  title="Public receipt"
                  text="Public receipt verification is not available yet."
                />
              }
            />
            <Route
              path="*"
              element={
                <Unavailable
                  title="Your credit book"
                  text="Open your shop to get started."
                />
              }
            />
          </Routes>
          <footer>
            <span>NixCredo</span>Simple credit. Shared understanding.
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
      {drawer && (
        <SyncDrawer online={online} onClose={() => setDrawer(false)} />
      )}
      <div
        className={`toast ${message ? "visible" : ""}`}
        role="status"
        aria-live="polite"
      >
        {message}
      </div>
    </>
  );
}
function SyncDrawer({
  online,
  onClose,
}: {
  online: boolean;
  onClose: () => void;
}) {
  const book = useBook();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  async function sync() {
    setBusy(true);
    setFeedback("");
    try {
      if (!(await backendAvailable())) {
        setFeedback(
          "Offline. Connect to the shop service to send saved records.",
        );
        return;
      }
      await syncQueue();
      setFeedback("Sync requested. Each record below shows its current state.");
    } catch {
      setFeedback("Could not sync right now. Your saved records are safe.");
    } finally {
      setBusy(false);
    }
  }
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
      <p>
        Your records stay on this phone until they can be sent. Customer
        confirmation is still required.
      </p>
      <button
        className="button secondary"
        disabled={busy}
        onClick={() => void sync()}
      >
        <RefreshCw size={16} />
        {busy ? "Syncing…" : "Sync now"}
      </button>
      <p role="status">
        {feedback || (!online ? "Offline" : "Connected to your shop service")}
      </p>
      {book.error && <p role="alert">{book.error}</p>}
      {book.loading ? (
        <p>Loading saved records…</p>
      ) : book.queue.length === 0 ? (
        <p>No saved records waiting to sync.</p>
      ) : (
        <ul className="queue-list">
          {book.queue.map((r) => (
            <li key={r.seq}>
              <Link
                to={`/shop/iou/${r.iouId}`}
                onClick={() => ref.current?.close()}
              >
                <strong>
                  {r.action === "proposeRepayment"
                    ? "Cash repayment"
                    : r.action === "createIOU"
                      ? "Credit agreement"
                      : "Cancellation"}
                </strong>
              </Link>
              {r.message.amountCents && (
                <strong className="money">
                  {formatRand(r.message.amountCents)}
                </strong>
              )}
              <Status state={r.state} />
              {r.reason && <p>{r.reason}</p>}
            </li>
          ))}
        </ul>
      )}
    </dialog>
  );
}
function Unavailable({ title, text }: { title: string; text: string }) {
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
      /* Offline caching is unavailable in this browser. */
    });
  });
