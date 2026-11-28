# NixCredo web

React + TypeScript + Vite PWA. Run from `web/`:

```
npm ci
npm run dev
```

Open http://localhost:5173/shop. Production: `npm run build`, then serve `dist/` with SPA fallback to `index.html` over HTTPS (localhost also supports service workers).

Checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`.

## Configuration

The build reads `../shared/config.json` when present and otherwise `../shared/config.example.json`. Rebuild after deployment configuration changes. `VITE_BACKEND_URL` in an uncommitted `web/.env.local` may override the backend URL. Only public configuration belongs here. The signing domain rejects absent and zero deployment values. No production records can be signed against placeholders.

## Current task: W1

Foundation includes Obsidian Red themes, locally bundled Geist fonts, responsive shell, six route scaffolds, availability checks, PWA app-shell caching, exact frozen EIP-712 type definitions, secure random IDs and integer rand conversion. Dark mode defaults; theme preference survives reload.

Scaffolds explicitly disable actions until the required integrations are implemented. Dashboard figures are unavailable rather than sample numbers. These are not completed merchant, gateway or receipt flows.

Remaining tasks: W2 persistent signing/queue; W5 direct contract receipt after K2; W3 merchant flows after W2/K3; W4 SMS after K4. No fake service is provided.

## W2 offline data

IndexedDB stores the merchant key, local customers and notes, exact signed queue payloads, and last successful balance reads. Retries never sign again. Sync checks real service health, submits in creation order, waits for accepted parent agreements and preserves refused records with plain reasons. Test coverage includes reopened storage, recovered signatures, simultaneous repayment limits and already_recorded responses.

