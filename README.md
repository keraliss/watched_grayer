# SIMKL Watched Grayer (Netflix, Hotstar, Hoichoi, Prime Video)

Browser extension for Chrome, Firefox and Safari that signs into SIMKL, syncs your watched history, and dims matching titles on Netflix, Disney+ Hotstar, Hoichoi and Amazon Prime Video (primevideo.com, plus amazon.in and amazon.com under /gp/video).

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
4. Open [lib/simkl.js](lib/simkl.js) and replace `PASTE_YOUR_SIMKL_CLIENT_ID_HERE`

## Load locally

### Chrome

1. Open `chrome://extensions`
2. Enable Developer mode
3. Click Load unpacked
4. Select this folder

### Firefox

1. Open `about:debugging#/runtime/this-firefox`
2. Click Load Temporary Add-on
3. Choose [manifest.json](manifest.json)

### Safari (macOS)

Safari only loads extensions that live inside a macOS app, so the extension is wrapped
with Apple's converter. One-time setup:

1. Install **Xcode** from the App Store (the Command Line Tools alone are not enough),
   open it once, and run `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer`
2. In Safari: Settings > Advanced > tick **Show features for web developers**
3. In Safari: Settings > Developer > tick **Allow unsigned extensions**
   (Safari turns this off every time it quits, so re-tick it after a restart)

Build and install:

1. Run `scripts/build-safari.sh` from this folder. It creates the Xcode project in
   `~/Library/Developer/SafariExtensionBuilds/`, builds the app, and opens it
2. In Safari: Settings > Extensions > enable **Watched Grayer**
3. Click the extension, choose **Always Allow on These Websites** (or allow it per site)
   so it can read Netflix, Hotstar, Hoichoi, Prime Video and the SIMKL API
4. Open the popup and click **Connect SIMKL**. Safari has no OAuth popup API, so a tab
   opens with a short code: enter it at simkl.com/pin and the tab finishes the sign-in

After editing the extension, run the script again and reload the extension in Safari.
The script also works for other extension folders:
`scripts/build-safari.sh /path/to/extension "App Name" local.you.appname`

## Files

- [manifest.json](manifest.json): MV3 manifest and script wiring
- [background.js](background.js): auth, sync, messaging, and alarms
- [content.js](content.js): Netflix, Hotstar, Hoichoi and Prime Video card scanning and watched styling
- [content.css](content.css): gray-out and badge styles
- [auth/signin.html](auth/signin.html): SIMKL PIN sign-in, used in Safari
- [scripts/build-safari.sh](scripts/build-safari.sh): wraps and builds the Safari app
- [token-helper.html](token-helper.html): standalone page to fetch a SIMKL access token manually
- [popup/popup.html](popup/popup.html): popup UI markup
- [popup/popup.js](popup/popup.js): popup interactions
- [lib/simkl.js](lib/simkl.js): SIMKL OAuth and API helpers
- [lib/matcher.js](lib/matcher.js): normalization and fuzzy matching
- [lib/storage.js](lib/storage.js): storage wrappers and defaults

## Token Helper

Use [token-helper.html](token-helper.html) if the extension popup login is flaky.

1. Serve the repo locally, for example with `python3 -m http.server 4173`
2. Open `http://localhost:4173/token-helper.html`
3. Put that exact URL into your SIMKL app's Redirect URI
4. Login on the helper page and copy the returned token
5. Paste the token into the popup's `Use existing access token` field

## Known follow-up work

- Verify Hotstar’s current card markup in DevTools and tighten selectors in [content.js](content.js)
- Add real PNG icons if you want store-ready packaging
- Test MV3 Firefox behavior and add a browser polyfill if your target version needs it
