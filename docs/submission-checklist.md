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

- [ ] Check the public [source](https://github.com/rockaneroll/zerocut), Apache license and quickstart while signed out.
- [ ] Compare the single GitHub Pages artifact with the reviewed build, including the nested `merchant/` directory and both sets of manifests and networks. Test [checkout](https://rockaneroll.github.io/zerocut/) and [Oak & Pine](https://rockaneroll.github.io/zerocut/merchant/) at 390, 768 and 1280 pixels, including both directions, changed quotes and simulated receipts. Follow the [shared-origin checks](peers.md).
- [ ] Verify HTTPS, media types, wildcard CORS on each public JSON file, the early CSP and referrer policy. Check console errors and failed requests.
- [ ] Run both public checks from a clean shell without provider keys. Record the exact results, including any skipped model checks. Keep paid tests separate.

```sh
node "$AGENTIC_WEB_DIR/conformance/check_site.mjs" https://rockaneroll.github.io/zerocut/
node "$AGENTIC_WEB_DIR/conformance/check_site.mjs" https://rockaneroll.github.io/zerocut/merchant/
```

- [ ] After approval, make the video public on YouTube and test playback while signed out. Include the video link, at least one screenshot and the community tool `zerocut-init` in the [challenge submission](https://cognizant-agenticweb.devpost.com/rules).
- [ ] Prepare the Devpost form with the public site and repository URLs, video, screenshots, setup steps and simulation limits. Check each link while signed out. Obtain final approval before submitting.
