(function (global) {
  const SIMKL_CLIENT_ID =
    "ae1fbf5dc66d0a47192e1ec1cbfd9d9c8c0bf56f7fc90196aa42bbeadbe91517";
  const AUTHORIZE_URL = "https://simkl.com/oauth/authorize";
  const TOKEN_URL = "https://api.simkl.com/oauth/token";
  const USER_SETTINGS_URL = "https://api.simkl.com/users/settings";

  function ensureClientId() {
    if (
      !SIMKL_CLIENT_ID ||
      SIMKL_CLIENT_ID === "PASTE_YOUR_SIMKL_CLIENT_ID_HERE"
    ) {
      throw new Error(
        "Add your SIMKL client ID in lib/simkl.js before signing in.",
      );
    }
  }

  async function apiRequest(url, options = {}) {
    // SIMKL sends no cache headers, so make sure polls and retries never see a stale reply.
    const response = await fetch(url, { cache: "no-store", ...options });
    if (!response.ok) {
      const text = await response.text();
      const error = new Error(
        text || `Request failed with ${response.status}.`,
      );
      error.status = response.status;
      throw error;
    }

    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("application/json")) {
      return response.json();
    }

    return response.text();
  }

  function randomVerifier() {
    const bytes = new Uint8Array(32);
    global.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  function base64UrlEncode(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = "";

    for (const byte of bytes) {
      binary += String.fromCharCode(byte);
    }

    return global.btoa(binary)
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/g, "");
  }

  async function pkceChallengeFromVerifier(verifier) {
    const data = new TextEncoder().encode(verifier);
    const digest = await global.crypto.subtle.digest("SHA-256", data);
    return base64UrlEncode(digest);
  }

  async function exchangeCodeForToken(code, verifier) {
    ensureClientId();

    const redirectUri = browserApi.identity.getRedirectURL();
    return apiRequest(TOKEN_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        code,
        client_id: SIMKL_CLIENT_ID,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
    });
  }

  async function fetchProfile(accessToken) {
    ensureClientId();

    const response = await apiRequest(withAppParams(USER_SETTINGS_URL), {
      headers: authHeaders(accessToken),
    });

    const user = response?.user || {};
    const avatarBase = user.account?.picture || user.avatar || "";
    const avatarUrl = avatarBase
      ? avatarBase.startsWith("http")
        ? avatarBase
        : `https://simkl.in${avatarBase}`
      : "";

    const profile = {
      username: user.name || user.username || "SIMKL user",
      avatarUrl,
    };

    await storageApi.setProfile(profile);
    return profile;
  }

  async function signIn() {
    ensureClientId();

    if (!browserApi.identity?.launchWebAuthFlow) {
      throw new Error(
        "This browser does not support OAuth sign-in. Paste an access token under Use existing access token.",
      );
    }

    const redirectUri = browserApi.identity.getRedirectURL();
    const verifier = randomVerifier();
    const challenge = await pkceChallengeFromVerifier(verifier);
    const authUrl = new URL(AUTHORIZE_URL);
    authUrl.searchParams.set("client_id", SIMKL_CLIENT_ID);
    authUrl.searchParams.set("redirect_uri", redirectUri);
    authUrl.searchParams.set("response_type", "code");
    authUrl.searchParams.set("code_challenge", challenge);
    authUrl.searchParams.set("code_challenge_method", "S256");

    const redirectResponse = await browserApi.identity.launchWebAuthFlow({
      url: authUrl.toString(),
      interactive: true,
    });

    const responseUrl = new URL(redirectResponse);
    const code = responseUrl.searchParams.get("code");
    if (!code) {
      throw new Error("SIMKL did not return an authorization code.");
    }

    const tokenPayload = await exchangeCodeForToken(code, verifier);
    const auth = {
      accessToken: tokenPayload.access_token,
      tokenType: tokenPayload.token_type || "Bearer",
      createdAt: new Date().toISOString(),
    };

    return auth;
  }

  const ACTIVITIES_URL = "https://api.simkl.com/sync/activities";
  const ALL_ITEMS_URL = "https://api.simkl.com/sync/all-items/";
  const SCHEMA_VERSION = 2;

  function withAppParams(url) {
    const next = new URL(url);
    next.searchParams.set("client_id", SIMKL_CLIENT_ID);
    next.searchParams.set("app-name", "watched-grayer");
    next.searchParams.set("app-version", browserApi.runtime.getManifest?.().version || "0");
    return next.toString();
  }

  function authHeaders(accessToken) {
    return {
      Authorization: `Bearer ${accessToken}`,
      "simkl-api-key": SIMKL_CLIENT_ID,
    };
  }

  function mediaOf(entry) {
    return entry?.movie || entry?.show || entry?.anime || {};
  }

  function normalizeEntry(entry, group, imdbBySimkl) {
    const media = mediaOf(entry);
    const title = media.title || "";
    const normalizedTitle = matcherApi.normalizeTitle(title);
    if (!title || !normalizedTitle) {
      return null;
    }

    const simklId = media.ids?.simkl ?? null;
    const imdbId = media.ids?.imdb || (simklId != null ? imdbBySimkl.get(simklId) : null) || null;

    return {
      title,
      normalizedTitle,
      year: media.year ?? null,
      mediaType: group === "movies" ? "movie" : group === "anime" ? "anime" : "show",
      status: entry.status || "completed",
      simklId,
      imdbId,
      rating: entry.user_rating ?? null,
      lastWatchedAt: entry.last_watched_at || null,
      lastWatched: entry.last_watched || null,
      nextToWatch: entry.next_to_watch || null,
      watchedEpisodes: entry.watched_episodes_count ?? null,
      totalEpisodes: entry.total_episodes_count ?? null,
    };
  }

  function collectImdbIds(payload) {
    const map = new Map();
    for (const group of ["movies", "shows", "anime"]) {
      for (const entry of payload?.[group] || []) {
        const ids = mediaOf(entry).ids || {};
        if (ids.simkl != null && ids.imdb) {
          map.set(ids.simkl, ids.imdb);
        }
      }
    }
    return map;
  }

  async function fetchActivities(accessToken) {
    return apiRequest(withAppParams(ACTIVITIES_URL), {
      headers: authHeaders(accessToken),
    });
  }

  async function fetchAllWatched(accessToken) {
    ensureClientId();

    // Default response has status + episode progress; ids_only adds external ids (IMDb).
    const [payload, idsPayload] = await Promise.all([
      apiRequest(withAppParams(ALL_ITEMS_URL), { headers: authHeaders(accessToken) }),
      apiRequest(withAppParams(`${ALL_ITEMS_URL}?extended=ids_only`), {
        headers: authHeaders(accessToken),
      }).catch(() => null),
    ]);

    const imdbBySimkl = collectImdbIds(idsPayload);
    const items = [];
    for (const group of ["movies", "shows", "anime"]) {
      for (const entry of Array.isArray(payload?.[group]) ? payload[group] : []) {
        const item = normalizeEntry(entry, group, imdbBySimkl);
        if (item) {
          items.push(item);
        }
      }
    }

    return {
      schemaVersion: SCHEMA_VERSION,
      normalizedTitles: Array.from(new Set(items.map((item) => item.normalizedTitle))),
      rawTitles: Array.from(new Set(items.map((item) => item.title))),
      imdbIds: Array.from(new Set(items.map((item) => item.imdbId).filter(Boolean))),
      items,
      updatedAt: new Date().toISOString(),
    };
  }

  // Only re-downloads the library when SIMKL reports activity since the last sync.
  async function fetchAndStoreWatchedData(accessToken, options = {}) {
    let activities = null;
    try {
      activities = await fetchActivities(accessToken);
    } catch (error) {
      if (error.status === 401) {
        throw error;
      }
    }

    const current = await storageApi.getWatchedData();
    const unchanged =
      activities?.all &&
      current.activitiesAll === activities.all &&
      current.schemaVersion === SCHEMA_VERSION &&
      current.items.length > 0;

    if (unchanged && !options.force) {
      await storageApi.setSyncState({
        status: "idle",
        error: null,
        lastSyncedAt: new Date().toISOString(),
      });
      return current;
    }

    const watchedData = await fetchAllWatched(accessToken);
    watchedData.activitiesAll = activities?.all || null;
    await storageApi.setWatchedData(watchedData);
    await storageApi.setSyncState({
      status: "idle",
      error: null,
      lastSyncedAt: watchedData.updatedAt,
    });
    return watchedData;
  }

  // PIN (device code) sign-in. Needs no redirect URI, so it works in Safari, which has no
  // identity.launchWebAuthFlow. The user enters the code at simkl.com/pin.
  const PIN_URL = "https://api.simkl.com/oauth/pin";

  async function requestPin() {
    ensureClientId();
    const response = await apiRequest(withAppParams(PIN_URL));
    if (!response?.user_code) {
      throw new Error("SIMKL did not return a sign-in code.");
    }
    return {
      userCode: response.user_code,
      verificationUrl: response.verification_url || "https://simkl.com/pin",
      expiresIn: Number(response.expires_in) || 900,
      interval: Number(response.interval) || 5,
    };
  }

  // SIMKL hands out the token once and then deletes the code. Polling a deleted code
  // returns a brand-new code (with device_code), which means the original one is gone.
  async function checkPin(userCode) {
    const response = await apiRequest(
      withAppParams(`${PIN_URL}/${encodeURIComponent(userCode)}`),
    );
    if (response?.access_token) {
      return { accessToken: response.access_token, gone: false };
    }
    return { accessToken: null, gone: Boolean(response?.device_code) };
  }

  global.simklApi = {
    requestPin,
    checkPin,
    signIn,
    fetchProfile,
    fetchAllWatched,
    fetchAndStoreWatchedData,
  };
})(globalThis);
