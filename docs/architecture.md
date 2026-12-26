# How ZeroCut decides whether to book

A single browser tab hosts DoWhat, the merchant simulations and the KarPak settlement simulator. Only merchant discovery needs another site, and only when a user explicitly connects one. The built-in catalog works on a static origin.

## 1. Discover a quote

[The site manifest](../public/agent-manifest.json) describes the concierge and three merchant networks. The [discovery validator](../src/discovery.ts) checks local network filenames, front tools, parameters and merchant terms. The concierge exposes the read-only WebMCP tool `zerocut_night_out`. It accepts an empty object and runs a fresh default simulation. Browsers without native registration use a local registry.

For an imported merchant, the [peer loader](../src/peer.ts) checks the origin allowlist and the full network URL in [links.json](../public/links.json) before fetching anything from the peer. It requests the manifest, the referenced network and pricing with CORS, without credentials, redirects or a referrer. Each document must return HTTP 200 and UTF-8 JSON within 2.5 seconds and 32 KiB. The network ID, business identity and price must agree. No peer script runs in the concierge.

The user can also supply a newly built kit in memory. Both paths produce a validated quote snapshot. Reconnect to fetch new terms. [Peer calls and hosting](peers.md) covers the network boundary.

## 2. Sign the mandate

[DoWhat](../src/runtime.ts) asks WebCrypto for temporary P-256 keys. The holder signs a local AP2 open checkout mandate with ES256. It binds the delegated public key, a unique ID, expiry, a simulated KYA score of 98 and a three-hour plan. Money uses integer USD cents. The plan locks the category pair, strict spending cap, walking limit and cancellation policy.

A control change replaces the previous signature and clears earlier results. The browser verifies the mandate before use and refreshes it near expiry. The default start is 7 PM local time or a later whole minute with at least one minute to authorize.

## 3. Check every offer before authorization

The [x402 v2 simulator](../src/core/settlement.ts) issues an HTTP 402 challenge with a signed offer. The browser verifies the signature and compares the [actual terms](../src/core/mandate.ts) with the mandate. Intent Diff rejects added fees, category drift, time changes, expired quotes, excess distance, mismatched prices and disallowed cancellation terms. A total equal to the cap also fails.

A conflict report records expected and observed values for each violation. A policy conflict can trigger another offer. Invalid signatures, broken schemas and expired offers stop the run. If neither candidate qualifies, the simulator spends zero and produces no verified receipt.

## 4. Verify the two payment legs

| Frame | Meaning |
| --- | --- |
| `PAYMENT-REQUIRED` | Signed terms, resource, accepted price and validity window |
| `PAYMENT-SIGNATURE` | Delegated authorization bound to the mandate and offer |
| `PAYMENT-RESPONSE` | Simulated transaction ID and signed receipt |

The offer-and-receipt extension uses `offer-receipt` in the encoded frames. Both the quote and booking follow this sequence. The $0.01 quote counts toward the default $52.00 total, so the booking is $51.99. The browser checks each receipt against the session key and mandate ID. Both legs commit together after a final time and policy check. A failure discards staged results and releases the lock. A committed mandate cannot be submitted again in that session.

The [ledger](../src/core/ledger.ts) derives the two receipts from the same item prices. It adds the illustrative platform fee to buyer cost and separately rounds 28% of the subtotal to the nearest cent for merchant commission.

## Trust boundary

The sample signs real data with temporary keys. It models the holder, merchant and payer in one tab. Merchant identities, distances, settlement addresses and trust scores are illustrative. Signatures prove consistency with those keys, without attesting to a real business or an on-chain transfer. An optional provider can explain a completed comparison but has no role in choosing an offer or signing it.
