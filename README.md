# VoxIntent

A voice and text interface for one operator and one Ethereum Sepolia wallet. Use a dedicated test wallet with no mainnet assets. The server currently signs transactions. Anybody with the operator password can authorize spending within the configured limits.

**Database** - Neon PostgreSQL stores contacts, spending reservations and history. Use a separate project or branch for development. No database credentials belong in the frontend.

## Quick start

Use Node 22.12+ or 24 LTS with npm. Node 20.19+ on the 20.x line also satisfies the package engines. Run from the repository root.

1. Copy `.env.example` to `.env` only for a new checkout. Keep any existing settings private. Set DATABASE_URL from the Neon Connect dialog, a fresh Sepolia key and an HTTPS RPC URL. Leave `ADDRESS_BOOK={}` and add verified contacts in the app.
2. Install and configure the backend in an interactive terminal.

   ```sh
   cd backend
   npm ci
   npm run setup-password
   npm run dev
   ```

   The password helper asks twice without echoing the password. It stores a random salt and scrypt hash in the root `.env`. A static access token from earlier releases no longer works. Restart the service after rotating credentials.
3. Open another terminal in the repository root.

   ```sh
   cd frontend
   npm ci
   npm run dev
   ```

4. Open [localhost:5173](http://localhost:5173), sign in, then try **Check my balance**. The local health endpoint is [127.0.0.1:3000/health](http://127.0.0.1:3000/health).
5. In **Contacts**, verify the full destination address before saving. For a contact you actually registered, use a phrase such as **Send 0.05 ETH to Rahul** or **Transfer 25 USDC to Alice**. Dictation uses Indian English, stops after one sentence and analyzes automatically. Only a separate confirmation requests a signature. Use text if speech recognition is unavailable.

The server requires DATABASE_URL even for local development. Use the pooled connection string from [Neon Connect](https://neon.com/docs/connect/connect-from-any-app). The server verifies the TLS certificate, enables channel binding and initializes its tables and indexes on startup. Use a dedicated database and a role that can create tables and indexes there. Clear ADDRESS_BOOK after the first successful seed to prevent deleted names from reappearing.

### Moving existing records

Skip this section for an empty wallet with no prior data. Switching database URLs does not copy past spending. Stop the old backend and reconcile any unresolved broadcasts before changing databases. Keep the same signing wallet and back up the original database. Do not run both backends at once.

1. Export the old MongoDB collections contacts, spend and transactions as three relaxed Extended JSON arrays with mongoexport --jsonArray. Use the filenames contacts.json, spend.json and transactions.json in a private directory outside Git. Use a trusted backup and keep credentials out of shell history.
2. Point DATABASE_URL at an empty Neon database. Leave ADDRESS_BOOK empty. From backend run npm run build then node dist/import-legacy.js /path/to/private-export. The import uses a single SQL statement and refuses a nonempty destination.
3. Compare the reported counts, full contact addresses, latest hashes and current UTC spending totals against the source before enabling sends. A lost connection can leave the commit outcome unknown. Inspect the destination before retrying. A failed import never authorizes resetting the daily budget. Keep the old database offline for recovery.

## Execution and verification

1. The API accepts up to 500 characters. Standard commands are parsed locally. If parsing fails and a Gemini key is set, the request text goes to Gemini. A proposed transfer must match a permitted command with the exact amount, asset and contact. Use decimal strings with up to 18 ETH or 6 USDC fractional digits.
2. Contacts resolve case-insensitively. A spelling suggestion never selects a recipient. Zero addresses, self-transfers and ambiguous recipients are blocked. The backend checks chain ID 11155111 and pins Circle's Sepolia USDC contract and six decimals.
3. The preview contains the raw gas estimate, a 10% gas buffer, a 20% fee buffer over the quoted price, and the maximum ETH debit. The USDC amount is additional to its ETH gas cost. Only a successful simulation and PASS can issue a five-minute approval. Transfers over half the relevant balance cannot execute.
4. A new analysis supersedes the previous approval across tabs. The API binds approval to the login session and transaction details, consumes it once, rechecks balances, simulation and fees, then signs with the displayed EIP-1559 caps. A busy signer rejects another send. Daily limits count transfer amounts, excluding gas. PostgreSQL reserves exact units per signer, asset and UTC date before sending. Reservations remain counted after uncertain broadcasts and reverts to avoid double spending.
5. The API signs locally on the backend, saves the computed hash before broadcasting and returns a pending hash without waiting for mining. The browser polls while the result is open. **Never resubmit a pending or uncertain transaction.** Use History to recheck a pending hash or inspect Sepolia Etherscan. Pending means broadcast or confirmation may be uncertain. A crash before submission can leave an unmined record. Never automatically retry.
6. Verification matches the receipt hash, transaction sender, destination, value and calldata. USDC also requires a matching Transfer log from the pinned contract. Snapshots at the mined block provide extra balance diagnostics. Other activity can affect them. Inconclusive or different balances do not establish a revert. Advanced shows integer amounts and fees.

## API

Send JSON with `Content-Type: application/json`. All wallet routes require the in-memory bearer token obtained at login. Never put credentials in URLs. No browser storage is required. Every contact change and execution request must include a fresh password field in its JSON body. The browser clears the field after use. Login and step-up verification have separate rate limits.

| Route | Purpose |
| --- | --- |
| GET /health | Public service liveness |
| POST /api/login | A password field returns token and expiresAt. Five failed attempts per minute per IP. |
| POST /api/logout | Revoke the current session |
| POST /api/process | One text field. Returns a balance or preview, risk, suggested spelling when relevant, and approvalToken and expiresAt on PASS. |
| POST /api/execute | Exact returned intent, confirmed set to true, and approvalToken. Returns a pending hash. |
| GET /api/tx/:hash | Check a tracked hash. Confirmed, pending or reverted. Preserve the hash even on HTTP errors. |
| GET /api/history | Latest 50 signed transfers for the configured wallet |
| GET /api/contacts | List contacts |
| POST /api/contacts | Add name, walletAddress and matching confirmedAddress |
| PUT /api/contacts/:id | Replace name and address with the same confirmation fields |
| DELETE /api/contacts/:id | Supply the current confirmedAddress |

Sign in again after a 401. For a stale approval, request a new preview. For a 429, wait before retrying. If a transfer may already have been submitted, check its status first.

## Configuration

Backend values belong in the root `.env` locally or the Render secret settings. Never commit the file, a wallet key, passwords, hashes, database URIs or RPC credentials.

| Variable | Value and purpose |
| --- | --- |
| NODE_ENV | development locally, production on Render, test in the suite |
| HOST | 127.0.0.1 locally, 0.0.0.0 on Render |
| PORT | Defaults to 3000. Use the port supplied by Render. |
| RENDER | Render sets true. Enables one trusted proxy hop. Leave unset for direct local access. |
| FRONTEND_URL | One exact browser origin without a trailing slash. Production requires a public HTTPS hostname. |
| VOXINTENT_PASSWORD_HASH | Required in all modes. Generated by the password helper with a 16-byte salt and 64-byte derived key encoded as hex separated by a colon. |
| DATABASE_URL | Backend-only Neon PostgreSQL connection string. Required outside tests. Use the Neon hostname with sslmode=require or verify-full. |
| ADDRESS_BOOK | Optional JSON object mapping contact names to verified addresses. Defaults to an empty book. |
| SEPOLIA_PRIVATE_KEY | Dedicated 0x-prefixed testnet signing key. Backend only. |
| SEPOLIA_RPC_URL | Sepolia HTTPS provider. Default https://rpc2.sepolia.org |
| SEPOLIA_USDC_CONTRACT_ADDRESS | Required. 0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238 |
| MAX_ETH_TX / MAX_ETH_DAY | Per-send and UTC-day ETH caps. Defaults 1 and 3. |
| MAX_USDC_TX / MAX_USDC_DAY | Per-send and UTC-day USDC caps. Defaults 100 and 300. |
| GEMINI_API_KEY | Optional. Omit for local parsing only. |
| GEMINI_MODEL | Defaults to gemini-3.5-flash-lite. [Google model lifecycle](https://aistudio.google.com/docs/deprecations) |
| RUN_LIVE_RPC_TESTS | Tests only. Leave unset or false for offline runs. |
| VITE_API_BASE_URL | Frontend build setting only. Public API origin without a trailing slash. Required for builds. Development server default http://127.0.0.1:3000 |

## Checks and dependency updates

In `backend`, run `npm test` then `npm run build`. Tests use ephemeral accounts, isolated PostgreSQL via PGlite and mocked broadcasts. The optional network suite is disabled by default. In `frontend`, run `npm run lint` and `npm run build`. The backend regression suite also exercises the frontend comparison and speech helpers.

With access to npm, run the following in `backend` before public deployment.

```sh
npm audit fix
npm audit --omit=dev
npm test
npm run build
```

Run `npm audit fix`, `npm audit`, lint and build in `frontend` as well. Review lockfile changes and remaining advisories. Do not force incompatible upgrades.

## Deploy a single-instance Sepolia demo

**Use one backend instance and one Node process per signer.** Login sessions, rate limits, one-time approvals and the send lock are local to that process. Restarts discard sessions and previews. A database failure before submission stops the send. No signed bytes are stored. Use a dedicated RPC endpoint and rate-limit login at the edge.

1. **Neon** - Create a project and choose a region close to the backend. Choose the database and role in Connect. Store the pooled PostgreSQL connection string only in the backend DATABASE_URL secret. Run the import above first if migrating.
2. **Render** — Create a web service with root `backend`, build command `npm ci --include=dev && npm run build && npm prune --omit=dev`, start command `npm start`, and health path `/health`. Set production mode, HOST, the exact final frontend origin, password hash, database URI, wallet and RPC settings, token address and limits. Keep scaling at one. Only trust one proxy hop when clients cannot reach the application directly. See [Render port binding](https://render.com/docs/web-services#port-binding) and [Express proxy settings](https://expressjs.com/en/guide/behind-proxies/).
3. **Vercel** — Set root `frontend`, Vite preset, build `npm run build`, output `dist`. Set only the public `VITE_API_BASE_URL` to the HTTPS Render origin. The CSP in frontend/vercel.json permits Render API hosts. Narrow connect-src to your exact backend origin when known. Update it for a custom host. Redeploy after changes. Update Render's FRONTEND_URL to the final Vercel origin. See [Vercel Vite deployment](https://vercel.com/docs/frameworks/frontend/vite).
4. **Verify** — Confirm HTTPS health, rejection of unapproved origins, login, logout and read-only balance. Review a preview without confirming it. Check that private settings are absent from the frontend bundle.

This prototype has a single operator, a server-held key, and no cross-instance coordination. It is unsuitable for production custody or mainnet funds.

See the proposed [MetaMask migration](METAMASK_PLAN.md) for browser signing and its limits.
