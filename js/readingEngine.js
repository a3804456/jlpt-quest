const ReadingEngine = (() => {
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function buildSession(readingItems, count) {
    return shuffle(readingItems).slice(0, Math.min(count, readingItems.length));
  }

  return { buildSession };
})();
