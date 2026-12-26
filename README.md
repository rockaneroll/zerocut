# ZeroCut

A merchant paying 20%–35% in platform commissions can lose a large share of each sale, while a customer may discover a surge fee only at checkout. ZeroCut turns an independent restaurant, service, venue or parking website into an agent-ready storefront with 0% platform commission in a browser simulation.

## Try a night out

Use Node 26.15.1 LTS and its bundled npm. From the repository root, run the following commands.

```sh
npm ci
npm exec --offline -- playwright install chromium --only-shell
npm run check
npm start
```

Open the printed address and select **Run demo**. The browser handles discovery, signing, conflict detection and simulated settlement without a key or a remote service. The check runs type checking, lint, a static build, unit and Chromium tests, and manifest and CORS checks. On a minimal Linux installation, install Chromium's system dependencies as well.

Tonight's request covers three hours of dinner and nearby parking, strictly under $60 with free cancellation. The default start is 7 PM local time. For late requests the browser leaves a full minute for authorization and rounds the start up to a whole minute.

| Simulated outcome | Legacy platform | ZeroCut |
| --- | ---: | ---: |
| Dinner and parking | $38 + $14 | $38 + $14 |
| Event fee | $20 | $0 |
| Customer total | $72 | $52 |
| Commission on the $52 sale | 28% | 0% |
| Combined merchant proceeds | $37.44 | $52 |

These are illustrative prices. The customer saves $20 and the merchants retain an additional $14.56. Open **Intent Diff** to see why Arena Garage failed, then inspect the HTTP headers and both signed receipts. Every run uses fresh keys and identifiers. No real reservation or transfer takes place.

## How the browser makes the decision

```mermaid
flowchart LR
  A[Signed spending mandate] --> B[DoWhat]
  B --> C[Ember Kitchen + Arena Garage]
  C --> D{Intent Diff}
  D -->|Over budget, surge and no cancellation| E[Conflict Report]
  E --> F[Ember Kitchen + KarPak Harbor Lot]
  F --> D
  D -->|All checks pass| G[x402 quote and booking]
  G --> H[Verified receipts]
```

1. **Discover.** The [site manifest](public/agent-manifest.json) indexes four resolved Open Agentic Web networks. The [browser runtime](src/runtime.ts) uses a bounded [peer allowlist](docs/peers.md) and rejects unexpected fields, tools and links. The [link map](public/links.json) identifies the optional merchant peer. WebMCP exposes the read-only `zerocut_night_out` tool with an empty object as input. A local registry handles unsupported browsers.
2. **Delegate.** The [mandate engine](src/core/mandate.ts) uses WebCrypto P-256 and ES256 for a local AP2 open checkout mandate profile. It binds a temporary DoWhat public key, a simulated KYA identity and trust score, a unique ID, expiry and constraints. The score is a fixture. This demo implements a single checkout constraint type and omits production credential issuance and payment-provider integration.
3. **Compare.** Integer USD cents, the dinner and parking categories, distance within 500 meters, exact time window, offer validity, cancellation and fees are checked before authorization. A decline identifies each violated rule and the expected and observed terms. Only a policy conflict can trigger a different offer.
4. **Settle locally.** The [x402 v2 simulator](src/core/settlement.ts) encodes each 402 challenge, authorization and response in `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE` and `PAYMENT-RESPONSE`. The offer-and-receipt extension uses `offer-receipt` on the wire. The $0.01 query counts toward the total, leaving $51.99 for booking. Each signed receipt binds the accepted offer and mandate. Both legs commit together after verification. Failure discards staged results and a successful mandate cannot settle twice in that session.

## Optional model settings

**Model settings** accepts a Chat Completions, Messages or OpenRouter-compatible HTTPS base URL, model ID and key. Saving keeps the key in tab memory. After a successful demo, **Explain this run** sends the cost summary and credential directly to the selected provider. The provider must support browser requests and may charge for them. Its response cannot change a mandate or authorize payment. Clear the key or reload to forget it.

## Create a merchant node

Open **Merchant builder** to preview, validate and download six files, or run the local binary after the build. Choose a new output directory.

```sh
npm exec --offline -- zerocut-init --name "Oak & Pine" --type restaurant --price 18.50 --out ../oak-pine
```

Use `restaurant`, `service` or `parking`. Prices are positive USD amounts with up to two decimal places. Cancellation defaults to `free`. Pass `--cancellation none` for a non-refundable quote.

Both paths use the [same validator](src/discovery.ts). Place `agent-manifest.json`, the referenced `.network.json`, `links.json`, `webmcp.js`, `pricing.json` and `_headers` together on a static host. Load the quote tool with `<script src="./webmcp.js" defer></script>`. Hosts that ignore `_headers` must serve the public JSON with `Access-Control-Allow-Origin: *`. Pricing uses simulated addresses and six-decimal units. The snippet returns a read-only quote.

## Scope and license

The browser runtime, signed mandate engine, settlement simulator, inspector and merchant builder are available under [Apache-2.0](LICENSE). A future hosted KarPak service could provide real settlement, verified live nodes and managed storefront hosting. This repository contains the local simulation and has no billing integration.
