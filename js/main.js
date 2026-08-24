(() => {
  const LEVELS = ['n5', 'n4', 'n3', 'n2', 'n1'];
  const LEVEL_LABELS = { n5: 'N5', n4: 'N4', n3: 'N3', n2: 'N2', n1: 'N1' };
  const SETTINGS_KEY = 'jlptQuest_settings';

  let progress = null;
  let srsState = null;
  let settings = null;

  const dataStore = {
    vocab: { n5: [], n4: [], n3: [], n2: [], n1: [] },
    grammar: { n5: [], n4: [], n3: [], n2: [], n1: [] },
    reading: { n5: [], n4: [], n3: [], n2: [], n1: [] }
  };

  function allVocab() { return LEVELS.flatMap(l => dataStore.vocab[l]); }
  function allGrammar() { return LEVELS.flatMap(l => dataStore.grammar[l]); }
  function allReading() { return LEVELS.flatMap(l => dataStore.reading[l]); }

  // ---------- settings ----------
  function defaultSettings() {
    return { examDate: '', dailyGoal: 15, furiganaDefault: false, ttsRate: 0.9 };
  }

  function loadSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (!raw) return defaultSettings();
      return { ...defaultSettings(), ...JSON.parse(raw) };
    } catch (e) {
      return defaultSettings();
    }
  }

  function saveSettings(s) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  }

  // ---------- helpers ----------
  function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    document.getElementById(id).classList.add('active');
  }

  function renderRuby(word, reading) {
    if (!word) return '';
    if (!reading) return word;
    return /[一-龯]/.test(word) ? `<ruby>${word}<rt>${reading}</rt></ruby>` : word;
  }

  function levelKeyFromId(id) {
    // "n5-v001" -> "n5"
    const m = /^([a-z0-9]+)-/i.exec(id || '');
    return m ? m[1].toLowerCase() : null;
  }

  function levelLabelFromId(id) {
    const key = levelKeyFromId(id);
    return key ? LEVEL_LABELS[key] : '';
  }

  function badgeClass(label) {
    if (label === '新') return 'badge badge-new';
    if (label === '學習中') return 'badge badge-learning';
    if (label === '熟悉') return 'badge badge-familiar';
    return 'badge badge-mastered';
  }

  function setupChips(containerId, onChange) {
    const container = document.getElementById(containerId);
    if (!container) return;
    container.querySelectorAll('.chip').forEach(chip => {
      chip.addEventListener('click', () => {
        container.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
        chip.classList.add('active');
        onChange(chip.dataset.value);
      });
    });
  }

  // ---------- dashboard ----------
  function renderDashboard() {
    document.getElementById('dash-streak').textContent = progress.streak;
    document.getElementById('dash-xp').textContent = progress.xp;

    const container = document.getElementById('dash-levels');
    container.innerHTML = '';
    LEVELS.forEach(levelKey => {
      const label = LEVEL_LABELS[levelKey];
      const vocabItems = dataStore.vocab[levelKey];
      const grammarItems = dataStore.grammar[levelKey];
      const total = vocabItems.length + grammarItems.length;
      const ids = vocabItems.map(v => v.id).concat(grammarItems.map(g => g.id));
      const seen = ids.filter(id => srsState[id]).length;
      const stats = progress.levelStats[label] || { seen: 0, correct: 0 };
      const ratio = total > 0 ? Math.round((seen / total) * 100) : 0;

      const row = document.createElement('div');
      row.className = 'level-row';
      row.innerHTML = `
        <div class="level-row-top">
          <span class="level-row-label">${label}</span>
          <span>${seen}/${total}（答對 ${stats.correct}/${stats.seen}）</span>
        </div>
        <div class="level-row-bar-bg"><div class="level-row-bar-fill" style="width:${ratio}%"></div></div>
      `;
      container.appendChild(row);
    });
  }

  // ---------- session runner ----------
  let session = {
    steps: [],
    index: 0,
    correctCount: 0,
    total: 0,
    currentReadingPassage: null,
    currentReadingQuestionIndex: 0
  };

  function buildDailySession() {
    const dailyGoal = settings.dailyGoal || 15;
    const vocabPool = allVocab();
    const grammarPool = allGrammar();
    const vocabIds = vocabPool.map(v => v.id);
    const grammarIds = grammarPool.map(g => g.id);

    let dueVocabIds = SRS.dueIds(srsState, vocabIds);
    let dueGrammarIds = SRS.dueIds(srsState, grammarIds);

    // seed brand-new users with the lowest-id N5 items
    if (dueVocabIds.length === 0 && dueGrammarIds.length === 0) {
      const seedVocab = dataStore.vocab.n5.slice().sort((a, b) => a.id.localeCompare(b.id)).slice(0, 8);
      const seedGrammar = dataStore.grammar.n5.slice().sort((a, b) => a.id.localeCompare(b.id)).slice(0, 4);
      dueVocabIds = seedVocab.map(v => v.id);
      dueGrammarIds = seedGrammar.map(g => g.id);
    }

    // pick a reading passage that isn't fully mastered
    let readingPassage = null;
    const readingCandidates = allReading().filter(r => {
      const qIds = (r.questions || []).map((q, i) => `${r.id}-q${i}`);
      return qIds.some(id => {
        const card = srsState[id];
        return !card || SRS.statusLabel(card) !== '精通';
      });
    });
    if (readingCandidates.length > 0) {
      readingPassage = readingCandidates[Math.floor(Math.random() * readingCandidates.length)];
    }

    const readingSlotCost = readingPassage ? Math.max(3, (readingPassage.questions || []).length) : 0;
    const budgetForItems = readingPassage && dailyGoal >= readingSlotCost + 1
      ? dailyGoal - readingSlotCost
      : dailyGoal;
    const includeReading = readingPassage && dailyGoal >= readingSlotCost;

    const idPool = shuffleArr(dueVocabIds.map(id => ({ kind: 'vocab', id }))
      .concat(dueGrammarIds.map(id => ({ kind: 'grammar', id }))))
      .slice(0, Math.max(0, budgetForItems));

    const steps = [];
    idPool.forEach(entry => {
      if (entry.kind === 'vocab') {
        const item = vocabPool.find(v => v.id === entry.id);
        if (item) steps.push({ kind: 'vocab', item, question: VocabEngine.buildQuestion(item, vocabPool) });
      } else {
        const item = grammarPool.find(g => g.id === entry.id);
        if (item) steps.push({ kind: 'grammar', item, question: GrammarEngine.buildQuestion(item, grammarPool) });
      }
    });

    if (includeReading) {
      steps.push({ kind: 'reading', passage: readingPassage });
    }

    return steps;
  }

  function shuffleArr(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function startDailySession() {
    const steps = buildDailySession();
    session = { steps, index: 0, correctCount: 0, total: 0, currentReadingPassage: null, currentReadingQuestionIndex: 0 };
    if (steps.length === 0) {
      showScreen('screen-session');
      document.getElementById('session-progress').textContent = '';
      document.getElementById('session-card').innerHTML = '<p>今天沒有可練習的內容，請稍後再試。</p>';
      document.getElementById('session-choices').innerHTML = '';
      document.getElementById('session-feedback').textContent = '';
      document.getElementById('btn-session-speak').style.display = 'none';
      document.getElementById('btn-session-next').style.display = 'none';
      return;
    }
    showScreen('screen-session');
    document.getElementById('btn-session-speak').style.display = '';
    runStep();
  }

  function updateSessionProgress() {
    document.getElementById('session-progress').textContent = `第 ${session.index + 1}/${session.steps.length} 題`;
  }

  function runStep() {
    if (session.index >= session.steps.length) {
      finishSession();
      return;
    }
    const step = session.steps[session.index];
    updateSessionProgress();
    document.getElementById('session-feedback').textContent = '';
    document.getElementById('btn-session-next').style.display = 'none';

    if (step.kind === 'vocab' || step.kind === 'grammar') {
      renderQuestionStep(step);
    } else if (step.kind === 'reading') {
      renderReadingStep(step);
    }
  }

  let currentSpeakText = '';

  function renderQuestionStep(step) {
    document.getElementById('btn-session-speak').style.display = '';
    const q = step.question;
    const card = document.getElementById('session-card');
    if (step.kind === 'vocab') {
      currentSpeakText = q.prompt;
      const hasKanji = /[一-龯]/.test(q.prompt);
      card.innerHTML = `
        <div class="session-prompt">${renderRuby(q.prompt, q.reading)}</div>
        ${hasKanji ? '' : `<div class="session-reading">${q.reading || ''}</div>`}
      `;
    } else {
      currentSpeakText = step.item.example ? step.item.example.jp : q.prompt;
      card.innerHTML = `<div class="session-prompt" style="font-size:1.3rem;">${q.prompt}</div>`;
    }
    renderChoices(q.choices, q.answerIndex, (isCorrect, chosenIndex) => {
      handleAnswerResult(step, isCorrect, q, chosenIndex);
    });
  }

  function renderChoices(choices, answerIndex, onAnswered) {
    const container = document.getElementById('session-choices');
    container.innerHTML = '';
    let answered = false;
    choices.forEach((choice, i) => {
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.textContent = choice;
      btn.addEventListener('click', () => {
        if (answered) return;
        answered = true;
        const isCorrect = i === answerIndex;
        container.querySelectorAll('.choice-btn').forEach((b, bi) => {
          b.disabled = true;
          if (bi === answerIndex) b.classList.add('correct');
          else if (bi === i) b.classList.add('wrong');
        });
        onAnswered(isCorrect, i);
      });
      container.appendChild(btn);
    });
  }

  function handleAnswerResult(step, isCorrect, q, chosenIndex) {
    session.total += 1;
    if (isCorrect) session.correctCount += 1;

    SRS.review(srsState, q.id, isCorrect);
    const levelLabel = levelLabelFromId(q.id);
    if (levelLabel && progress.levelStats[levelLabel]) {
      progress.levelStats[levelLabel].seen += 1;
      if (isCorrect) progress.levelStats[levelLabel].correct += 1;
    }
    if (!isCorrect) {
      Storage.recordWrong(progress, {
        id: q.id,
        type: step.kind,
        word: q.prompt,
        correctAnswer: q.choices[q.answerIndex],
        chosenAnswer: q.choices[chosenIndex]
      });
    }
    Storage.save(progress);
    SRS.save(srsState);

    const feedback = document.getElementById('session-feedback');
    if (isCorrect) {
      feedback.textContent = '答對了！';
    } else {
      feedback.innerHTML = `答錯了。正確答案：${q.choices[q.answerIndex]}` +
        (step.kind === 'grammar' && q.explanation ? `<br>${q.explanation}` : '') +
        (q.example ? `<br>例句：${renderRuby(q.example.jp, q.example.reading)}（${q.example.zh}）` : '');
    }
    document.getElementById('btn-session-next').style.display = '';
  }

  function renderReadingStep(step) {
    document.getElementById('btn-session-speak').style.display = 'none';
    const passage = step.passage;
    const card = document.getElementById('session-card');
    const furigana = settings.furiganaDefault;
    const paragraphsHtml = (passage.paragraphs || []).map(p => `
      <div class="reading-paragraph">
        <div class="reading-paragraph-jp">${furigana ? renderRuby(p.jp, p.reading) : p.jp}</div>
        <div class="reading-paragraph-zh">${p.zh || ''}</div>
      </div>
    `).join('');
    card.innerHTML = `<h3 style="margin-top:0;">${passage.title || ''}</h3>${paragraphsHtml}`;
    document.getElementById('session-choices').innerHTML = '';
    session.currentReadingPassage = passage;
    session.currentReadingQuestionIndex = 0;
    runReadingQuestion();
  }

  function runReadingQuestion() {
    const passage = session.currentReadingPassage;
    const questions = passage.questions || [];
    if (session.currentReadingQuestionIndex >= questions.length) {
      document.getElementById('btn-session-next').style.display = '';
      return;
    }
    const q = questions[session.currentReadingQuestionIndex];
    const qId = `${passage.id}-q${session.currentReadingQuestionIndex}`;
    const feedback = document.getElementById('session-feedback');
    feedback.textContent = '';

    const promptDiv = document.createElement('div');
    promptDiv.style.marginBottom = '10px';
    promptDiv.style.fontWeight = '600';
    promptDiv.textContent = q.q;
    const container = document.getElementById('session-choices');
    container.innerHTML = '';
    container.appendChild(promptDiv);

    let answered = false;
    q.choices.forEach((choice, i) => {
      const btn = document.createElement('button');
      btn.className = 'choice-btn';
      btn.textContent = choice;
      btn.addEventListener('click', () => {
        if (answered) return;
        answered = true;
        const isCorrect = i === q.answerIndex;
        container.querySelectorAll('.choice-btn').forEach((b, bi) => {
          b.disabled = true;
          if (bi === q.answerIndex) b.classList.add('correct');
          else if (bi === i) b.classList.add('wrong');
        });
        session.total += 1;
        if (isCorrect) session.correctCount += 1;
        SRS.review(srsState, qId, isCorrect);
        if (!isCorrect) {
          Storage.recordWrong(progress, {
            id: qId,
            type: 'reading',
            word: q.q,
            correctAnswer: q.choices[q.answerIndex],
            chosenAnswer: q.choices[i]
          });
        }
        Storage.save(progress);
        SRS.save(srsState);
        feedback.textContent = isCorrect ? '答對了！' : `答錯了，正確答案：${q.choices[q.answerIndex]}`;
        session.currentReadingQuestionIndex += 1;
        setTimeout(runReadingQuestion, 900);
      });
      container.appendChild(btn);
    });
  }

  function finishSession() {
    document.getElementById('session-progress').textContent = '完成！';
    document.getElementById('session-card').innerHTML = '<div class="result-summary"><div class="result-score">練習完成</div></div>';
    document.getElementById('session-choices').innerHTML = '';
    document.getElementById('btn-session-speak').style.display = 'none';
    document.getElementById('session-feedback').innerHTML =
      `答對 ${session.correctCount} / ${session.total} 題`;
    Storage.recordDaily(progress, session.correctCount, session.total);
    Storage.addXp(progress, session.correctCount * 10);
    Storage.save(progress);
    document.getElementById('btn-session-next').textContent = '返回首頁';
    document.getElementById('btn-session-next').style.display = '';
    document.getElementById('btn-session-next').onclick = () => {
      renderDashboard();
      showScreen('screen-dashboard');
      document.getElementById('btn-session-next').textContent = '下一題';
      document.getElementById('btn-session-next').onclick = defaultNextHandler;
    };
  }

  function defaultNextHandler() {
    session.index += 1;
    runStep();
  }

  // ---------- vocab list screen ----------
  let vocabFilterLevel = 'all';
  let vocabFilterStatus = 'all';
  let vocabSearchTerm = '';

  function renderVocabList() {
    const container = document.getElementById('vocab-list');
    container.innerHTML = '';
    let items = allVocab();
    if (vocabFilterLevel !== 'all') items = items.filter(v => levelKeyFromId(v.id) === vocabFilterLevel);
    if (vocabSearchTerm) {
      const term = vocabSearchTerm.toLowerCase();
      items = items.filter(v =>
        (v.word && v.word.includes(vocabSearchTerm)) ||
        (v.reading && v.reading.includes(vocabSearchTerm)) ||
        (v.meaning_zh && v.meaning_zh.toLowerCase().includes(term))
      );
    }
    if (vocabFilterStatus !== 'all') {
      items = items.filter(v => SRS.statusLabel(srsState[v.id]) === vocabFilterStatus);
    }

    if (items.length === 0) {
      container.innerHTML = '<p style="color:var(--text-dim);">沒有符合條件的單字。</p>';
      return;
    }

    items.forEach(item => {
      const label = SRS.statusLabel(srsState[item.id]);
      const row = document.createElement('div');
      row.className = 'list-item';
      row.innerHTML = `
        <div class="list-item-main">
          <span class="list-item-word">${renderRuby(item.word, item.reading)}</span>
          <span class="list-item-sub">${item.meaning_zh || ''}</span>
        </div>
        <span class="${badgeClass(label)}">${label}</span>
      `;
      row.addEventListener('click', () => showVocabDetail(item));
      container.appendChild(row);
    });
  }

  function showVocabDetail(item) {
    const detail = document.getElementById('vocab-detail');
    detail.style.display = 'block';
    const label = SRS.statusLabel(srsState[item.id]);
    detail.innerHTML = `
      <div class="detail-word">${renderRuby(item.word, item.reading)} <span class="${badgeClass(label)}">${label}</span></div>
      <div class="detail-pos">${item.pos || ''}</div>
      <div class="detail-meaning">${item.meaning_zh || ''}</div>
      <button class="btn-icon" id="vocab-detail-speak">🔊</button>
      ${item.example ? `<div class="detail-example"><div class="jp">${renderRuby(item.example.jp, item.example.reading)}</div><div>${item.example.zh || ''}</div></div>` : ''}
    `;
    const speakBtn = document.getElementById('vocab-detail-speak');
    if (speakBtn) speakBtn.addEventListener('click', () => TTS.speak(item.word, settings.ttsRate));
    detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ---------- grammar list screen ----------
  let grammarFilterLevel = 'all';

  function renderGrammarList() {
    const container = document.getElementById('grammar-list');
    container.innerHTML = '';
    let items = allGrammar();
    if (grammarFilterLevel !== 'all') items = items.filter(g => levelKeyFromId(g.id) === grammarFilterLevel);

    if (items.length === 0) {
      container.innerHTML = '<p style="color:var(--text-dim);">沒有符合條件的文法。</p>';
      return;
    }

    items.forEach(item => {
      const label = SRS.statusLabel(srsState[item.id]);
      const row = document.createElement('div');
      row.className = 'list-item';
      row.innerHTML = `
        <div class="list-item-main">
          <span class="list-item-word">${item.pattern}</span>
          <span class="list-item-sub">${item.meaning_zh || ''}</span>
        </div>
        <span class="${badgeClass(label)}">${label}</span>
      `;
      row.addEventListener('click', () => showGrammarDetail(item));
      container.appendChild(row);
    });
  }

  function showGrammarDetail(item) {
    const detail = document.getElementById('grammar-detail');
    detail.style.display = 'block';
    const label = SRS.statusLabel(srsState[item.id]);
    detail.innerHTML = `
      <div class="detail-word">${item.pattern} <span class="${badgeClass(label)}">${label}</span></div>
      <div class="detail-meaning">${item.meaning_zh || ''}</div>
      <div style="color:var(--text-dim); font-size:0.9rem; margin-bottom:8px;">${item.explanation || ''}</div>
      ${item.example ? `<button class="btn-icon" id="grammar-detail-speak">🔊</button><div class="detail-example"><div class="jp">${renderRuby(item.example.jp, item.example.reading)}</div><div>${item.example.zh || ''}</div></div>` : ''}
    `;
    const speakBtn = document.getElementById('grammar-detail-speak');
    if (speakBtn && item.example) speakBtn.addEventListener('click', () => TTS.speak(item.example.jp, settings.ttsRate));
    detail.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ---------- reading list & detail screens ----------
  let readingFilterLevel = 'all';
  let currentReadingDetailPassage = null;

  function renderReadingList() {
    const container = document.getElementById('reading-list');
    container.innerHTML = '';
    let items = allReading();
    if (readingFilterLevel !== 'all') items = items.filter(r => levelKeyFromId(r.id) === readingFilterLevel);

    if (items.length === 0) {
      container.innerHTML = '<p style="color:var(--text-dim);">目前沒有可讀的文章。</p>';
      return;
    }

    items.forEach(item => {
      const row = document.createElement('div');
      row.className = 'list-item';
      row.innerHTML = `
        <div class="list-item-main">
          <span class="list-item-word">${item.title || ''}</span>
          <span class="list-item-sub">${levelLabelFromId(item.id)}</span>
        </div>
      `;
      row.addEventListener('click', () => openReadingDetail(item));
      container.appendChild(row);
    });
  }

  function openReadingDetail(passage) {
    currentReadingDetailPassage = passage;
    document.getElementById('reading-detail-title').textContent = passage.title || '';
    document.getElementById('reading-furigana-toggle').checked = settings.furiganaDefault;
    renderReadingDetailParagraphs();
    document.getElementById('reading-quiz-area').innerHTML = '';
    document.getElementById('btn-reading-start-quiz').style.display = '';
    showScreen('screen-reading-detail');
  }

  function renderReadingDetailParagraphs() {
    const furigana = document.getElementById('reading-furigana-toggle').checked;
    const container = document.getElementById('reading-paragraphs');
    container.innerHTML = '';
    (currentReadingDetailPassage.paragraphs || []).forEach(p => {
      const div = document.createElement('div');
      div.className = 'reading-paragraph';
      div.innerHTML = `
        <div class="reading-paragraph-jp">${furigana ? renderRuby(p.jp, p.reading) : p.jp}</div>
        <div class="reading-paragraph-zh">${p.zh || ''}</div>
        <button class="btn-icon reading-para-speak">🔊</button>
      `;
      div.querySelector('.reading-para-speak').addEventListener('click', () => TTS.speak(p.jp, settings.ttsRate));
      container.appendChild(div);
    });
  }

  function startReadingQuiz() {
    document.getElementById('btn-reading-start-quiz').style.display = 'none';
    const passage = currentReadingDetailPassage;
    const questions = passage.questions || [];
    const area = document.getElementById('reading-quiz-area');
    area.innerHTML = '';
    if (questions.length === 0) {
      area.innerHTML = '<p style="color:var(--text-dim);">這篇文章暫無測驗題。</p>';
      return;
    }
    let idx = 0;
    let correctCount = 0;

    function renderQ() {
      area.innerHTML = '';
      if (idx >= questions.length) {
        area.innerHTML = `<div class="result-summary"><div class="result-score">答對 ${correctCount}/${questions.length}</div></div>`;
        return;
      }
      const q = questions[idx];
      const qId = `${passage.id}-q${idx}`;
      const wrap = document.createElement('div');
      wrap.className = 'session-card';
      const promptEl = document.createElement('div');
      promptEl.style.fontWeight = '600';
      promptEl.style.marginBottom = '10px';
      promptEl.textContent = q.q;
      wrap.appendChild(promptEl);
      area.appendChild(wrap);

      const choicesDiv = document.createElement('div');
      choicesDiv.className = 'choices-grid';
      let answered = false;
      q.choices.forEach((choice, i) => {
        const btn = document.createElement('button');
        btn.className = 'choice-btn';
        btn.textContent = choice;
        btn.addEventListener('click', () => {
          if (answered) return;
          answered = true;
          const isCorrect = i === q.answerIndex;
          choicesDiv.querySelectorAll('.choice-btn').forEach((b, bi) => {
            b.disabled = true;
            if (bi === q.answerIndex) b.classList.add('correct');
            else if (bi === i) b.classList.add('wrong');
          });
          if (isCorrect) correctCount += 1;
          SRS.review(srsState, qId, isCorrect);
          if (!isCorrect) {
            Storage.recordWrong(progress, {
              id: qId, type: 'reading', word: q.q,
              correctAnswer: q.choices[q.answerIndex], chosenAnswer: q.choices[i]
            });
          }
          Storage.save(progress);
          SRS.save(srsState);
          idx += 1;
          setTimeout(renderQ, 900);
        });
        choicesDiv.appendChild(btn);
      });
      area.appendChild(choicesDiv);
    }
    renderQ();
  }

  // ---------- stats screen ----------
  function renderStats() {
    const heatmap = document.getElementById('stats-heatmap');
    heatmap.innerHTML = '';
    const days = 70;
    const historyByDate = {};
    progress.history.forEach(h => { historyByDate[h.date] = h; });
    const today = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const cell = document.createElement('div');
      cell.className = 'heatmap-cell';
      const rec = historyByDate[key];
      if (rec && rec.total > 0) {
        const ratio = rec.correct / rec.total;
        cell.style.background = `rgba(61, 220, 132, ${0.15 + ratio * 0.75})`;
      }
      cell.title = key + (rec ? `：${rec.correct}/${rec.total}` : '');
      heatmap.appendChild(cell);
    }

    const levelsContainer = document.getElementById('stats-levels');
    levelsContainer.innerHTML = '';
    LEVELS.forEach(levelKey => {
      const label = LEVEL_LABELS[levelKey];
      const stats = progress.levelStats[label] || { seen: 0, correct: 0 };
      const ratio = stats.seen > 0 ? Math.round((stats.correct / stats.seen) * 100) : 0;
      const row = document.createElement('div');
      row.className = 'level-row';
      row.innerHTML = `
        <div class="level-row-top">
          <span class="level-row-label">${label}</span>
          <span>正確率 ${ratio}%（${stats.correct}/${stats.seen}）</span>
        </div>
        <div class="level-row-bar-bg"><div class="level-row-bar-fill" style="width:${ratio}%"></div></div>
      `;
      levelsContainer.appendChild(row);
    });

    const wrongContainer = document.getElementById('stats-wronglist');
    wrongContainer.innerHTML = '';
    if (progress.wrongLog.length === 0) {
      wrongContainer.innerHTML = '<p style="color:var(--text-dim);">目前沒有錯題紀錄。</p>';
    } else {
      progress.wrongLog.forEach(w => {
        const row = document.createElement('div');
        row.className = 'list-item';
        row.innerHTML = `
          <div class="list-item-main">
            <span class="list-item-word">${w.word}</span>
            <span class="list-item-sub">你的答案：${w.chosenAnswer} ／ 正確：${w.correctAnswer}</span>
          </div>
          <span class="badge">${w.date}</span>
        `;
        wrongContainer.appendChild(row);
      });
    }
  }

  // ---------- settings screen ----------
  function renderSettings() {
    document.getElementById('setting-exam-date').value = settings.examDate || '';
    document.getElementById('setting-daily-goal').value = settings.dailyGoal;
    document.getElementById('setting-furigana-default').checked = !!settings.furiganaDefault;
    document.getElementById('setting-tts-rate').value = settings.ttsRate;
    document.getElementById('setting-tts-rate-value').textContent = settings.ttsRate;
  }

  function saveSettingsFromForm() {
    settings.examDate = document.getElementById('setting-exam-date').value;
    settings.dailyGoal = parseInt(document.getElementById('setting-daily-goal').value, 10) || 15;
    settings.furiganaDefault = document.getElementById('setting-furigana-default').checked;
    settings.ttsRate = parseFloat(document.getElementById('setting-tts-rate').value) || 0.9;
    saveSettings(settings);
  }

  // ---------- init ----------
  async function init() {
    progress = Storage.load();
    srsState = SRS.load();
    settings = loadSettings();

    const [vocabArrs, grammarArrs, readingArrs] = await Promise.all([
      Promise.all(LEVELS.map(l => DataLoader.loadLevel('vocab', l))),
      Promise.all(LEVELS.map(l => DataLoader.loadLevel('grammar', l))),
      Promise.all(LEVELS.map(l => DataLoader.loadLevel('reading', l)))
    ]);
    LEVELS.forEach((l, i) => {
      dataStore.vocab[l] = vocabArrs[i] || [];
      dataStore.grammar[l] = grammarArrs[i] || [];
      dataStore.reading[l] = readingArrs[i] || [];
    });

    renderDashboard();

    document.getElementById('btn-start-daily').addEventListener('click', startDailySession);
    document.getElementById('btn-nav-vocab').addEventListener('click', () => { renderVocabList(); document.getElementById('vocab-detail').style.display = 'none'; showScreen('screen-vocab'); });
    document.getElementById('btn-nav-grammar').addEventListener('click', () => { renderGrammarList(); document.getElementById('grammar-detail').style.display = 'none'; showScreen('screen-grammar'); });
    document.getElementById('btn-nav-reading').addEventListener('click', () => { renderReadingList(); showScreen('screen-reading'); });
    document.getElementById('btn-nav-stats').addEventListener('click', () => { renderStats(); showScreen('screen-stats'); });
    document.getElementById('btn-nav-settings').addEventListener('click', () => { renderSettings(); showScreen('screen-settings'); });

    document.querySelectorAll('.btn-back-small').forEach(btn => {
      btn.addEventListener('click', () => showScreen(btn.dataset.target));
    });

    document.getElementById('btn-session-speak').addEventListener('click', () => {
      if (currentSpeakText) TTS.speak(currentSpeakText, settings.ttsRate);
    });
    // Use the onclick property (not addEventListener) so finishSession() can
    // swap in a "return to dashboard" handler, then restore defaultNextHandler
    // when the user leaves the summary screen.
    document.getElementById('btn-session-next').onclick = defaultNextHandler;

    setupChips('vocab-level-chips', v => { vocabFilterLevel = v; renderVocabList(); });
    setupChips('vocab-status-chips', v => { vocabFilterStatus = v; renderVocabList(); });
    document.getElementById('vocab-search').addEventListener('input', e => {
      vocabSearchTerm = e.target.value.trim();
      renderVocabList();
    });

    setupChips('grammar-level-chips', v => { grammarFilterLevel = v; renderGrammarList(); });
    setupChips('reading-level-chips', v => { readingFilterLevel = v; renderReadingList(); });

    document.getElementById('reading-furigana-toggle').addEventListener('change', renderReadingDetailParagraphs);
    document.getElementById('btn-reading-start-quiz').addEventListener('click', startReadingQuiz);

    document.getElementById('setting-tts-rate').addEventListener('input', e => {
      document.getElementById('setting-tts-rate-value').textContent = e.target.value;
    });
    document.getElementById('btn-settings-save').addEventListener('click', () => {
      saveSettingsFromForm();
      renderDashboard();
      showScreen('screen-dashboard');
    });
  }

  init();
})();
