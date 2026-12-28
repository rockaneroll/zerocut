# ZeroCut

Local merchants pay commissions on each sale. Buyers can face surprise fees at checkout. ZeroCut lets a browser concierge compare offers across merchant sites, reject changes to signed terms and simulate a direct booking with 0% platform commission.

[Run the checkout](https://rockaneroll.github.io/zerocut/) · [Visit Oak & Pine](https://rockaneroll.github.io/zerocut/merchant/)

Choose **Run demo** without a key, or follow **Visit Oak & Pine** and return with **Pair with dinner at ZeroCut**. Review the $13.75 studio offer and choose **Connect merchant**. Dinner and the workshop total $51.75. All payments and bookings are simulated.

For a stricter test, ask for “Dinner and a workshop tomorrow at 7 pm under $52, within 250 m, free cancellation”. The built-in offers fail. Choose **Compare with Oak & Pine** to check the published $51.75 option at 180 m, then confirm or decline. Naming the studio excludes other workshops. Visiting the studio keeps normalized limits for up to 30 minutes in the same tab. Returning requires a fresh review.

Dinner can start from 5 pm through 9 pm in the browser’s local time. The simulated workshop begins 90 minutes later and lasts 90 minutes. The demo prices one guest. Live seat availability is unknown.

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

Open `http://127.0.0.1:4173` and select **Run demo**. This one-click simulation always runs locally, even with a model configured. For a guided tour, follow the [110-second walkthrough](docs/demo-script.md).

## Ask the concierge

Select **Try example** to fill an editable request without sending or signing it. Or, in **Ask DoWhat**, enter “Dinner and a print workshop tonight, under $60, free cancellation, within 500 m” and select **Send**. With no key, the browser runs a labeled local simulation. Review the merchant, total and terms. Choose **Confirm booking** to complete the simulation or cancel to leave the balance untouched.

Try “Dinner only, no workshop, tomorrow at 6:30 pm under $55.25” or “Dinner and a workshop under $55, within 350 m”. Read the proposed limits before sending. Dinner alone excludes the second item. To include another item, name the matching workshop, service or parking option. Requests accept today or tomorrow, local clock times, strict USD caps to the cent and walking limits in whole meters or equivalent kilometers. Tomorrow defaults to 7 PM. Plans last three hours. Omitted price, walking and cancellation limits keep the current control values. Ambiguous or unsupported shopping terms prompt clarification. While a request is visible, **Review locally** checks that draft with no model call. **Clear request** restores the prior limits and the one-click demo.

To test a change, select **Try example**, **Review locally**, then **Price rises $1** in the confirmation dialog. The new $53 total is still under $55. Confirm to see the rejection, then open **Intent Diff** to compare the quoted and changed amounts. The same check protects the $51.75 studio basket. A connected merchant is read again before signing and before settlement.

For a model-driven concierge, open **Model (BYOK)** and save a trusted endpoint, model ID and key for this tab. **Send** shares your request, signed limits, published instructions and action results, including offer details, with the selected router. The model can read offers, ask the browser to evaluate them and propose a booking. Only you can confirm it. If the router fails before approval, a local comparison can still run without booking.

**Explain this run** shares the completed cost summary with that router. Provider charges may apply. Credentials go only to the selected router. **Clear key** or reload to forget them. Saving a profile checks the preset provider and base URL locally. It does not test the key or contact a router. This build accepts only the three preset addresses. Use `npm run dev` on loopback for a trusted custom HTTPS endpoint with browser access. Authentication, access, endpoint, rate limit, timeout and connection failures have separate messages. Failed requests never retry automatically.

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

Choose **Adjust comparison fees** to vary the buyer fee and commission after checkout. The signed mandate, rejected offer and receipt stay unchanged. **Reset fees** restores the example. **Test a $1 price rise** opens a fresh local confirmation with a simulated change selected.

### Fee examples

The 28% commission and $20 buyer fee are adjustable examples. At 300 identical orders, $52 × 28% gives $14.56 per order and $4,368 in gross commission avoided across both merchants per month. Calculate each order in cents before multiplying. The buyer fee is separate. Actual earnings depend on demand, processing charges and operating costs.

Public benchmarks checked 2026-12-28 include [DoorDash US Marketplace](https://merchants.doordash.com/en-us/products/marketplace), which lists restaurant delivery commissions of 15%, 25% and 30%, and [Airbnb service fees](https://www.airbnb.com/help/article/1857), which describes a typical 20% fee for experiences. These rates cover different services. Neither source prices this combined basket.

### Try different limits

Change a spending or walking limit, or the cancellation policy, to review another plan. A connected merchant is checked again before signing.

- Set **Spend under** to $45. Neither offer qualifies. The run stops at $0.00.
- Restore $60 and set **Max walk** to 250 m. Harbor Press is too far.
- Set **Free cancellation** to Optional. A fee-free prepaid workshop at Central Press costs $12.00, 160 m away. The direct total is $50.00.

### Checkout screenshots

Run `npm run screenshots` and open the printed file URL. The local gallery shows the completed split receipts, rejection stamp and verification seal at desktop (1280 px), tablet (768 px) and mobile (390 px) widths. It captures the current build in a fresh temporary folder. Each run has a new receipt ID.

## Try your own merchant

Open **Merchant Builder**, enter a name and a positive USD price, choose a business type and select **Use in checkout**. A restaurant replaces dinner. A local service or parking lot replaces the workshop. Use **Remove merchant** to return to the built-in catalog.

Select **Download storefront ZIP** to include a sample page and stylesheet with the six node files. Unzip it, then select all eight files in **Check the downloaded files or published offer**. The browser recreates the same offer and compares every byte locally. To generate the same folder from the command line, add `--storefront` to the command below. This check covers the downloaded files only. The sample publishes a read-only offer and makes no booking or model request.

To test public discovery, choose **Try the Oak & Pine example**, open **Check the downloaded files or published offer** and choose **Check published offer**. The browser reads the approved merchant’s manifest, network and pricing, checks HTTPS and wildcard CORS and compares the terms with your form. Try changing the price by a cent to see a mismatch. The check sends no form values and uploads no files. A new merchant needs HTTPS hosting and approval of its exact network URL before it can be discovered here.

For the two-site demo, leave the checkout running. In a second terminal, run `npm run merchant` and open `http://127.0.0.1:4174/`. Choose **Pair with dinner** on Oak & Pine. The checkout looks up the merchant name in its own approved catalog. Review the address, select **Connect merchant**, then **Run demo**. The studio session adds $13.75 to the $38 dinner. [Preparing two static sites](docs/peers.md) covers HTTPS packaging.

To try your own cross-origin kit instead, stop the studio preview and keep the checkout running. In a second terminal at the repository root, generate an independent node in a new directory and start its local preview.

```sh
npm exec --offline -- zerocut-init --name "Oak & Pine" --type service --price 13.75 --out ../oak-pine
npm run peer -- ../oak-pine
```

In **Merchant Builder**, paste `http://127.0.0.1:4174/shop_oak_pine` into **Approved merchant URL**. Choose **Connect merchant**, then run checkout with the default limits. The direct total is $51.75. The preview serves three validated JSON documents from memory. Restart it and reconnect to refresh a changed quote.

For other kits, use `--type restaurant` or `--type parking`. The default is free cancellation. The simulated walk for services and parking defaults to 180 m. Use `--distance 300` to set another whole-meter value. Pass `--cancellation none` for a non-refundable offer. Other names require their own [approved network binding](docs/peers.md). Both the form and CLI produce a manifest, network, WebMCP snippet, x402 prices, link map and CORS rules.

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

To check the production build, follow the [submission checklist](docs/submission-checklist.md) to install the external checker, then run `npm run preflight`. This includes the full project checks and an official Stage 1 browser run on a local port.

## License and scope

The runtime, verifier, simulator, interface and merchant generator use [Apache-2.0](LICENSE). A future hosted KarPak service could provide live settlement, verified node discovery and managed storefront hosting. There is no live billing integration here.
