# Calling a merchant or concierge

A publisher binds a specific origin in `allowed_peers` and a specific network URL in `links.json` under `networks.dowhat.merchant`. Only an exact match is accepted. Use HTTPS and a trusted public DNS name. For local demos, both pages must run on loopback and the second origin needs an explicit non-privileged port.

On **Connect merchant**, the browser reads the peer's public manifest, the named network and its pricing. Each JSON response has a 32 KiB limit and a 2.5 second timeout. The local runtime evaluates the declared read-only quote. It executes no downloaded script. **Use in checkout** invokes the same validator on the local builder output.

## Inbound calls

Read the site's `agent-manifest.json` via CORS. Its `webmcp` descriptor names a tool with an empty object as input. A WebMCP client can call it directly. A merchant kit's front tool returns the public quote in integer cents.

On a host that applies the original response headers, a configured cross-origin peer may also load the ZeroCut page in a frame and call the concierge after it loads. Use the exact HTTPS origin as `targetOrigin`. Check the reply's source, origin and request ID before reading `result`. An invalid request receives no reply. Allow one outstanding request and set a timeout.

```js
frame.contentWindow.postMessage({ id: "trial_1", name: manifest.webmcp.name, input: {} }, origin)
```

The reply includes the matching ID and a fresh simulation result with total cents, selected node, conflict and verification status. It cannot access the user's current selection, key or payment credentials.

## Host a merchant kit

For an existing website, place the six files together at the site root. Load `webmcp.js` on the merchant page with `<script src="./webmcp.js" defer></script>`. The concierge reads only JSON. Hosts that ignore `_headers` must set `Access-Control-Allow-Origin: *` on the public JSON and serve it as `application/json`.

For a standalone preview, choose **Download storefront ZIP** or add `--storefront` to the CLI. The folder includes `index.html`, `store.css` and a restrictive header policy for the sample. Use **Check the downloaded files or published offer** on the unmodified eight-file folder. This tests the quote schema, pricing, script and page against a fresh local build. It does not establish ownership, verify live CORS or grant permission to contact a new site. On a separate merchant origin also set `Access-Control-Expose-Headers: Access-Control-Allow-Origin` so the browser can read the CORS policy. Use **Check published offer** to test the approved HTTPS address against the current form. Download the latest kit if an older copy lacks the extra header.

The [local walkthrough](../README.md) uses separate ports on the same loopback address. The merchant URL ends in the network name, such as `/shop_oak_pine`. It identifies the network in the manifest. The browser requests the documents at the origin root.

For a different merchant site, update the origin in `allowed_peers` and the matching network URL in `links.json` before building. The browser rejects unapproved URLs, public IP literals and local network names. Public HTTPS peers also require browser support for `targetAddressSpace` set to `public`. If the browser cannot enforce that restriction, the connection stops. The local HTTP exception is restricted to explicitly permitted loopback peers called from a loopback page.

## GitHub Pages

[ZeroCut](https://rockaneroll.github.io/zerocut/) and [Oak & Pine](https://rockaneroll.github.io/zerocut/merchant/) share the same origin. Treat every project on that origin as trusted. A path allowlist limits application requests but cannot isolate scripts, cookies or storage across projects. Keep keys in tab memory. The published studio has a read-only quote assistant. It checks the public terms locally and can answer questions through a visitor's provider key.

Only the checkout directory can import the studio network at `/zerocut/merchant/shop_oak_pine`. The handoff is a regular link. The optional message channel accepts only the exact studio opener, a matching origin and the checkout's single-use request ID. A framed document stays hidden and does not start the application or register tools.

Pages ignores `_headers`. Both documents put a path-scoped CSP and `no-referrer` before any resources. Meta policies cannot enforce `frame-ancestors` or `nosniff`. The startup guard prevents interaction in frames but cannot stop the browser loading the document. Verify the actual media types and wildcard JSON CORS after each deployment. Root hosts retain the response headers.

Run `npm run build:pages -- ../release` with a new output directory. The [Pages workflow](../.github/workflows/pages.yml) publishes one artifact from the verified main commit. Checkout owns the root. The studio owns `merchant/`. Each directory contains its own HTML, scripts, manifest, links and networks. The checkout policy allows exactly three studio JSON files and excludes studio scripts. A deployment replaces both sites together.

## Other static hosts

Run `npm run merchant` alongside `npm start` for separate local origins. Oak & Pine publishes the same six files as the merchant kit and a standalone storefront. Its **Pair with dinner** link passes a network name to the checkout. An unknown name cannot set a URL. **Use approved address** fills the field from the checkout catalog. Only **Connect merchant** contacts the merchant from checkout. The checkout compares the complete Oak & Pine listing with its [local offer](../src/peer.ts) before import. A price or cancellation change stops the import even if both merchant files agree. Rebuild both sites together for a new advertised offer.

For an offline release rehearsal, supply two distinct, bare HTTPS origins in checkout and merchant order. These example names are placeholders.

```sh
npm run build:sites -- https://checkout.example https://studio.example
```

The command prints two new temporary directories. The checkout package binds the merchant origin in its manifest, link map and CSP. The studio package includes a return link to the supplied checkout origin and its own headers. No DNS lookup, upload or deployment is required. After approval, serve each folder at the root of its respective HTTPS origin and apply its `_headers` policy. The simulation uses illustrative x402 resources. It never sends a payment request to those addresses.
