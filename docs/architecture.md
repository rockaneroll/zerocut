# How ZeroCut decides whether to book

A single browser tab hosts DoWhat, the merchant simulations and the KarPak settlement simulator. **Run demo** uses the local catalog unless the visitor has selected another merchant. The cross-site connection and the model router are independent, optional connections.

## Who can propose a booking?

With no key, **Send** runs a labeled local simulation. The [concierge](../src/concierge.ts) shows the basket and constraints before signing. Dinner alone binds a single item and uses only the restaurant quote. A second item, different start or fee fails verification. Unrecognized shopping terms stop for clarification. It asks the visitor to confirm the proposed booking. With an empty request, **Run demo** starts a deterministic simulation in one click. While editing a request, **Review locally** uses that draft and asks for confirmation without contacting a model.

With a key, the browser sends the request, published [network instructions](../public/dowhat.network.json), signed limits and tool definitions to the selected router. The model can hand off to the planner and call three site actions. `read_offers` returns the current quotes. `evaluate_offers` returns a checked basket and conflicts. `propose_booking` runs the same checks before opening the confirmation dialog. The router receives the results of its calls. A completed model response is a suggestion. Only the local verifier can issue the receipt.

The loop allows eight steps, with a ten-second timeout per router request. Invalid calls or an unavailable router before confirmation can yield a local comparison. They cannot approve a booking. Cancelling leaves the payment legs uncommitted. The [router client](../src/model.ts) holds the key in tab memory, sends it in a header to the selected endpoint and rejects redirects. Merchant peers never receive it.

## 1. Discover a quote

[The site manifest](../public/agent-manifest.json) describes the concierge and three merchant networks. The [discovery validator](../src/discovery.ts) checks local network filenames, front tools, parameters and merchant terms. The concierge exposes the read-only WebMCP tool `zerocut_night_out`. It accepts an empty object and runs a fresh default simulation. Browsers without native registration use a local registry.

For an imported merchant, the [peer loader](../src/peer.ts) checks the origin allowlist and the full network URL in [links.json](../public/links.json) before fetching anything from the peer. It requests the manifest, the referenced network and pricing with CORS, without credentials, redirects or a referrer. Each document must return HTTP 200 and UTF-8 JSON within 2.5 seconds and 32 KiB. The network ID, business identity and price must agree. No peer script runs in the concierge.

The user can also supply a newly built kit in memory. Both paths produce a validated quote snapshot. For a connected merchant the browser reads the three documents again before signing and immediately before settlement. Missing data or a changed listing stops the transaction. A locally generated kit stays in memory. [Peer calls and hosting](peers.md) covers the network boundary.

## 2. Sign the mandate

[DoWhat](../src/runtime.ts) asks WebCrypto for temporary P-256 keys. The holder signs a local AP2 open checkout mandate with ES256. It binds the delegated public key, a unique ID, expiry, a simulated KYA score of 98 and a three-hour plan. Money uses integer USD cents. The plan locks the ordered items, strict spending cap, walking limit and cancellation policy. An included merchant selection also binds its ID, category, price, cancellation terms and simulated distance. The KYA score is a fixed example. The signature and key binding are checked in the browser.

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

The [ledger](../src/core/ledger.ts) prices the accepted basket twice. The illustrative aggregator adds a flat $20.00 buyer fee and separately rounds 28% of the subtotal to the nearest cent for merchant commission. On a $52.00 basket the buyer saves $20.00 and the merchants retain an extra $14.56 with direct checkout. The rejected quote has its own fee and cancellation terms. Neither sets the aggregator assumptions.

## Trust boundary

The sample signs real data with temporary keys. It models the holder, merchant and payer in one tab. Merchant identities, distances, settlement addresses and trust scores are illustrative. Signatures prove consistency with those keys, without attesting to a real business or an on-chain transfer. The model cannot change the signed limits, supply a payment signature or bypass Intent Diff.

## Studio comparison and public discovery

The optional workshop comparison reads the single approved studio listing. It ranks eligible offers by total after applying the same budget, distance, time and cancellation checks used for checkout. A named studio request narrows the candidates to that listing. Rechecking the compared catalog and public offer prevents stale selection before the simulated receipt. A failed comparison never expands the authorized budget.

A studio visit can preserve an unsigned draft for 30 minutes in the current tab. The normalized fields include spending and walking limits, start time, cancellation policy, dinner-only selection and whether the studio was named. Returning re-parses these constraints and requires a new decision. No model credentials, messages or signatures are saved with the draft.

Merchant Builder separates local file verification from public discovery. The public check uses the checkout’s existing approved network address. It validates the merchant manifest, network and pricing over HTTPS and requires visible wildcard CORS headers on all three responses. On a separate origin, a host must also expose that response header for the browser to inspect it. Unlisted networks remain local previews. The check cannot register a new merchant or publish files.
