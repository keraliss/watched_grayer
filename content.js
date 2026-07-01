(function () {
  const CARD_SELECTOR = [
    "a[href*='/in/']",
    "a[href*='/movies/']",
    "a[href*='/tv/']",
    "a[href*='/watch/']",
    "a[href*='/film/']",
    "a[href*='/films/']",
    "a[href*='/show/']",
    "a[href*='/shows/']",
    "img[alt]",
    "div[data-testid*='card']",
    "div[class*='card']",
    "div[class*='poster']",
    "article",
    "[role='listitem']"
  ].join(",");

  const TITLE_SELECTOR = [
    "[data-testid*='title']",
    "[class*='title']",
    "[class*='name']",
    "[class*='heading']",
    "[class*='caption']",
    "p",
    "span",
    "h2",
    "h3"
  ].join(",");

  const titleCache = new Map();
  let appState = {
    settings: storageApi.getDefaultSettings(),
    watchedData: storageApi.getEmptyWatchedData()
  };

  function getCardElements() {
    const cards = new Set();

    Array.from(document.querySelectorAll(CARD_SELECTOR)).forEach((node) => {
      if (!(node instanceof HTMLElement)) {
        return;
      }

      const card = resolvePosterContainer(node);

      if (!(card instanceof HTMLElement)) {
        return;
      }

      const rect = card.getBoundingClientRect();
      const imageCount = card.querySelectorAll("img").length;

      if (
        rect.width > 90 &&
        rect.height > 90 &&
        rect.width < 420 &&
        imageCount <= 2
      ) {
        cards.add(card);
      }
    });

    return Array.from(cards);
  }

  function resolvePosterContainer(node) {
    if (!(node instanceof HTMLElement)) {
      return null;
    }

    if (node.matches("img")) {
      return (
        node.closest("a") ||
        node.parentElement ||
        node
      );
    }

    const posterImage = node.querySelector("img");
    if (posterImage instanceof HTMLElement) {
      return posterImage.closest("a") || posterImage.parentElement || posterImage;
    }

    return node;
  }

  function cleanCandidateTitle(value) {
    if (!value) {
      return "";
    }

    return String(value).replace(/\s+/g, " ").trim();
  }

  function extractTitleFromNode(node) {
    const datasetCandidates = [
      node.getAttribute("aria-label"),
      node.getAttribute("title"),
      node.dataset?.title,
      node.dataset?.name
    ];

    for (const candidate of datasetCandidates) {
      const clean = cleanCandidateTitle(candidate);
      if (clean.length >= 2) {
        return clean;
      }
    }

    const imageCandidates = Array.from(node.querySelectorAll("img"))
      .flatMap((image) => [
        image.getAttribute("alt"),
        image.getAttribute("aria-label"),
        image.getAttribute("title")
      ]);

    for (const candidate of imageCandidates) {
      const clean = cleanCandidateTitle(candidate);
      if (clean.length >= 2) {
        return clean;
      }
    }

    const titleNode = node.querySelector(TITLE_SELECTOR);
    if (titleNode) {
      const text = cleanCandidateTitle(titleNode.textContent);
      if (text.length >= 2) {
        return text;
      }
    }

    const nearbyTextNodes = [
      node.parentElement,
      node.closest("li, article, section, div")
    ].filter(Boolean);

    for (const container of nearbyTextNodes) {
      const titleInContainer = container.querySelector(TITLE_SELECTOR);
      if (!titleInContainer) {
        continue;
      }

      const text = cleanCandidateTitle(titleInContainer.textContent);
      if (text.length >= 2) {
        return text;
      }
    }

    const fallbackText = cleanCandidateTitle(node.textContent);
    if (fallbackText.length >= 2 && fallbackText.length <= 120) {
      return fallbackText;
    }

    return "";
  }

  function extractExternalIds(node) {
    const idCandidates = [
      node.dataset?.imdbId,
      node.getAttribute("data-imdb-id"),
      node.getAttribute("data-imdb"),
      node.href
    ].filter(Boolean);

    const ids = new Set();

    for (const candidate of idCandidates) {
      const matches = String(candidate).match(/tt\d{5,}/g);
      if (matches) {
        matches.forEach((id) => ids.add(id));
      }
    }

    return Array.from(ids);
  }

  function isWatched(rawTitle, externalIds) {
    const cacheKey = `${rawTitle}::${externalIds.join(",")}`;
    if (titleCache.has(cacheKey)) {
      return titleCache.get(cacheKey);
    }

    const watched = matcherApi.isWatchedMatch({
      rawTitle,
      externalIds,
      watchedData: appState.watchedData
    });

    titleCache.set(cacheKey, watched);
    return watched;
  }

  function applyWatchedState(card, watched) {
    const visualTarget = resolveVisualTarget(card);
    if (!visualTarget) {
      return;
    }

    card.dataset.simklProcessed = "true";
    visualTarget.dataset.simklProcessed = "true";

    if (!appState.settings.enabled) {
      card.dataset.simklWatched = "false";
      visualTarget.dataset.simklWatched = "false";
      return;
    }

    if (watched) {
      card.dataset.simklWatched = "true";
      visualTarget.dataset.simklWatched = "true";
      visualTarget.style.setProperty("--simkl-watched-opacity", String(appState.settings.opacity));
    } else {
      card.dataset.simklWatched = "false";
      visualTarget.dataset.simklWatched = "false";
    }
  }

  function resolveVisualTarget(card) {
    if (!(card instanceof HTMLElement)) {
      return null;
    }

    const posterImage = card.querySelector("img");
    if (!posterImage || !(posterImage instanceof HTMLElement)) {
      return card;
    }

    const wrapperCandidates = [
      posterImage.parentElement,
      posterImage.closest("picture"),
      posterImage.closest("div"),
      card
    ].filter((candidate) => candidate instanceof HTMLElement);

    const imageRect = posterImage.getBoundingClientRect();

    for (const candidate of wrapperCandidates) {
      const rect = candidate.getBoundingClientRect();
      const widthClose = Math.abs(rect.width - imageRect.width) < 24;
      const heightClose = Math.abs(rect.height - imageRect.height) < 24;

      if (widthClose && heightClose) {
        return candidate;
      }
    }

    return card;
  }

  function processCard(card) {
    if (!(card instanceof HTMLElement)) {
      return;
    }

    const title = extractTitleFromNode(card);
    const externalIds = extractExternalIds(card);
    const watched = title ? isWatched(title, externalIds) : false;

    applyWatchedState(card, watched);
  }

  function processCards() {
    const cards = getCardElements();
    cards.forEach(processCard);
  }

  const debouncedProcessCards = matcherApi.debounce(processCards, 300);

  async function hydrateState() {
    const response = await browserApi.runtime.sendMessage({ type: "GET_WATCHED_DATA" });
    if (!response?.ok) {
      return;
    }

    appState = {
      settings: {
        ...storageApi.getDefaultSettings(),
        ...(response.settings || {})
      },
      watchedData: storageApi.normalizeWatchedData(response.watchedData)
    };

    document.documentElement.dataset.simklShowBadge = String(Boolean(appState.settings.showBadge));
    titleCache.clear();
    processCards();
  }

  browserApi.runtime.onMessage.addListener((message) => {
    if (message?.type === "WATCHED_DATA_UPDATED") {
      hydrateState();
    }
  });

  const domObserver = new MutationObserver(() => {
    debouncedProcessCards();
  });

  domObserver.observe(document.body, {
    childList: true,
    subtree: true
  });

  let lastUrl = location.href;
  const routeObserver = new MutationObserver(() => {
    if (location.href === lastUrl) {
      return;
    }

    lastUrl = location.href;
    window.setTimeout(processCards, 500);
  });

  routeObserver.observe(document.documentElement, {
    childList: true,
    subtree: true
  });

  hydrateState();
})();
