const DataLoader = (() => {
  const cache = { vocab: {}, grammar: {}, reading: {} };

  function loadLevel(kind, level) {
    if (cache[kind][level]) return cache[kind][level];
    const promise = fetch(`data/${kind}-${level}.json`)
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => (Array.isArray(data) ? data : []))
      .catch(() => []);
    cache[kind][level] = promise;
    return promise;
  }

  function loadAll(kind, levels) {
    return Promise.all(levels.map(level => loadLevel(kind, level))).then(arrs => arrs.flat());
  }

  function levelFromId(id) {
    // e.g. "n5-v001" -> "n5"
    const match = /^([a-z0-9]+)-/i.exec(id);
    return match ? match[1].toLowerCase() : null;
  }

  async function getById(kind, id) {
    const level = levelFromId(id);
    if (!level) return null;
    const items = await loadLevel(kind, level);
    return items.find(item => item.id === id) || null;
  }

  return { loadLevel, loadAll, getById };
})();
