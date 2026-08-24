const GrammarEngine = (() => {
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function sample(arr, count) {
    return shuffle(arr).slice(0, count);
  }

  function buildQuestion(grammarItem, distractorPool) {
    const pool = (distractorPool || []).filter(
      g => g.id !== grammarItem.id && g.meaning_zh !== grammarItem.meaning_zh
    );
    const distractors = [];
    const usedMeanings = new Set([grammarItem.meaning_zh]);
    for (const candidate of shuffle(pool)) {
      if (distractors.length >= 3) break;
      if (usedMeanings.has(candidate.meaning_zh)) continue;
      usedMeanings.add(candidate.meaning_zh);
      distractors.push(candidate.meaning_zh);
    }
    const choices = shuffle([grammarItem.meaning_zh, ...distractors]);
    const answerIndex = choices.indexOf(grammarItem.meaning_zh);
    return {
      type: 'grammar',
      id: grammarItem.id,
      prompt: `「${grammarItem.pattern}」的意思是？`,
      choices,
      answerIndex,
      explanation: grammarItem.explanation,
      example: grammarItem.example
    };
  }

  function buildSession(grammarItems, count) {
    const picked = sample(grammarItems, Math.min(count, grammarItems.length));
    return picked.map(item => ({ item, question: buildQuestion(item, grammarItems) }));
  }

  return { buildQuestion, buildSession };
})();
