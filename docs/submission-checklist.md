# Submission checklist

## Local rehearsal

- [ ] Follow the [quickstart](../README.md). Install Chrome or Chromium for the official checker. Set `CHROME` to the browser executable if it is outside the usual locations.
- [ ] Keep a separate, unmodified checkout of the [official checker](https://github.com/cognizant-ai-labs/agentic-web/tree/a5efcf59148eebb7f37a97874532f9f6d03637df/conformance). For a different location, set `AGENTIC_WEB_DIR` to the root of that checkout.

```sh
mkdir -p "$HOME/.cache/zerocut"
export AGENTIC_WEB_DIR="$HOME/.cache/zerocut/agentic-web"
git clone https://github.com/cognizant-ai-labs/agentic-web.git "$AGENTIC_WEB_DIR"
git -C "$AGENTIC_WEB_DIR" checkout --detach a5efcf59148eebb7f37a97874532f9f6d03637df
npm run preflight
```

- [ ] Require exit code 0 and `Result: PASS`. Preflight runs `npm run check`, serves the resulting `dist/` with the production headers on a temporary loopback port and invokes the official checker with `--local-site`. It withholds provider keys. Record warnings and the skipped real model request with the result. A local pass leaves public HTTPS access and real provider compatibility unverified.
- [ ] Run the [110-second demo](demo-script.md) without a key, including refusal, rerouting and confirmation. Rehearse the [independent merchant](peers.md) on the second local origin.
- [ ] Use `npm run screenshots` to review the desktop, tablet and mobile screenshots. Record the [browser walkthrough](demo-script.md) in under two minutes. Include an English explanation by the entrant. Check captions, avoid third-party marks and leave out music. Keep credentials and personal information out of every frame.

## Owner approvals and public verification

- [ ] Approve permanent public repository access. Verify the source, license and quickstart from a signed-out browser.
- [ ] Approve a static host and HTTPS domain. Rerun local preflight and use the [two-site packaging command](peers.md) with the approved origins. Verify the manifest, link map and [header policy](../public/_headers) agree. Deploy only the reviewed checkout and merchant folders at their respective roots on hosts that apply `_headers` or configure equivalent response headers.
- [ ] Open the public URL in a fresh browser. Check that HTML, scripts, CSS, SVG and JSON have the correct media types. Check wildcard CORS on the manifest, links and networks. Verify CSP permits the intended peer and router origins and blocks other destinations.
- [ ] Set `PUBLIC_URL` to the final HTTPS checkout URL. Run the same checker from a clean shell without provider keys. Omit `--local-site` for the public check. Review the full result before submission. A live provider test needs separate approval and may incur charges.

```sh
node "$AGENTIC_WEB_DIR/conformance/check_site.mjs" "$PUBLIC_URL"
```

- [ ] After approval, make the video public on YouTube and test playback while signed out. Include the video link, at least one screenshot and the community tool `zerocut-init` in the [challenge submission](https://cognizant-agenticweb.devpost.com/rules).
- [ ] Prepare the Devpost form with the public site and repository URLs, video, screenshots, setup steps and simulation limits. Check each link while signed out. Obtain final approval before submitting.
