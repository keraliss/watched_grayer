(function (global) {
  const STORAGE_KEYS = {
    auth: "simkl_auth",
    profile: "simkl_profile",
    watchedData: "simkl_watched",
    settings: "simkl_settings",
    syncState: "simkl_sync_state"
  };

  const DEFAULT_SETTINGS = {
    enabled: true,
    showBadge: true,
    opacity: 0.35
  };

  const EMPTY_WATCHED_DATA = {
    normalizedTitles: [],
    rawTitles: [],
    imdbIds: [],
    items: [],
    updatedAt: null
  };

  const DEFAULT_SYNC_STATE = {
    status: "idle",
    error: null,
    lastSyncedAt: null
  };

  async function getKey(key, fallback) {
    const result = await browserApi.storage.local.get(key);
    return result[key] ?? fallback;
  }

  async function setKey(key, value) {
    await browserApi.storage.local.set({ [key]: value });
    return value;
  }

  function getDefaultSettings() {
    return { ...DEFAULT_SETTINGS };
  }

  function getEmptyWatchedData() {
    return { ...EMPTY_WATCHED_DATA };
  }

  function normalizeWatchedData(data) {
    const next = data || EMPTY_WATCHED_DATA;
    return {
      normalizedTitles: Array.isArray(next.normalizedTitles) ? next.normalizedTitles : [],
      rawTitles: Array.isArray(next.rawTitles) ? next.rawTitles : [],
      imdbIds: Array.isArray(next.imdbIds) ? next.imdbIds : [],
      items: Array.isArray(next.items) ? next.items : [],
      updatedAt: next.updatedAt || null
    };
  }

  const storageApi = {
    STORAGE_KEYS,
    getDefaultSettings,
    getEmptyWatchedData,
    normalizeWatchedData,

    async getAuth() {
      return getKey(STORAGE_KEYS.auth, null);
    },

    async setAuth(auth) {
      return setKey(STORAGE_KEYS.auth, auth);
    },

    async getProfile() {
      return getKey(STORAGE_KEYS.profile, null);
    },

    async setProfile(profile) {
      return setKey(STORAGE_KEYS.profile, profile);
    },

    async getWatchedData() {
      return normalizeWatchedData(await getKey(STORAGE_KEYS.watchedData, EMPTY_WATCHED_DATA));
    },

    async setWatchedData(watchedData) {
      return setKey(STORAGE_KEYS.watchedData, normalizeWatchedData(watchedData));
    },

    async getSettings() {
      return {
        ...DEFAULT_SETTINGS,
        ...(await getKey(STORAGE_KEYS.settings, DEFAULT_SETTINGS))
      };
    },

    async updateSettings(patch) {
      const current = await storageApi.getSettings();
      const next = {
        ...current,
        ...patch
      };

      await setKey(STORAGE_KEYS.settings, next);
      return next;
    },

    async getSyncState() {
      return {
        ...DEFAULT_SYNC_STATE,
        ...(await getKey(STORAGE_KEYS.syncState, DEFAULT_SYNC_STATE))
      };
    },

    async setSyncState(patch) {
      const current = await storageApi.getSyncState();
      const next = {
        ...current,
        ...patch
      };

      await setKey(STORAGE_KEYS.syncState, next);
      return next;
    },

    async clearAll() {
      await browserApi.storage.local.clear();
    }
  };

  global.storageApi = storageApi;
})(globalThis);
