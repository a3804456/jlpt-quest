const SRS = (() => {
  const KEY = 'jlptQuest_srs';

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function addDays(dateStr, days) {
    const d = new Date(dateStr + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function save(state) {
    localStorage.setItem(KEY, JSON.stringify(state));
  }

  function defaultCard() {
    return { interval: 0, easeFactor: 2.5, repetitions: 0, dueDate: todayStr() };
  }

  function getCard(state, id) {
    return state[id] ? state[id] : defaultCard();
  }

  function review(state, id, isCorrect) {
    const card = getCard(state, id);
    if (isCorrect) {
      card.repetitions += 1;
      if (card.repetitions === 1) {
        card.interval = 1;
      } else if (card.repetitions === 2) {
        card.interval = 6;
      } else {
        card.interval = Math.round(card.interval * card.easeFactor);
      }
      card.easeFactor = Math.max(1.3, card.easeFactor + 0.1);
    } else {
      card.repetitions = 0;
      card.interval = 1;
      card.easeFactor = Math.max(1.3, card.easeFactor - 0.2);
    }
    card.dueDate = addDays(todayStr(), card.interval);
    state[id] = card;
    return card;
  }

  function dueIds(state, allIds) {
    const today = todayStr();
    return allIds.filter(id => {
      const card = state[id];
      if (!card) return true;
      return card.dueDate <= today;
    });
  }

  function statusLabel(card) {
    if (!card || card.repetitions === 0) return '新';
    if (card.repetitions < 3) return '學習中';
    if (card.repetitions < 6) return '熟悉';
    return '精通';
  }

  return { load, save, getCard, review, dueIds, statusLabel };
})();
