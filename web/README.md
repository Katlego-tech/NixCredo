# NixCredo web

Responsive React + TypeScript PWA for the merchant credit book.

Run from `web/`:

```
npm ci
npm run dev
```

Open http://localhost:5173/shop. The public deployment configuration is read from `../shared/config.json` during startup/build. Set `VITE_BACKEND_URL` in an uncommitted `web/.env.local` to use a backend on another computer, then restart Vite. Never put service keys in frontend configuration.

## Implemented

- W1: Obsidian Red design tokens, persistent light/dark theme, responsive navigation, bundled Geist fonts, application-shell caching, configuration, frozen EIP-712 types, random IDs and integer rand conversion.
- W2: merchant key in IndexedDB, exact signed queue payloads, ordered dependency-aware sync, retries/refusals and actual queue drawer.
- W3: `/shop`, `/shop/customers/new`, `/shop/iou/new`, `/shop/iou/:iouId`.

The dashboard reads local customers, agreements and last successful confirmed balances. Customer nicknames can be edited locally. New customers use the gateway phone list and actual linking endpoint. Agreements and cash repayments are signed once and saved locally before sync. Pending payments reserve repayment capacity without reducing the confirmed balance. Agreement details refresh deployed records and repayment history, keep a saved copy for offline use, and show settlement only when confirmed by the contract. Cancellations require confirmation and are also queued.

Customer linking requires the real gateway. Agreement and repayment saving can work offline after customers and the relevant accepted agreement have been loaded. Existing saved records survive reloads. Customer acceptance is never automatic. Connection status checks both browser connectivity and the actual service configuration.

W4 (SMS simulator) and W5 (public receipt) are excluded by user request. Their existing routes show unavailable states; the receipt action does not claim verification.

## Verification status

W1 and W2 were checked before the user requested no further tests. W3 was written and pushed without running unit tests, TypeScript checks, lint, a build or browser checks, as requested. The latest W3 integration and responsive behavior are unverified. The backend was unavailable at localhost:8787 when last checked.

Available commands for later verification: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. Production hosting needs HTTPS (or localhost) and SPA fallback to `index.html`.
