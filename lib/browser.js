(function (global) {
  const nativeBrowser = global.browser;
  const nativeChrome = global.chrome;
  const api = nativeBrowser || nativeChrome;

  if (!api) {
    throw new Error("Browser extension APIs are unavailable in this context.");
  }

  if (nativeBrowser) {
    global.browserApi = nativeBrowser;
    return;
  }

  const callbackToPromise = (namespace, methodName) => {
    if (!namespace) {
      return undefined;
    }

    let method;

    try {
      method = namespace[methodName];
    } catch (error) {
      return undefined;
    }

    if (typeof method !== "function") {
      return undefined;
    }

    return (...args) =>
      new Promise((resolve, reject) => {
        method.call(namespace, ...args, (result) => {
          const runtimeError = nativeChrome.runtime?.lastError;
          if (runtimeError) {
            reject(new Error(runtimeError.message));
            return;
          }

          resolve(result);
        });
      });
  };

  const browserApi = {};

  if (nativeChrome.runtime) {
    browserApi.runtime = nativeChrome.runtime;
  }

  if (nativeChrome.storage?.local) {
    browserApi.storage = {
      local: {
        get: callbackToPromise(nativeChrome.storage.local, "get"),
        set: callbackToPromise(nativeChrome.storage.local, "set"),
        remove: callbackToPromise(nativeChrome.storage.local, "remove"),
        clear: callbackToPromise(nativeChrome.storage.local, "clear")
      }
    };
  }

  if (nativeChrome.tabs) {
    browserApi.tabs = {
      query: callbackToPromise(nativeChrome.tabs, "query"),
      sendMessage: callbackToPromise(nativeChrome.tabs, "sendMessage")
    };
  }

  if (nativeChrome.alarms) {
    browserApi.alarms = {
      clear: callbackToPromise(nativeChrome.alarms, "clear")
    };

    try {
      if (typeof nativeChrome.alarms.create === "function") {
        browserApi.alarms.create = nativeChrome.alarms.create.bind(nativeChrome.alarms);
      }

      if (nativeChrome.alarms.onAlarm) {
        browserApi.alarms.onAlarm = nativeChrome.alarms.onAlarm;
      }
    } catch (error) {
      // Ignore unavailable alarm APIs in restricted contexts like content scripts.
    }
  }

  if (nativeChrome.identity) {
    browserApi.identity = {
      launchWebAuthFlow: callbackToPromise(nativeChrome.identity, "launchWebAuthFlow")
    };

    try {
      if (typeof nativeChrome.identity.getRedirectURL === "function") {
        browserApi.identity.getRedirectURL = nativeChrome.identity.getRedirectURL.bind(
          nativeChrome.identity
        );
      }
    } catch (error) {
      // Ignore unavailable identity helpers outside privileged contexts.
    }
  }

  global.browserApi = browserApi;
})(globalThis);
