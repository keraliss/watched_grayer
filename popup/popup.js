(function () {
  const elements = {
    connectionText: document.getElementById("connection-text"),
    connectionBadge: document.getElementById("connection-badge"),
    signedOut: document.getElementById("signed-out"),
    signedIn: document.getElementById("signed-in"),
    loginButton: document.getElementById("login-button"),
    tokenInput: document.getElementById("token-input"),
    tokenSaveButton: document.getElementById("token-save-button"),
    syncButton: document.getElementById("sync-button"),
    signoutButton: document.getElementById("signout-button"),
    username: document.getElementById("username"),
    avatarImage: document.getElementById("avatar-image"),
    avatarFallback: document.getElementById("avatar-fallback"),
    lastSynced: document.getElementById("last-synced"),
    syncStatus: document.getElementById("sync-status"),
    enabledToggle: document.getElementById("enabled-toggle"),
    badgeToggle: document.getElementById("badge-toggle"),
    opacitySlider: document.getElementById("opacity-slider"),
    opacityValue: document.getElementById("opacity-value"),
    errorMessage: document.getElementById("error-message"),
    debugMessage: document.getElementById("debug-message")
  };

  function setError(message) {
    elements.errorMessage.textContent = message || "";
    elements.errorMessage.classList.toggle("hidden", !message);
  }

  function setDebug(message) {
    elements.debugMessage.textContent = message || "";
    elements.debugMessage.classList.toggle("hidden", !message);
  }

  function formatTimestamp(value) {
    if (!value) {
      return "Never";
    }

    return new Date(value).toLocaleString();
  }

  function setBusyState(syncing) {
    elements.syncButton.disabled = syncing;
    elements.loginButton.disabled = syncing;
    elements.syncButton.textContent = syncing ? "Syncing..." : "Sync Now";
  }

  function render(state) {
    const isSignedIn = Boolean(state?.auth?.accessToken);
    const profile = state?.profile || {};
    const syncState = state?.syncState || {};
    const settings = {
      ...storageApi.getDefaultSettings(),
      ...(state?.settings || {})
    };

    elements.signedOut.classList.toggle("hidden", isSignedIn);
    elements.signedIn.classList.toggle("hidden", !isSignedIn);
    elements.connectionText.textContent = isSignedIn
      ? `Connected${profile.username ? ` as ${profile.username}` : ""}`
      : "Not connected";
    elements.connectionBadge.textContent = isSignedIn ? "Connected" : "Not connected";
    elements.connectionBadge.classList.toggle("connected", isSignedIn);
    elements.connectionBadge.classList.toggle("disconnected", !isSignedIn);
    setDebug(isSignedIn ? "Token saved in extension storage." : "No SIMKL token stored yet.");

    elements.username.textContent = profile.username || "SIMKL user";
    elements.lastSynced.textContent = formatTimestamp(syncState.lastSyncedAt);
    elements.syncStatus.textContent = syncState.status || "idle";
    elements.enabledToggle.checked = Boolean(settings.enabled);
    elements.badgeToggle.checked = Boolean(settings.showBadge);
    elements.opacitySlider.value = String(settings.opacity);
    elements.opacityValue.textContent = `${Math.round(settings.opacity * 100)}%`;

    const avatarUrl = profile.avatarUrl || "";
    const initial = (profile.username || "S").slice(0, 1).toUpperCase();
    elements.avatarFallback.textContent = initial;

    if (avatarUrl) {
      elements.avatarImage.src = avatarUrl;
      elements.avatarImage.classList.remove("hidden");
      elements.avatarFallback.classList.add("hidden");
    } else {
      elements.avatarImage.classList.add("hidden");
      elements.avatarFallback.classList.remove("hidden");
    }

    setBusyState(syncState.status === "syncing");
    setError(syncState.error || "");
  }

  async function refreshState() {
    const response = await browserApi.runtime.sendMessage({ type: "GET_STATE" });
    if (!response?.ok) {
      setError(response?.error || "Failed to load extension state.");
      return;
    }

    render(response.state);
  }

  async function updateSettings(patch) {
    const response = await browserApi.runtime.sendMessage({
      type: "UPDATE_SETTINGS",
      settings: patch
    });

    if (!response?.ok) {
      setError(response?.error || "Failed to update settings.");
      return;
    }

    setError("");
    await refreshState();
  }

  elements.loginButton.addEventListener("click", async () => {
    setError("");
    setBusyState(true);

    try {
      const response = await browserApi.runtime.sendMessage({ type: "AUTH_START" });
      if (!response?.ok) {
        throw new Error(response?.error || "Sign-in failed.");
      }

      await refreshState();
    } catch (error) {
      setError(error.message || "Sign-in failed.");
    } finally {
      setBusyState(false);
    }
  });

  elements.syncButton.addEventListener("click", async () => {
    setError("");
    setBusyState(true);

    try {
      const response = await browserApi.runtime.sendMessage({ type: "SYNC_NOW" });
      if (!response?.ok) {
        throw new Error(response?.error || "Sync failed.");
      }

      await refreshState();
    } catch (error) {
      setError(error.message || "Sync failed.");
    } finally {
      setBusyState(false);
    }
  });

  elements.tokenSaveButton.addEventListener("click", async () => {
    const accessToken = elements.tokenInput.value.trim();
    if (!accessToken) {
      setError("Paste a SIMKL access token first.");
      return;
    }

    setError("");
    setBusyState(true);

    try {
      const response = await browserApi.runtime.sendMessage({
        type: "AUTH_SET_TOKEN",
        accessToken
      });

      if (!response?.ok) {
        throw new Error(response?.error || "Failed to use access token.");
      }

      elements.tokenInput.value = "";
      await refreshState();
    } catch (error) {
      setError(error.message || "Failed to use access token.");
    } finally {
      setBusyState(false);
    }
  });

  elements.signoutButton.addEventListener("click", async () => {
    const response = await browserApi.runtime.sendMessage({ type: "AUTH_SIGN_OUT" });
    if (!response?.ok) {
      setError(response?.error || "Sign out failed.");
      return;
    }

    await refreshState();
  });

  elements.enabledToggle.addEventListener("change", async (event) => {
    await updateSettings({ enabled: event.target.checked });
  });

  elements.badgeToggle.addEventListener("change", async (event) => {
    await updateSettings({ showBadge: event.target.checked });
  });

  elements.opacitySlider.addEventListener("input", async (event) => {
    const opacity = Number(event.target.value);
    elements.opacityValue.textContent = `${Math.round(opacity * 100)}%`;
    await updateSettings({ opacity });
  });

  refreshState();
})();
