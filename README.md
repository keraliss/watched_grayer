# SIMKL Watched Grayer (Hotstar, Hoichoi, Prime Video)

Browser extension scaffold for Chrome and Firefox that signs into SIMKL, syncs your watched history, and dims matching titles on Disney+ Hotstar, Hoichoi and Amazon Prime Video (primevideo.com, plus amazon.in and amazon.com under /gp/video).

## What is included

- Manifest V3 scaffold with popup, background worker, shared helpers, and Hotstar content script
- Shared content-script matching that can work across Hotstar and Hoichoi
- SIMKL OAuth flow using `chrome.identity.launchWebAuthFlow`
- Watched-data sync and caching in `chrome.storage.local`
- Popup controls for sign-in, sync, enable toggle, badge toggle, opacity, and JSON data export
- MutationObserver-based DOM scanning with normalization and fuzzy title matching
- Status-aware matching: completed/dropped titles are dimmed by default, while watching, on-hold and plan-to-watch titles get colored badges (for example `Next S02E04`, `Planned`, `Watched · ★8`)
- Choose which SIMKL statuses to dim, and whether to dim or fully hide them
- Hover a dimmed poster to see it in full color
- Right-click a wrong match and choose "Watched Grayer: wrong match" to ignore that title
- Toolbar badge with the number of dimmed titles on the current tab, plus library and page stats in the popup
- Background syncs check `/sync/activities` first and only re-download the library when something changed

## Before loading the extension

1. Create a SIMKL developer app at `https://simkl.com/settings/developer`
2. Load this folder as an unpacked extension once so Chrome gives you an extension ID
3. Set the SIMKL redirect URI to `https://[EXTENSION_ID].chromiumapp.org/`
4. Open [lib/simkl.js](/home/keraliss/projects/extention/lib/simkl.js) and replace `PASTE_YOUR_SIMKL_CLIENT_ID_HERE`

## Load locally

### Chrome

1. Open `chrome://extensions`
2. Enable Developer mode
3. Click Load unpacked
4. Select `/home/keraliss/projects/extention`

### Firefox

1. Open `about:debugging#/runtime/this-firefox`
2. Click Load Temporary Add-on
3. Choose [manifest.json](/home/keraliss/projects/extention/manifest.json)

## Files

- [manifest.json](/home/keraliss/projects/extention/manifest.json): MV3 manifest and script wiring
- [background.js](/home/keraliss/projects/extention/background.js): auth, sync, messaging, and alarms
- [content.js](/home/keraliss/projects/extention/content.js): Hotstar card scanning and watched styling
- [content.css](/home/keraliss/projects/extention/content.css): gray-out and badge styles
- [token-helper.html](/home/keraliss/projects/extention/token-helper.html): standalone page to fetch a SIMKL access token manually
- [popup/popup.html](/home/keraliss/projects/extention/popup/popup.html): popup UI markup
- [popup/popup.js](/home/keraliss/projects/extention/popup/popup.js): popup interactions
- [lib/simkl.js](/home/keraliss/projects/extention/lib/simkl.js): SIMKL OAuth and API helpers
- [lib/matcher.js](/home/keraliss/projects/extention/lib/matcher.js): normalization and fuzzy matching
- [lib/storage.js](/home/keraliss/projects/extention/lib/storage.js): storage wrappers and defaults

## Token Helper

Use [token-helper.html](/home/keraliss/projects/extention/token-helper.html) if the extension popup login is flaky.

1. Serve the repo locally, for example with `python3 -m http.server 4173`
2. Open `http://localhost:4173/token-helper.html`
3. Put that exact URL into your SIMKL app's Redirect URI
4. Login on the helper page and copy the returned token
5. Paste the token into the popup's `Use existing access token` field

## Known follow-up work

- Verify Hotstar’s current card markup in DevTools and tighten selectors in [content.js](/home/keraliss/projects/extention/content.js)
- Add real PNG icons if you want store-ready packaging
- Test MV3 Firefox behavior and add a browser polyfill if your target version needs it
