# Project Guidelines

## Build & Configuration

- **Node.js ≥ 20.6** required (ES modules via `"type": "module"`).
- Create `.env` with `TOKEN_SECRET_KEY` (64-char hex, 32 bytes) before first run — see `.env.example`.
- `accounts/<accountId>/keypair.json` and `device.json` are auto-generated on an account's first login (gitignored); logout deletes the folder. No default account — `accountId` is required.
- Regenerate via `npm run regen:keypair -- <phone>` / `npm run regen:device -- <phone>` (invalidates sessions).

## Architecture

- **Entry point**: `server.js` — Express, routes under `/api/*`, static `public/`.
- **Accounts**: keypair + device per account in `accounts/<accountId>/` (`getAccount()` in `src/config.js`); clients send `X-Account-ID`.
- **Proxy**: optional per account in `accounts/<accountId>/proxy.json` (`src/proxy.js`); pass `accountId` in `loggedFetch`/`accountFetch` options so Kaspi requests go through it.
- **Source**: `src/config.js`, `src/crypto.js`, `src/helpers.js`, `src/session.js`, `src/proxy.js`.
- **Routes**: `src/routes/{auth,invoice,qr,history,refund,session,proxy}.js`.
- **Stateless after auth** — temp in-memory `Map` only during 3-step SMS flow; after that, session data lives on the client side (encrypted headers).

## Code Style

- **ES Modules** (`import`/`export`), semicolons, `const`, arrow functions.
- `async/await` with try/catch, JSON `{ error }` on failure.
- ESLint configured (`eslint.config.js`).
