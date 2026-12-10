importScripts("lib/browser.js", "lib/storage.js", "lib/matcher.js", "lib/simkl.js");

const SYNC_ALARM_NAME = "simkl-sync";
const SYNC_INTERVAL_MINUTES = 360;
const IGNORE_MENU_ID = "simkl-ignore-match";
const SITE_PATTERNS = [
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
    await storageApi.setSyncState({ status: "error", error: error.message || "Sync failed." });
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

async function signIn() {
  const auth = await simklApi.signIn();
  await storageApi.setAuth(auth);
  await storageApi.setSyncState({ status: "syncing", error: null });

  try {
    await simklApi.fetchProfile(auth.accessToken);
  } catch (error) {
    await storageApi.setSyncState({
      status: "error",
      error: "Connected, but failed to load your SIMKL profile."
    });
  }

  try {
    await syncWatchedData({ force: true });
  } catch (error) {
    await storageApi.setSyncState({
      status: "error",
      error: error.message || "Connected, but first sync failed."
    });
  }

  return auth;
}

async function signOut() {
  await storageApi.clearAll();
  await notifyWatchedDataUpdated();
}

async function setAccessToken(accessToken) {
  const auth = {
    accessToken,
    tokenType: "Bearer",
    createdAt: new Date().toISOString()
  };

  await storageApi.setAuth(auth);
  await storageApi.setSyncState({ status: "syncing", error: null });

  try {
    await simklApi.fetchProfile(auth.accessToken);
  } catch (error) {
    await storageApi.setSyncState({
      status: "error",
      error: "Token saved, but profile lookup failed."
    });
  }

  try {
    await syncWatchedData({ force: true });
  } catch (error) {
    await storageApi.setSyncState({
      status: "error",
      error: error.message || "Token saved, but watched-history sync failed."
    });
  }

  return auth;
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
          await storageApi.setSyncState({
            status: "error",
            error: error.message || "Sync failed."
          });
          return { ok: false, error: error.message || "Sync failed." };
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

  handler()
    .then(sendResponse)
    .catch(async (error) => {
      if (error?.status === 401) {
        await storageApi.setSyncState({
          status: "error",
          error: "SIMKL session expired. Please sign in again."
        });
      }

      sendResponse({
        ok: false,
        error: error?.message || "Unexpected error."
      });
    });

  return true;
});
