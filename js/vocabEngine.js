const VocabEngine = (() => {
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

  function buildQuestion(vocabItem, distractorPool) {
    const pool = (distractorPool || []).filter(
      v => v.id !== vocabItem.id && v.meaning_zh !== vocabItem.meaning_zh
    );
    const distractors = [];
    const usedMeanings = new Set([vocabItem.meaning_zh]);
    for (const candidate of shuffle(pool)) {
      if (distractors.length >= 3) break;
      if (usedMeanings.has(candidate.meaning_zh)) continue;
      usedMeanings.add(candidate.meaning_zh);
      distractors.push(candidate.meaning_zh);
    }
    const choices = shuffle([vocabItem.meaning_zh, ...distractors]);
    const answerIndex = choices.indexOf(vocabItem.meaning_zh);
    return {
      type: 'vocab',
      id: vocabItem.id,
      prompt: vocabItem.word,
      reading: vocabItem.reading,
      choices,
      answerIndex,
      example: vocabItem.example
    };
  }

  function buildSession(vocabItems, count) {
    const picked = sample(vocabItems, Math.min(count, vocabItems.length));
    return picked.map(item => ({ item, question: buildQuestion(item, vocabItems) }));
  }

  return { buildQuestion, buildSession };
})();
