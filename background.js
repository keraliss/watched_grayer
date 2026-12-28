importScripts("lib/browser.js", "lib/storage.js", "lib/matcher.js", "lib/simkl.js");

const SYNC_ALARM_NAME = "simkl-sync";
const SYNC_INTERVAL_MINUTES = 360;
const IGNORE_MENU_ID = "simkl-ignore-match";
const SITE_PATTERNS = [
  "https://www.netflix.com/*",
  "https://hotstar.com/*",
  "https://www.hotstar.com/*",
  "https://hoichoi.tv/*",
  "https://www.hoichoi.tv/*",
  "https://www.primevideo.com/*",
  "https://primevideo.com/*",
  "https://www.amazon.in/gp/video/*",
  "https://www.amazon.com/gp/video/*"
];
const ext = globalThis.chrome || globalThis.browser;

function setupContextMenu() {
  if (!ext.contextMenus) {
    return;
  }

  ext.contextMenus.removeAll(() => {
    ext.contextMenus.create({
      id: IGNORE_MENU_ID,
      title: "Watched Grayer: wrong match, ignore this title",
      contexts: ["image", "link", "page"],
      documentUrlPatterns: SITE_PATTERNS
    });
  });
}

ext.contextMenus?.onClicked.addListener((info, tab) => {
  if (info.menuItemId === IGNORE_MENU_ID && tab?.id) {
    browserApi.tabs.sendMessage(tab.id, { type: "IGNORE_LAST_CARD" }).catch(() => {});
  }
});

function setTabBadge(tabId, count) {
  if (!ext.action || tabId == null) {
    return;
  }

  ext.action.setBadgeBackgroundColor({ tabId, color: "#4b5563" });
  ext.action.setBadgeText({ tabId, text: count > 0 ? String(count) : "" });
}

async function syncInBackground() {
  try {
    const auth = await storageApi.getAuth();
    if (!auth?.accessToken) {
      return;
    }
    await storageApi.setSyncState({ status: "syncing", error: null });
    await syncWatchedData();
    await storageApi.setSyncState({ status: "idle", error: null });
  } catch (error) {
    await recordFailure(error, "Sync failed.");
  }
}

async function notifyWatchedDataUpdated() {
  const tabs = await browserApi.tabs.query({ url: SITE_PATTERNS });

  await Promise.all(
    tabs.map(async (tab) => {
      if (!tab.id) {
        return;
      }

      try {
        await browserApi.tabs.sendMessage(tab.id, { type: "WATCHED_DATA_UPDATED" });
      } catch (error) {
        // Ignore tabs that do not have an active content script yet.
      }
    })
  );
}

async function syncWatchedData(options = {}) {
  const force = Boolean(options.force);
  const auth = await storageApi.getAuth();

  if (!auth?.accessToken) {
    throw new Error("Sign in to SIMKL before syncing.");
  }

  const watchedData = await simklApi.fetchAndStoreWatchedData(auth.accessToken, { force });
  await notifyWatchedDataUpdated();
  return watchedData;
}

// Records a failed request. A 401 means SIMKL does not accept the token, so it is dropped
// and the popup goes back to "Not connected" with the reason. Settings are kept.
async function recordFailure(error, fallback, rejectedMessage) {
  const rejected = error?.status === 401;
  const message = rejected
    ? rejectedMessage || "SIMKL no longer accepts the saved sign-in. Connect again."
    : error?.message || fallback;

  if (rejected) {
    await storageApi.setAuth(null);
    await storageApi.setProfile(null);
  }

  await storageApi.setSyncState({ status: "error", error: message });
  return message;
}

// Saves the token first, because SIMKL delivers a PIN token only once, then checks it.
// Throws only when SIMKL rejects the token. Other failures leave it saved for a retry.
async function connectWithToken(auth, rejectedMessage) {
  await storageApi.setAuth(auth);
  await storageApi.setPendingPin(null);
  await storageApi.setSyncState({ status: "syncing", error: null });

  try {
    try {
      await simklApi.fetchProfile(auth.accessToken);
    } catch (error) {
      if (error?.status === 401) {
        throw error;
      }
      // The name is cosmetic, so still try the sync.
    }
    await syncWatchedData({ force: true });
  } catch (error) {
    const message = await recordFailure(
      error,
      "Connected, but the first sync failed.",
      rejectedMessage
    );
    if (error?.status === 401) {
      throw new Error(message);
    }
  }

  return auth;
}

async function signIn() {
  let auth;
  try {
    auth = await simklApi.signIn();
  } catch (error) {
    // The popup closes when the sign-in window opens, so keep the reason for next time.
    await storageApi.setSyncState({
      status: "error",
      error: error?.message || "Sign-in failed."
    });
    throw error;
  }

  return connectWithToken(auth, "SIMKL rejected the token it just issued. Try connecting again.");
}

// PIN sign-in lives here so that both the sign-in tab and the popup can finish it.
let pinCheckInFlight = null;

function checkPendingPin() {
  // The token is delivered once, so two callers must share a single request.
  pinCheckInFlight ||= runPinCheck().finally(() => {
    pinCheckInFlight = null;
  });
  return pinCheckInFlight;
}

