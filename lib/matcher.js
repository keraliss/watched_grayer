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

  function isWatchedMatch({ rawTitle, externalIds, watchedData }) {
    const normalizedTitle = normalizeTitle(rawTitle);
    const imdbSet = new Set(watchedData.imdbIds || []);
    const normalizedSet = new Set(watchedData.normalizedTitles || []);

    for (const externalId of externalIds || []) {
      if (imdbSet.has(externalId)) {
        return true;
      }
    }

    if (!normalizedTitle) {
      return false;
    }

    if (normalizedSet.has(normalizedTitle)) {
      return true;
    }

    if (normalizedTitle.length < 4) {
      return false;
    }

    for (const watchedTitle of normalizedSet) {
      if (Math.abs(watchedTitle.length - normalizedTitle.length) > 6) {
        continue;
      }

      if (trigramSimilarity(normalizedTitle, watchedTitle) >= 0.85) {
        return true;
      }
    }

    return false;
  }

  global.matcherApi = {
    debounce,
    normalizeTitle,
    trigramSimilarity,
    isWatchedMatch
  };
})(globalThis);
