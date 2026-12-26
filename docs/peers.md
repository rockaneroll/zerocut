# Calling a merchant or concierge

A publisher binds a specific origin in `allowed_peers` and a specific network URL in `links.json` under `networks.dowhat.merchant`. Only an exact match is accepted. Use HTTPS and a trusted public DNS name. For local demos, both pages must run on loopback and the second origin needs an explicit non-privileged port.

On **Connect merchant**, the browser reads the peer's public manifest, the named network and its pricing. Each JSON response has a 32 KiB limit and a 2.5 second timeout. The local runtime evaluates the declared read-only quote. It executes no downloaded script. **Use in checkout** invokes the same validator on the local builder output.

## Inbound calls

Read the site's `agent-manifest.json` via CORS. Its `webmcp` descriptor names a tool with an empty object as input. A WebMCP client can call it directly. A merchant kit's front tool returns the public quote in integer cents.

A configured peer may also load the ZeroCut page in a frame and call the concierge after it loads. Use the exact HTTPS origin as `targetOrigin`. Check the reply's source, origin and request ID before reading `result`. An invalid request receives no reply. Allow one outstanding request and set a timeout.

```js
frame.contentWindow.postMessage({ id: "trial_1", name: manifest.webmcp.name, input: {} }, origin)
```

The reply includes the matching ID and a fresh simulation result with total cents, selected node, conflict and verification status. It cannot access the user's current selection, key or payment credentials.
