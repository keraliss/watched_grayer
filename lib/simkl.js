(function (global) {
  const SIMKL_CLIENT_ID =
    "ae1fbf5dc66d0a47192e1ec1cbfd9d9c8c0bf56f7fc90196aa42bbeadbe91517";
  const AUTHORIZE_URL = "https://simkl.com/oauth/authorize";
  const TOKEN_URL = "https://api.simkl.com/oauth/token";
  const USER_SETTINGS_URL = "https://api.simkl.com/users/settings";
  const SYNC_ALL_ITEMS_URL =
    "https://api.simkl.com/sync/all-items/?extended=full";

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
    const response = await fetch(url, options);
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

    const response = await apiRequest(USER_SETTINGS_URL, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "simkl-api-key": SIMKL_CLIENT_ID,
      },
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

  function extractTitle(item) {
    return (
      item?.movie?.title ||
      item?.show?.title ||
      item?.episode?.show?.title ||
      item?.anime?.title ||
      ""
    );
  }

  function extractImdbId(item) {
    const ids =
      item?.movie?.ids ||
      item?.show?.ids ||
      item?.episode?.show?.ids ||
      item?.anime?.ids ||
      {};
    return ids.imdb || null;
  }

  function normalizeItems(payload) {
    const groups = ["movies", "shows", "anime"];
    const items = [];

    for (const group of groups) {
      const entries = Array.isArray(payload?.[group]) ? payload[group] : [];

      for (const entry of entries) {
        const rawTitle = extractTitle(entry);
        const normalizedTitle = matcherApi.normalizeTitle(rawTitle);
        const imdbId = extractImdbId(entry);

        if (!rawTitle || !normalizedTitle) {
          continue;
        }

        items.push({
          title: rawTitle,
          normalizedTitle,
          imdbId,
          watchedAt: entry.watched_at || null,
          mediaType: group.slice(0, -1),
        });
      }
    }

    return items;
  }

  async function fetchAllWatched(accessToken) {
    ensureClientId();

    const payload = await apiRequest(SYNC_ALL_ITEMS_URL, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "simkl-api-key": SIMKL_CLIENT_ID,
      },
    });

    const items = normalizeItems(payload);
    const normalizedTitles = Array.from(
      new Set(items.map((item) => item.normalizedTitle)),
    );
    const rawTitles = Array.from(new Set(items.map((item) => item.title)));
    const imdbIds = Array.from(
      new Set(items.map((item) => item.imdbId).filter(Boolean)),
    );

    return {
      normalizedTitles,
      rawTitles,
      imdbIds,
      items,
      updatedAt: new Date().toISOString(),
    };
  }

  async function fetchAndStoreWatchedData(accessToken) {
    const watchedData = await fetchAllWatched(accessToken);
    await storageApi.setWatchedData(watchedData);
    await storageApi.setSyncState({
      status: "idle",
      error: null,
      lastSyncedAt: watchedData.updatedAt,
    });
    return watchedData;
  }

  global.simklApi = {
    signIn,
    fetchProfile,
    fetchAllWatched,
    fetchAndStoreWatchedData,
  };
})(globalThis);
