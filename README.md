# ZeroCut

Local merchants pay commissions on each sale. Buyers can face surprise fees at checkout. ZeroCut lets a browser concierge compare offers across merchant sites, reject changes to signed terms and simulate a direct booking with 0% platform commission.

## Run a checkout

Use Node.js 26.15.1 LTS and its bundled npm. With nvm installed, run these commands from a Git checkout.

```sh
nvm install 26.15.1
nvm use 26.15.1
npm ci
npm exec --offline -- playwright install chromium --only-shell
npm run check
npm start
```

Initial setup needs network access for missing packages and browser files. On minimal Linux systems, add `--with-deps` to the browser installation command to install system libraries. The check covers types, lint, the static build, unit and browser tests, public manifests, CORS and source hygiene.

Open `http://127.0.0.1:4173` and select **Run demo**. No API key or remote service is needed. For a guided tour, follow the [110-second walkthrough](docs/demo-script.md).

## One basket, two receipts

Tonight's three-hour plan pairs dinner at Ember Kitchen with a print workshop. The default mandate requires free cancellation, a walk of at most 500 m and a total strictly below $60. Central Press adds $20 and refuses refunds. **Intent Diff** blocks that offer. The concierge finds a compliant workshop at Harbor Press, 320 m away.

Both columns price the **same accepted basket**. The illustrative aggregator assumes a flat $20.00 buyer fee and a 28% merchant commission. These assumptions are independent of Central Press and its rejected quote. Only the direct booking is simulated.

| USD | Legacy Aggregator | ZeroCut Direct |
| --- | ---: | ---: |
| Set dinner | $38.00 | $38.00 |
| Print workshop | $14.00 | $14.00 |
| Subtotal | $52.00 | $52.00 |
| Platform fee paid by buyer | $20.00 | $0.00 |
| **Buyer pays** | **$72.00** | **$52.00** |
| Commission on subtotal | 28% × $52.00 = $14.56 | 0% = $0.00 |
| **Merchants keep** | **$37.44** | **$52.00** |

The buyer saves $20.00 on fees. The merchants retain $14.56 more from the sale. Open **BLOCKED** for the cited violations and **Verified receipt** for both signatures.

Change any control to sign a new mandate. Select **Run again** to apply it.

- Set **Spend under** to $45. Neither offer qualifies. The run stops at $0.00.
- Restore $60 and set **Max walk** to 250 m. Harbor Press is too far.
- Set **Free cancellation** to Optional. A fee-free prepaid workshop at Central Press costs $12.00, 160 m away. The direct total is $50.00.

### Checkout screenshots

Run `npm run screenshots` and open the printed file URL. The local gallery shows the completed split receipts, rejection stamp and verification seal at desktop (1280 px), tablet (768 px) and mobile (390 px) widths. It captures the current build in a fresh temporary folder. Each run has a new receipt ID.

## Try your own merchant

Open **Merchant Builder**, enter a name and a positive USD price, choose a business type and select **Use in checkout**. A restaurant replaces dinner. A local service or parking lot replaces the workshop. Use **Remove merchant** to return to the built-in catalog.

For a real cross-origin request, keep the checkout running. In a second terminal at the repository root, generate an independent node in a new directory and start its local preview.

```sh
npm exec --offline -- zerocut-init --name "Oak & Pine" --type service --price 13.75 --out ../oak-pine
npm run peer -- ../oak-pine
```

In **Merchant Builder**, paste `http://127.0.0.1:4174/shop_oak_pine` into **Approved merchant URL**. Choose **Connect merchant**, then run checkout with the default limits. The direct total is $51.75. The preview serves three validated JSON documents from memory. Restart it and reconnect to refresh a changed quote.

For other kits, use `--type restaurant` or `--type parking`. The default is free cancellation. Pass `--cancellation none` for a non-refundable offer. Other names require their own [approved network binding](docs/peers.md). Both the form and CLI produce a manifest, network, WebMCP snippet, x402 prices, link map and CORS rules.

## Browser protocol

```mermaid
flowchart LR
  A[DoWhat discovery] --> B[AP2 mandate]
  B --> C[x402 signed offer]
  C --> D{Intent Diff}
  D -->|Conflict| E[Block and report]
  E -->|Alternative available| C
  D -->|Accepted| F[KarPak simulation]
  F --> G[Two verified receipts]
```

The [architecture](docs/architecture.md) describes the local AP2 profile, cryptographic checks and x402 v2 offer-and-receipt exchange. Discovery can cross origins. Signing, evaluation and settlement run in the browser. No reservation, transfer or wallet connection occurs.

**Model (BYOK)** is optional. Save a trusted HTTPS endpoint, model and key in tab memory. Only **Explain this run** sends the summary and key to that provider. Browser access must be supported and provider charges may apply. The response cannot authorize payment. Select **Clear key** or reload to forget the credential.

## License and scope

The runtime, verifier, simulator, interface and merchant generator use [Apache-2.0](LICENSE). A future hosted KarPak service could provide live settlement, verified node discovery and managed storefront hosting. There is no live billing integration here.
