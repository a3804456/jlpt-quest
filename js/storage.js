const Storage = (() => {
  const KEY = 'jlptQuest_progress';
  const HISTORY_LIMIT = 90;
  const WRONG_LIMIT = 100;

  function defaultProgress() {
    return {
      streak: 0,
      lastPracticeDate: null,
      xp: 0,
      levelStats: {
        N5: { seen: 0, correct: 0 },
        N4: { seen: 0, correct: 0 },
        N3: { seen: 0, correct: 0 },
        N2: { seen: 0, correct: 0 },
        N1: { seen: 0, correct: 0 }
      },
      history: [],
      wrongLog: []
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaultProgress();
      const parsed = JSON.parse(raw);
      const def = defaultProgress();
      return {
        ...def,
        ...parsed,
        levelStats: { ...def.levelStats, ...(parsed.levelStats || {}) },
        history: Array.isArray(parsed.history) ? parsed.history : [],
        wrongLog: Array.isArray(parsed.wrongLog) ? parsed.wrongLog : []
      };
    } catch (e) {
      return defaultProgress();
    }
  }

  function save(progress) {
    localStorage.setItem(KEY, JSON.stringify(progress));
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function addDays(dateStr, days) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function recordDaily(progress, correct, total) {
    const today = todayStr();
    if (progress.lastPracticeDate) {
      const yesterday = addDays(today, -1);
      if (progress.lastPracticeDate === yesterday) {
        progress.streak += 1;
      } else if (progress.lastPracticeDate === today) {
        // already practiced today, streak unchanged
      } else {
        progress.streak = 1;
      }
    } else {
      progress.streak = 1;
    }
    progress.lastPracticeDate = today;
    progress.history.unshift({ date: today, correct, total });
    progress.history = progress.history.slice(0, HISTORY_LIMIT);
  }

  function recordWrong(progress, entry) {
    progress.wrongLog.unshift({ date: todayStr(), ...entry });
    progress.wrongLog = progress.wrongLog.slice(0, WRONG_LIMIT);
  }

  function addXp(progress, amount) {
    progress.xp += amount;
  }

  return { load, save, defaultProgress, todayStr, recordDaily, recordWrong, addXp };
})();
