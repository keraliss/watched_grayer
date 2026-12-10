(function (global) {
  function normalizeTitle(title) {
    return String(title || "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, "")
      .replace(/\b(the|a|an)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function makeTrigrams(value) {
    const source = `  ${value} `;
    const result = new Set();

    for (let index = 0; index < source.length - 2; index += 1) {
      result.add(source.slice(index, index + 3));
    }

    return result;
  }

  function trigramSimilarity(left, right) {
    if (!left || !right) {
      return 0;
    }

    if (left === right) {
      return 1;
    }

    const leftTrigrams = makeTrigrams(left);
    const rightTrigrams = makeTrigrams(right);

    let overlap = 0;
    for (const trigram of leftTrigrams) {
      if (rightTrigrams.has(trigram)) {
        overlap += 1;
      }
    }

    return (2 * overlap) / (leftTrigrams.size + rightTrigrams.size);
  }

  function debounce(fn, delayMs) {
    let timeoutId = null;

    return (...args) => {
      global.clearTimeout(timeoutId);
      timeoutId = global.setTimeout(() => fn(...args), delayMs);
    };
  }

  // Streaming sites decorate titles ("Panchayat - Season 3", "Movie (Hindi)", "Show S2").
  function stripPlatformDecorations(title) {
    return String(title || "")
      .replace(/\s*[\[(][^\])]*[\])]\s*$/g, "")
      .replace(/\s*[-\u2013\u2014:|]?\s*\b(season|series|seizoen|staffel)\s*\d+.*$/i, "")
      .replace(/\s*[-\u2013\u2014:|]?\s*\bS\d{1,2}(E\d{1,3})?\s*$/i, "")
      .trim();
  }

  const STATUS_PRIORITY = {
    completed: 5,
    watching: 4,
    hold: 3,
    dropped: 2,
    plantowatch: 1
  };

  function pickBest(current, candidate) {
    if (!current) {
      return candidate;
    }
    return (STATUS_PRIORITY[candidate.status] || 0) > (STATUS_PRIORITY[current.status] || 0)
      ? candidate
      : current;
  }

  // Build lookup tables once per sync instead of on every card.
  function buildIndex(watchedData) {
    const byImdb = new Map();
    const byTitle = new Map();
    const items = Array.isArray(watchedData?.items) ? watchedData.items : [];

    for (const item of items) {
      const entry = { status: "completed", ...item };
      if (entry.imdbId) {
        byImdb.set(entry.imdbId, pickBest(byImdb.get(entry.imdbId), entry));
      }
      if (entry.normalizedTitle) {
        byTitle.set(entry.normalizedTitle, pickBest(byTitle.get(entry.normalizedTitle), entry));
      }
    }

    const titles = Array.from(byTitle.keys()).map((title) => ({
      title,
      trigrams: makeTrigrams(title)
    }));

    return { byImdb, byTitle, titles };
  }

  function similarityFromTrigrams(leftTrigrams, rightTrigrams) {
    let overlap = 0;
    for (const trigram of leftTrigrams) {
      if (rightTrigrams.has(trigram)) {
        overlap += 1;
      }
    }
    return (2 * overlap) / (leftTrigrams.size + rightTrigrams.size);
  }

  // Returns the matching SIMKL entry (with status/progress) or null.
  function findMatch({ rawTitle, externalIds, index, ignoredTitles }) {
    const direct = findMatchForTitle({ rawTitle, externalIds, index, ignoredTitles });
    if (direct) {
      return direct;
    }

    const stripped = stripPlatformDecorations(rawTitle);
    if (stripped && stripped !== rawTitle) {
      return findMatchForTitle({ rawTitle: stripped, externalIds: [], index, ignoredTitles });
    }
    return null;
  }

  function findMatchForTitle({ rawTitle, externalIds, index, ignoredTitles }) {
    for (const externalId of externalIds || []) {
      const hit = index.byImdb.get(externalId);
      if (hit) {
        return { entry: hit, kind: "imdb" };
      }
    }

    const normalizedTitle = normalizeTitle(rawTitle);
    if (!normalizedTitle || (ignoredTitles && ignoredTitles.has(normalizedTitle))) {
      return null;
    }

    const exact = index.byTitle.get(normalizedTitle);
    if (exact) {
      return { entry: exact, kind: "exact" };
    }

    if (normalizedTitle.length < 4) {
      return null;
    }

    const cardTrigrams = makeTrigrams(normalizedTitle);
    let best = null;
    let bestScore = 0.85;

    for (const candidate of index.titles) {
      if (Math.abs(candidate.title.length - normalizedTitle.length) > 6) {
        continue;
      }
      const score = similarityFromTrigrams(cardTrigrams, candidate.trigrams);
      if (score >= bestScore) {
        best = candidate.title;
        bestScore = score;
      }
    }

    return best ? { entry: index.byTitle.get(best), kind: "fuzzy" } : null;
  }

  function isWatchedMatch({ rawTitle, externalIds, watchedData }) {
    return Boolean(findMatch({ rawTitle, externalIds, index: buildIndex(watchedData) }));
  }

  global.matcherApi = {
    debounce,
    normalizeTitle,
    trigramSimilarity,
    buildIndex,
    stripPlatformDecorations,
    findMatch,
    isWatchedMatch
  };
})(globalThis);
