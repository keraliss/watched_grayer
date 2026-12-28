(function () {
  const CARD_SELECTOR = [
    // Netflix: each poster is an anchor inside .title-card with the title in aria-label.
    ".title-card a[href*='/watch/']",
    ".title-card a[href*='/title/']",
    "a.slider-refocus",
    "article[data-card-title]",
    "a[href*='/detail/']",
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

  const matchCache = new Map();
  let appState = {
    settings: storageApi.getDefaultSettings(),
    index: matcherApi.buildIndex(storageApi.getEmptyWatchedData()),
    ignoredTitles: new Set()
  };
  let lastContextCard = null;
  let lastReportedCount = -1;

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

    // Some sites (Prime Video) use a text-only overlay link that sits next to the poster
    // instead of wrapping it. Climb to the nearest card-sized ancestor that holds the image.
    return findCardAncestorWithImage(node) || node;
  }

  function findCardAncestorWithImage(node) {
    let current = node.parentElement;

    for (let depth = 0; current && depth < 5; depth += 1) {
      const images = current.querySelectorAll("img");
      if (images.length > 2) {
        return null;
      }

      if (images.length > 0) {
        const rect = current.getBoundingClientRect();
        return rect.width < 600 ? current : null;
      }

      current = current.parentElement;
    }

    return null;
  }

  function cleanCandidateTitle(value) {
    if (!value) {
      return "";
    }

    return String(value).replace(/\s+/g, " ").trim();
  }

  // Prime Video: the overlay link to /detail/ carries the clean title as its text.
  function primeDetailLinkTitle(node) {
    const link = node.matches?.("a[href*='/detail/']")
      ? node
      : node.querySelector?.("a[href*='/detail/']");
    if (!link) {
      return "";
    }
    return link.getAttribute("aria-label") || link.textContent || "";
  }

  // Netflix: boxart images usually have an empty alt, but the card keeps the title in a
  // hidden .fallback-text paragraph (and in aria-label on the anchor).
  function netflixFallbackTitle(node) {
    const fallback =
      node.querySelector?.(".fallback-text") ||
      node.closest?.(".title-card")?.querySelector(".fallback-text");
    return fallback?.textContent || "";
  }

  function extractTitleFromNode(node) {
    const datasetCandidates = [
      node.getAttribute("aria-label"),
      node.getAttribute("title"),
      node.dataset?.cardTitle,
      node.closest?.("[data-card-title]")?.dataset.cardTitle,
      node.querySelector?.("[data-card-title]")?.dataset.cardTitle,
      primeDetailLinkTitle(node),
      netflixFallbackTitle(node),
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

  function findMatch(rawTitle, externalIds) {
    const cacheKey = `${rawTitle}::${externalIds.join(",")}`;
    if (matchCache.has(cacheKey)) {
      return matchCache.get(cacheKey);
    }

    const match = matcherApi.findMatch({
      rawTitle,
      externalIds,
      index: appState.index,
      ignoredTitles: appState.ignoredTitles
    });

    matchCache.set(cacheKey, match);
    return match;
  }

  function describeEntry(entry) {
    switch (entry.status) {
      case "completed":
        return entry.rating ? `Watched \u00b7 \u2605${entry.rating}` : "Watched";
      case "watching":
        if (entry.nextToWatch) {
          return `Next ${entry.nextToWatch}`;
        }
        if (entry.totalEpisodes) {
          return `${entry.watchedEpisodes || 0}/${entry.totalEpisodes} eps`;
        }
        return "Watching";
      case "hold":
        return "On hold";
      case "dropped":
        return "Dropped";
      case "plantowatch":
        return "Planned";
      default:
        return "On SIMKL";
    }
  }

  function setMarks(element, marks) {
    for (const [key, value] of Object.entries(marks)) {
      if (value === null) {
        delete element.dataset[key];
      } else {
        element.dataset[key] = value;
      }
    }
  }

  function applyMatchState(card, title, match) {
    const visualTarget = resolveVisualTarget(card);
    if (!visualTarget) {
      return;
    }

    card.dataset.simklProcessed = "true";
    card.dataset.simklTitle = title || "";

    const settings = appState.settings;
    const entry = settings.enabled && match ? match.entry : null;
    const dim = Boolean(entry && settings.dimStatuses[entry.status]);

    setMarks(visualTarget, {
      simklStatus: entry ? entry.status : null,
      simklLabel: entry ? describeEntry(entry) : null,
      simklDim: dim ? "true" : null,
      // kept for backwards compatibility with older CSS/selectors
      simklWatched: dim ? "true" : "false"
    });
    setMarks(card, {
      simklHide: dim && settings.displayMode === "hide" ? "true" : null,
      simklMatched: entry ? `${entry.title}${entry.year ? ` (${entry.year})` : ""} [${match.kind}]` : null
    });

    if (dim) {
      visualTarget.style.setProperty("--simkl-watched-opacity", String(settings.opacity));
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
    const match = title || externalIds.length ? findMatch(title, externalIds) : null;

    applyMatchState(card, title, match);
  }

  function getPageStats() {
    const stats = { dimmed: 0, matched: 0 };
    document.querySelectorAll("[data-simkl-status]").forEach((node) => {
      stats.matched += 1;
      if (node.dataset.simklDim === "true") {
        stats.dimmed += 1;
      }
    });
    return stats;
  }

  function reportStats() {
    const { dimmed } = getPageStats();
    if (dimmed === lastReportedCount) {
      return;
    }
    lastReportedCount = dimmed;
    browserApi.runtime.sendMessage({ type: "PAGE_STATS", dimmed }).catch(() => {});
  }

  function processCards() {
    const cards = getCardElements();
    cards.forEach(processCard);
    reportStats();
  }

  const debouncedProcessCards = matcherApi.debounce(processCards, 300);

  async function hydrateState() {
    const response = await browserApi.runtime.sendMessage({ type: "GET_WATCHED_DATA" });
    if (!response?.ok) {
      return;
    }

    const settings = storageApi.mergeSettings(response.settings);
    appState = {
      settings,
      index: matcherApi.buildIndex(storageApi.normalizeWatchedData(response.watchedData)),
      ignoredTitles: new Set(settings.ignoredTitles)
    };

    document.documentElement.dataset.simklShowBadge = String(Boolean(settings.showBadge));
    document.documentElement.dataset.simklMode = settings.displayMode;
    matchCache.clear();
    processCards();
  }

  document.addEventListener(
    "contextmenu",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      lastContextCard = target?.closest("[data-simkl-processed]") || null;
    },
    true
  );

  async function ignoreLastCard() {
    const title = lastContextCard?.dataset.simklTitle;
    const normalized = matcherApi.normalizeTitle(title);
    if (!normalized) {
      return;
    }

    const ignoredTitles = Array.from(new Set([...appState.settings.ignoredTitles, normalized]));
    await browserApi.runtime.sendMessage({ type: "UPDATE_SETTINGS", settings: { ignoredTitles } });
  }

  browserApi.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type === "WATCHED_DATA_UPDATED") {
      hydrateState();
    } else if (message?.type === "IGNORE_LAST_CARD") {
      ignoreLastCard();
    } else if (message?.type === "GET_PAGE_STATS") {
      sendResponse(getPageStats());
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