async function runPinCheck() {
  const auth = await storageApi.getAuth();
  if (auth?.accessToken) {
    return "connected";
  }

  const pin = await storageApi.getPendingPin();
  if (!pin) {
    return "none";
  }

  if (Date.now() >= pin.expiresAt) {
    await storageApi.setPendingPin(null);
    return "expired";
  }

  const { accessToken, gone } = await simklApi.checkPin(pin.userCode);
  if (accessToken) {
    await connectWithToken(
      { accessToken, tokenType: "Bearer", createdAt: new Date().toISOString() },
      "SIMKL approved the code but rejected the token it issued. Revoke this app under " +
        "Connected Apps on simkl.com, then connect again."
    );
    return "connected";
  }

  if (gone) {
    await storageApi.setPendingPin(null);
    return "expired";
  }

  return "pending";
}

async function startPin() {
  // An earlier code may already be approved, for example when the sign-in tab was closed.
  const status = await checkPendingPin().catch(() => "none");
  if (status === "connected") {
    return { status };
  }

  const { expiresIn, ...pin } = await simklApi.requestPin();
  const pending = { ...pin, expiresAt: Date.now() + expiresIn * 1000 };
  await storageApi.setPendingPin(pending);
  await storageApi.setSyncState({ status: "idle", error: null });
  return { status: "pending", pin: pending };
}

async function signOut() {
  await storageApi.clearAll();
  await notifyWatchedDataUpdated();
}

async function setAccessToken(input) {
  const accessToken = String(input || "")
    .trim()
    .replace(/^Bearer\s+/i, "")
    .replace(/^["']+|["']+$/g, "");

  if (/^[A-Z0-9]{4,8}$/i.test(accessToken)) {
    throw new Error(
      "That looks like the short sign-in code, not an access token. Enter it at simkl.com/pin."
    );
  }

  return connectWithToken(
    { accessToken, tokenType: "Bearer", createdAt: new Date().toISOString() },
    "SIMKL rejected this token. A client ID, a client secret or a token from another app does " +
      "not work here. Use Connect SIMKL instead."
  );
}

async function initAlarm() {
  await browserApi.alarms.clear(SYNC_ALARM_NAME);
  await browserApi.alarms.create(SYNC_ALARM_NAME, {
    periodInMinutes: SYNC_INTERVAL_MINUTES
  });
}

browserApi.runtime.onInstalled.addListener(async () => {
  setupContextMenu();
  await initAlarm();
  // Refresh stored data on install/update so new fields (status, progress) are populated.
  await syncInBackground();
});

browserApi.runtime.onStartup?.addListener(async () => {
  await initAlarm();
});

browserApi.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== SYNC_ALARM_NAME) {
    return;
  }

  await syncInBackground();
});

browserApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const handler = async () => {
    switch (message?.type) {
      case "PAGE_STATS": {
        setTabBadge(sender.tab?.id, Number(message.dimmed) || 0);
        return { ok: true };
      }

      case "AUTH_START": {
        const auth = await signIn();
        return { ok: true, auth };
      }

      case "AUTH_PIN_START": {
        return { ok: true, ...(await startPin()) };
      }

      case "AUTH_PIN_CHECK": {
        return { ok: true, status: await checkPendingPin() };
      }

      case "AUTH_SIGN_OUT": {
        await signOut();
        return { ok: true };
      }

      case "AUTH_SET_TOKEN": {
        const auth = await setAccessToken(message.accessToken);
        return { ok: true, auth };
      }

      case "SYNC_NOW": {
        await storageApi.setSyncState({ status: "syncing", error: null });

        try {
          const result = await syncWatchedData({ force: true });
          await storageApi.setSyncState({ status: "idle", error: null });
          return { ok: true, watchedData: result };
        } catch (error) {
          return { ok: false, error: await recordFailure(error, "Sync failed.") };
        }
      }

      case "GET_WATCHED_DATA": {
        const watchedData = await storageApi.getWatchedData();
        const settings = await storageApi.getSettings();
        return { ok: true, watchedData, settings };
      }

      case "GET_STATE": {
        const [auth, profile, syncState, settings, watchedData] = await Promise.all([
          storageApi.getAuth(),
          storageApi.getProfile(),
          storageApi.getSyncState(),
          storageApi.getSettings(),
          storageApi.getWatchedData()
        ]);

        return {
          ok: true,
          state: {
            auth,
            profile,
            syncState,
            settings,
            watchedData
          }
        };
      }

      case "UPDATE_SETTINGS": {
        const nextSettings = await storageApi.updateSettings(message.settings || {});
        await notifyWatchedDataUpdated();
        return { ok: true, settings: nextSettings };
      }

      default:
        return { ok: false, error: "Unknown message type." };
    }
  };

  const reply = handler().catch((error) => ({
    ok: false,
    error: error?.message || "Unexpected error."
  }));

  // Safari and Firefox (the `browser` namespace) expect the listener to return a Promise;
  // Safari does not reliably deliver async sendResponse calls from a service worker.
  // Chrome only supports the sendResponse + `return true` style.
  if (globalThis.browser?.runtime?.onMessage) {
    return reply;
  }

  reply.then(sendResponse);
  return true;
});
