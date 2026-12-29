# Browser signing migration

Proposal only. The current backend still signs. Keep the rollout on Sepolia (11155111).

## 1. Replace password login

- Connect only after a click. Initially support one allowlisted externally owned account. Connection alone grants no API access.
- Use [Sign-In with Ethereum](https://eips.ethereum.org/EIPS/eip-4361). Rate-limit challenge and verification endpoints. Store a random 128-bit single-use nonce with a five-minute expiry. Verify the signature with viem and check the configured domain, URI, chain, account, nonce, issue time and expiry. Consume the challenge atomically before issuing a 15-minute in-memory bearer session.
- Bind contacts, history, previews and reservations to the verified wallet and chain. Bind approvals to the session as well. Revoke sessions and clear pending previews on logout, disconnect, account or chain changes. Preserve unresolved sends for reconciliation.

## 2. Move signing to MetaMask

- Derive the sender from the session. Keep deterministic intent validation, address resolution, simulation and fee caps on the server. Show the full recipient, token, amount, network and maximum gas cost.
- Require an explicit click. Atomically consume the approval and reserve the amount with an idempotent request ID. Revalidate the selected account and chain. Independently rebuild and compare the native transfer or pinned USDC transfer data, value and fees in the browser.
- Request [wallet confirmation](https://docs.metamask.io/wallet/how-to/send-transactions/) through the injected provider. Voice can only start analysis. Login signatures never authorize a transfer.
- Save the returned hash locally before attaching it to the reservation. Make that attachment idempotent. Retry reporting the same hash only. On timeout or disconnect, show an unresolved state and reconcile before offering another send.

## 3. Define what limits can enforce

Keep atomic per-wallet, asset and UTC-day reservations and per-transfer limits for requests through VoxIntent. A wallet owner can edit fees, replace a transaction or send independently. Application limits cannot enforce wallet-wide spending. Hard limits require a separately reviewed smart account with on-chain policy covering every spending path.

Release an unissued reservation on server cancellation. Once handed to the wallet, never refund capacity solely on a browser claim or elapsed timeout. Reconcile confirmed transfers, reverts and replacements against chain data. Flag unresolved cases for review.

## 4. Verify and cut over

Use an independent read-only RPC. Enforce unique chain and hash pairs. Check the transaction sender, destination, value, calldata and actual fee parameters against the reservation. Check receipt success, canonical block and confirmation depth. Require the exact Transfer event from pinned USDC for token sends. Track replacements by sender and nonce. Flag discrepancies and reorgs without silently retrying.

Test with mock providers and a local chain. Cover replay, wrong origin, account switches, tampered calldata, fee edits, duplicate reports, dropped responses, rejected prompts, replacement, reorg and missing events. Verify that speech never triggers a signing request.

Pause new approvals, reconcile outstanding sends and invalidate old sessions. Remove the password fallback, server signing routes, wallet client and private key configuration. Retire the old test wallet and remove the key from hosting and CI. Confirm startup without a key and fail closed if no wallet is available. Roll back to read-only mode if verification fails.
