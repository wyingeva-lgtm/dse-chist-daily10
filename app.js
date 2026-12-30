/* DSE 中史每日十題 — App Logic (v2) */
(function () {
  'use strict';

  const STORAGE_KEYS = {
    CUSTOM_BANK: 'dse_chist_custom_bank_v1',
    REMOVED_IDS: 'dse_chist_removed_ids_v1',
    PROGRESS: 'dse_chist_progress_v1'
  };

  // ---------- State ----------
  let questions = [];
  let flashcards = [];
  let progress = loadProgress();
  let currentTopicFilter = 'all';
  let fcKindFilter = 'all';
  let fcEraFilter = 'all';
  let fcDeck = [];
  let fcIndex = 0;
  let quizState = null;

  // ---------- Init ----------
  function init() {
    loadQuestions();
    loadFlashcards();
    registerSW();
    bindEvents();
    renderAll();
  }

  function registerSW() {
    if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  function todayStr(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function loadProgress() {
    const fallback = {
      answeredTotal: 0,
      correctTotal: 0,
      masteredIds: [],
      masteredFlashcardIds: [],
      mistakes: {},
      dailyHistory: {},
      streak: 0,
      bestStreak: 0
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.PROGRESS);
      if (!raw) return fallback;
      return Object.assign(fallback, JSON.parse(raw));
    } catch {
      return fallback;
    }
  }

  function saveProgress() {
    localStorage.setItem(STORAGE_KEYS.PROGRESS, JSON.stringify(progress));
  }

  function loadQuestions() {
    const builtIn = Array.isArray(window.BUILTIN_QUESTIONS) ? window.BUILTIN_QUESTIONS : [];
    let custom = [];
    let removed = [];
    try {
      custom = JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOM_BANK) || '[]');
      removed = JSON.parse(localStorage.getItem(STORAGE_KEYS.REMOVED_IDS) || '[]');
    } catch {
      custom = [];
      removed = [];
    }
    const removedSet = new Set(removed);
    const map = new Map();
    builtIn.forEach((q) => {
      if (!removedSet.has(q.id)) map.set(q.id, q);
    });
    custom.forEach((q) => {
      if (q && q.id) map.set(q.id, { ...q, isCustom: true });
    });
    questions = Array.from(map.values());
  }

  function loadFlashcards() {
    flashcards = Array.isArray(window.BUILTIN_FLASHCARDS) ? window.BUILTIN_FLASHCARDS.slice() : [];
    rebuildFlashcardDeck(false);
  }

  function rebuildFlashcardDeck(doShuffle = false) {
    const masteredSet = new Set(progress.masteredFlashcardIds || []);
    let list = flashcards.filter((c) => {
      if (fcEraFilter !== 'all' && c.era !== fcEraFilter) return false;
      if (fcKindFilter === 'p1') return (c.priority || 3) === 1;
      if (fcKindFilter === 'hotTopic') return Boolean(c.isHotTopic || c.isHot);
      if (fcKindFilter === 'hotType') return Boolean(c.isHotType);
      if (fcKindFilter === 'point') return c.kind === 'point';
      if (fcKindFilter === 'example') return c.kind === 'example';
      if (fcKindFilter === 'unmastered') return !masteredSet.has(c.id);
      return true;
    });
    if (doShuffle) list = shuffle(list);
    fcDeck = list;
    if (fcIndex >= fcDeck.length) fcIndex = 0;
  }

  function saveCustomQuestions(newItems) {
    let existing = [];
    try {
      existing = JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOM_BANK) || '[]');
    } catch {
      existing = [];
    }
    const map = new Map(existing.map((q) => [q.id, q]));
    newItems.forEach((q) => map.set(q.id, { ...q, isCustom: true }));
    localStorage.setItem(STORAGE_KEYS.CUSTOM_BANK, JSON.stringify(Array.from(map.values())));
    loadQuestions();
  }

  function deleteQuestionById(id) {
    let custom = [];
    let removed = [];
    try {
      custom = JSON.parse(localStorage.getItem(STORAGE_KEYS.CUSTOM_BANK) || '[]');
      removed = JSON.parse(localStorage.getItem(STORAGE_KEYS.REMOVED_IDS) || '[]');
    } catch {}
    custom = custom.filter((q) => q.id !== id);
    if (!removed.includes(id)) removed.push(id);
    localStorage.setItem(STORAGE_KEYS.CUSTOM_BANK, JSON.stringify(custom));
    localStorage.setItem(STORAGE_KEYS.REMOVED_IDS, JSON.stringify(removed));
    delete progress.mistakes[id];
    progress.masteredIds = progress.masteredIds.filter((x) => x !== id);
    saveProgress();
    loadQuestions();
    renderAll();
    showToast('已刪除題目');
  }

  // ---------- Streak & Daily Seed ----------
  function computeStreak() {
    let streak = 0;
    let offset = 0;
    if (!progress.dailyHistory[todayStr(0)]?.done) {
      offset = -1;
    }
    while (progress.dailyHistory[todayStr(offset)]?.done) {
      streak++;
      offset--;
    }
    progress.streak = streak;
    if (streak > progress.bestStreak) progress.bestStreak = streak;
    saveProgress();
    return streak;
  }

  function hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function seededShuffle(arr, seedStr) {
    const copy = arr.slice();
    let seed = hashString(seedStr);
    for (let i = copy.length - 1; i > 0; i--) {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      const j = seed % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function shuffle(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function getDailyQuestions() {
    const today = todayStr();
    const record = progress.dailyHistory[today];
    if (record && Array.isArray(record.ids) && record.ids.length > 0) {
      const byId = new Map(questions.map((q) => [q.id, q]));
      const resolved = record.ids.map((id) => byId.get(id)).filter(Boolean);
      if (resolved.length > 0) return resolved;
    }
    const mistakeIds = new Set(Object.keys(progress.mistakes));
    const masteredSet = new Set(progress.masteredIds);

    const priorityHot = seededShuffle(
      questions.filter((q) => (mistakeIds.has(q.id) || !masteredSet.has(q.id)) && q.isHot),
      today + '-ph'
    );
    const priorityOther = seededShuffle(
      questions.filter((q) => (mistakeIds.has(q.id) || !masteredSet.has(q.id)) && !q.isHot),
      today + '-po'
    );
    const rest = seededShuffle(
      questions.filter((q) => !mistakeIds.has(q.id) && masteredSet.has(q.id)),
      today + '-r'
    );
    const pool = [...priorityHot, ...priorityOther, ...rest];

    const pick = [];
    const used = new Set();
    const takeByType = (type, limit) => {
      for (const q of pool) {
        if (pick.length >= 10) break;
        if (q.type === type && !used.has(q.id)) {
          pick.push(q);
          used.add(q.id);
          if (--limit <= 0) break;
        }
      }
    };
    takeByType('mc', 6);
    takeByType('tf', 2);
    takeByType('match', 2);
    for (const q of pool) {
      if (pick.length >= 10) break;
      if (!used.has(q.id)) {
        pick.push(q);
        used.add(q.id);
      }
    }
    return seededShuffle(pick, today + '-order');
  }

  // ---------- Rendering ----------
  function renderAll() {
    renderHeader();
    renderHome();
    renderFlashcards();
    renderTopics();
    renderMistakes();
    renderManage();
  }

  function renderHeader() {
    const d = new Date();
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    document.getElementById('headerDate').textContent =
      `${d.getMonth() + 1}月${d.getDate()}日（星期${weekdays[d.getDay()]}）· HKDSE 中國歷史`;
    const streak = computeStreak();
    document.getElementById('streakCount').textContent = streak;
  }

  function renderHome() {
    const today = todayStr();
    const dailyRec = progress.dailyHistory[today];
    const dailyTag = document.getElementById('dailyStatusTag');
    const dailyProgText = document.getElementById('dailyProgressText');
    const dailyProgBar = document.getElementById('dailyProgressBar');
    const dailyHeroDesc = document.getElementById('dailyHeroDesc');
    const btnStartDaily = document.getElementById('btnStartDaily');

    if (dailyRec && dailyRec.done) {
      dailyTag.textContent = '✓ 今日已完成';
      dailyProgText.textContent = `得分 ${dailyRec.score} / ${dailyRec.total}`;
      dailyProgBar.style.width = '100%';
      dailyHeroDesc.textContent = '今日打卡已完成！隨時可以重溫、專攻大熱必考或挑戰隨機十題。';
      btnStartDaily.textContent = '重溫今日十題';
    } else {
      dailyTag.textContent = '今日挑戰';
      dailyProgText.textContent = `0 / ${Math.min(10, questions.length)} 題`;
      dailyProgBar.style.width = '0%';
      dailyHeroDesc.textContent = '完整涵蓋甲部（西周至明清）及乙部（晚清至新中國及對外關係）共 14 大時期核心考點與必背史例，3 分鐘輕鬆溫習。';
      btnStartDaily.textContent = '開始今日十題';
    }

    // 7-day strip
    const weekStrip = document.getElementById('weekStrip');
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    weekStrip.innerHTML = '';
    for (let i = -6; i <= 0; i++) {
      const ds = todayStr(i);
      const dt = new Date();
      dt.setDate(dt.getDate() + i);
      const done = Boolean(progress.dailyHistory[ds]?.done);
      const isToday = i === 0;
      const cell = document.createElement('div');
      cell.className = 'day-cell';
      cell.innerHTML = `
        <span class="day-lbl">${isToday ? '今' : weekdays[dt.getDay()]}</span>
        <div class="day-dot ${done ? 'done' : ''} ${isToday ? 'today' : ''}">${done ? '✓' : dt.getDate()}</div>
      `;
      weekStrip.appendChild(cell);
    }

    const totalDays = Object.values(progress.dailyHistory).filter((x) => x && x.done).length;
    document.getElementById('totalDaysLabel').textContent = `累計 ${totalDays} 天`;

    // Quick mode & priority counts
    const p1Count = questions.filter((q) => (q.priority || 3) === 1).length;
    const p2Count = questions.filter((q) => (q.priority || 3) === 2).length;
    const p3Count = questions.filter((q) => (q.priority || 3) === 3).length;
    const hotTopicCount = questions.filter((q) => q.isHotTopic || q.isHot).length;
    const hotTypeCount = questions.filter((q) => q.isHotType).length;
    const rapidCount = questions.filter((q) => q.isQuick).length;
    const mistakeCount = Object.keys(progress.mistakes).filter((id) =>
      questions.some((q) => q.id === id)
    ).length;

    document.getElementById('p1Sub').textContent = `${p1Count} 題`;
    document.getElementById('p2Sub').textContent = `${p2Count} 題`;
    document.getElementById('p3Sub').textContent = `${p3Count} 題`;
    document.getElementById('quickHotSub').textContent = `${hotTopicCount} 題大熱課題`;
    document.getElementById('quickHotTypeSub').textContent = `${hotTypeCount} 題高頻題型`;
    document.getElementById('quickRapidSub').textContent = `${rapidCount} 題 Point名・史例`;
    document.getElementById('quickMistakeSub').textContent = `${mistakeCount} 題待重溫`;

    const fcMastered = (progress.masteredFlashcardIds || []).filter((id) =>
      flashcards.some((c) => c.id === id)
    ).length;
    document.getElementById('homeFcSub').textContent =
      `Point 名・史例數據 · 已背熟 ${fcMastered} / ${flashcards.length} 張`;

    const badge = document.getElementById('navMistakeBadge');
    if (mistakeCount > 0) {
      badge.textContent = mistakeCount > 99 ? '99+' : mistakeCount;
      badge.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
    }

    // Stats
    const acc = progress.answeredTotal > 0
      ? Math.round((progress.correctTotal / progress.answeredTotal) * 100)
      : 0;
    document.getElementById('bankCountLabel').textContent = `題庫共 ${questions.length} 題`;
    document.getElementById('statAnswered').textContent = progress.answeredTotal;
    document.getElementById('statAccuracy').textContent = `${acc}%`;
    document.getElementById('statMastered').textContent = progress.masteredIds.length;
    document.getElementById('statBestStreak').textContent = progress.bestStreak;
  }

  function collectSortedYears(qs) {
    const set = new Set();
    qs.forEach((q) => {
      if (Array.isArray(q.dseYears)) q.dseYears.forEach((y) => set.add(String(y)));
    });
    return Array.from(set).sort((a, b) => parseInt(b, 10) - parseInt(a, 10));
  }

  function renderFlashcards() {
    const eraSelect = document.getElementById('fcEraFilter');
    if (eraSelect) {
      const eras = Array.from(new Set(flashcards.map((c) => c.era)));
      const prev = eraSelect.value;
      eraSelect.innerHTML = '<option value="all">全部時期</option>' +
        eras.map((e) => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join('');
      if (eras.includes(prev)) eraSelect.value = prev;
    }

    const masteredSet = new Set(progress.masteredFlashcardIds || []);
    const masteredInDeck = fcDeck.filter((c) => masteredSet.has(c.id)).length;
    document.getElementById('fcMasteredStat').textContent = `已背熟 ${masteredInDeck} / ${fcDeck.length} 張`;

    const stage = document.getElementById('fcStage');
    const controls = document.getElementById('fcControls');
    const empty = document.getElementById('fcEmptyState');
    const cardEl = document.getElementById('fcCard');

    if (fcDeck.length === 0) {
      document.getElementById('fcCounter').textContent = '0 / 0';
      stage.classList.add('hidden');
      controls.classList.add('hidden');
      empty.classList.remove('hidden');
      return;
    }

    stage.classList.remove('hidden');
    controls.classList.remove('hidden');
    empty.classList.add('hidden');

    if (fcIndex >= fcDeck.length) fcIndex = 0;
    if (fcIndex < 0) fcIndex = fcDeck.length - 1;
    const c = fcDeck[fcIndex];
    const isMastered = masteredSet.has(c.id);

    cardEl.classList.remove('flipped');
    document.getElementById('fcCounter').textContent = `第 ${fcIndex + 1} / ${fcDeck.length} 張${isMastered ? ' · ✓ 已背熟' : ''}`;

    const kindLabel = c.kind === 'point' ? '🏷️ Point 名' : '📌 史例數據';
    const isHotTopic = Boolean(c.isHotTopic || c.isHot);
    const hotTypeHtml = c.isHotType && c.examType
      ? `<span class="tag tag-hottype">🎯 ${escapeHtml(c.examType)}</span>`
      : (c.examType ? `<span class="tag tag-cat">${escapeHtml(c.examType)}</span>` : '');
    document.getElementById('fcFrontTags').innerHTML = `
      ${priorityBadgeHtml(c.priority || 3)}
      ${isHotTopic ? '<span class="tag tag-hot">🔥 大熱課題</span>' : ''}
      ${hotTypeHtml}
      <span class="tag tag-cat">${kindLabel}</span>
      <span class="tag tag-era">${escapeHtml(c.topic)}</span>
    `;

    const yearsBar = document.getElementById('fcYearsBar');
    if (Array.isArray(c.dseYears) && c.dseYears.length > 0) {
      yearsBar.innerHTML = `<span>📅 DSE：</span>` +
        c.dseYears.slice(0, 5).map((y) => `<span class="dse-year-pill">${escapeHtml(y)}</span>`).join('');
      yearsBar.classList.remove('hidden');
    } else {
      yearsBar.classList.add('hidden');
    }

    document.getElementById('fcFrontText').textContent = c.front;
    document.getElementById('fcBackTitle').textContent = c.front;
    document.getElementById('fcBackKindTag').textContent = kindLabel;

    const items = Array.isArray(c.back) ? c.back : [String(c.back || '')];
    document.getElementById('fcBackList').innerHTML = items
      .map((line) => `<li>${escapeHtml(line)}</li>`)
      .join('');
  }

  function renderTopics() {
    const container = document.getElementById('topicsContainer');
    const filtered = questions.filter((q) => {
      if (currentTopicFilter === 'all') return true;
      if (currentTopicFilter === 'p1') return (q.priority || 3) === 1;
      if (currentTopicFilter === 'p2') return (q.priority || 3) === 2;
      if (currentTopicFilter === 'hotTopic') return Boolean(q.isHotTopic || q.isHot);
      if (currentTopicFilter === 'hotType') return Boolean(q.isHotType);
      if (currentTopicFilter === 'quick') return Boolean(q.isQuick);
      return q.type === currentTopicFilter;
    });

    const masteredSet = new Set(progress.masteredIds);
    const eraMap = new Map();

    filtered.forEach((q) => {
      if (!eraMap.has(q.era)) eraMap.set(q.era, new Map());
      const topicMap = eraMap.get(q.era);
      if (!topicMap.has(q.topic)) topicMap.set(q.topic, []);
      topicMap.get(q.topic).push(q);
    });

    if (eraMap.size === 0) {
      container.innerHTML = `<div class="empty-state"><div class="empty-emoji">📜</div><p>此篩選暫無題目</p></div>`;
      return;
    }

    container.innerHTML = '';
    eraMap.forEach((topicMap, eraName) => {
      const eraQuestions = Array.from(topicMap.values()).flat();
      const group = document.createElement('div');
      group.className = 'era-group';

      const eraP1Count = eraQuestions.filter((q) => (q.priority || 3) === 1).length;
      const heading = document.createElement('div');
      heading.className = 'era-heading';
      heading.innerHTML = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><h2>${escapeHtml(eraName)}</h2>${eraP1Count > 0 ? '<span class="tag tag-p1">⭐⭐⭐ 含必溫</span>' : ''}</div>`;
      const eraBtn = document.createElement('button');
      eraBtn.className = 'era-btn';
      eraBtn.textContent = `隨機練 ${Math.min(10, eraQuestions.length)} 題`;
      eraBtn.addEventListener('click', () => {
        startQuiz(shuffle(eraQuestions).slice(0, 10), `${eraName} · 綜合練習`, false);
      });
      heading.appendChild(eraBtn);
      group.appendChild(heading);

      topicMap.forEach((qs, topicName) => {
        const mastered = qs.filter((q) => masteredSet.has(q.id)).length;
        const pct = Math.round((mastered / qs.length) * 100);
        const topicPriority = Math.min(...qs.map((q) => q.priority || 3));
        const hotTopicCount = qs.filter((q) => q.isHotTopic || q.isHot).length;
        const hotTypeCount = qs.filter((q) => q.isHotType).length;
        const years = collectSortedYears(qs);
        const yearsHtml = years.length > 0
          ? `<div class="topic-years">📅 DSE 考年：${years.slice(0, 8).map(escapeHtml).join(' · ')}${years.length > 8 ? ' 等' : ''}</div>`
          : '';

        const card = document.createElement('div');
        card.className = 'topic-card';
        card.innerHTML = `
          <div class="topic-top">
            <div>
              <div class="topic-title-row">
                <span class="topic-name">${escapeHtml(topicName)}</span>
                ${priorityBadgeHtml(topicPriority)}
                ${hotTopicCount > 0 ? '<span class="tag tag-hot">🔥 大熱課題</span>' : ''}
                ${hotTypeCount > 0 ? `<span class="tag tag-hottype">🎯 大熱題型 ${hotTypeCount}</span>` : ''}
              </div>
              <div class="topic-meta">共 ${qs.length} 題 · 已掌握 ${mastered}/${qs.length}（${pct}%）</div>
              ${yearsHtml}
            </div>
            <div class="topic-actions">
              <button class="btn btn-primary btn-sm btn-start-topic">開始練習</button>
            </div>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width: ${pct}%; background: var(--jade);"></div>
          </div>
        `;
        card.querySelector('.btn-start-topic').addEventListener('click', () => {
          startQuiz(shuffle(qs).slice(0, 10), topicName, false);
        });
        group.appendChild(card);
      });

      container.appendChild(group);
    });
  }

  function renderMistakes() {
    const listEl = document.getElementById('mistakesList');
    const btnReview = document.getElementById('btnReviewMistakes');
    const summaryEl = document.getElementById('mistakesSummary');

    const byId = new Map(questions.map((q) => [q.id, q]));
    const mistakeEntries = Object.entries(progress.mistakes)
      .map(([id, meta]) => ({ q: byId.get(id), meta }))
      .filter((item) => item.q)
      .sort((a, b) => (b.meta.count || 1) - (a.meta.count || 1));

    btnReview.disabled = mistakeEntries.length === 0;
    summaryEl.textContent = mistakeEntries.length > 0
      ? `目前有 ${mistakeEntries.length} 道錯題，重練答對後會自動標記掌握！`
      : '目前沒有錯題，繼續保持！';

    if (mistakeEntries.length === 0) {
      listEl.innerHTML = `
        <div class="empty-state">
          <div class="empty-emoji">✨</div>
          <p>錯題本空空如也！<br/>去完成「每日十題」挑戰吧。</p>
        </div>`;
      return;
    }

    listEl.innerHTML = '';
    mistakeEntries.forEach(({ q, meta }) => {
      const yearsText = Array.isArray(q.dseYears) && q.dseYears.length > 0
        ? `<div class="topic-years" style="margin-bottom:6px;">📅 DSE：${q.dseYears.map(escapeHtml).join(' · ')}</div>`
        : '';
      const card = document.createElement('div');
      card.className = 'mistake-card';
      card.innerHTML = `
        <div class="mistake-meta">
          <div style="display:flex;gap:5px;flex-wrap:wrap;align-items:center;">
            ${q.isHot ? '<span class="tag tag-hot">🔥 大熱</span>' : ''}
            <span class="tag tag-topic">${escapeHtml(q.era)} · ${escapeHtml(q.topic)}</span>
          </div>
          <span class="text-red" style="font-weight:700;flex-shrink:0;">錯 ${meta.count || 1} 次</span>
        </div>
        ${yearsText}
        <p class="mistake-q">${escapeHtml(q.question)}</p>
        <div class="mistake-ans">
          <div><strong>正確答案：</strong>${escapeHtml(formatAnswerText(q))}</div>
          <div style="margin-top:4px; color: var(--ink-soft);">${escapeHtml(q.explanation)}</div>
        </div>
        <div class="btn-row" style="margin-top:6px; justify-content: flex-end;">
          <button class="btn btn-outline btn-sm btn-remove-mistake">✓ 已掌握，移出</button>
        </div>
      `;
      card.querySelector('.btn-remove-mistake').addEventListener('click', () => {
        delete progress.mistakes[q.id];
        if (!progress.masteredIds.includes(q.id)) progress.masteredIds.push(q.id);
        saveProgress();
        renderAll();
        showToast('已移出錯題本');
      });
      listEl.appendChild(card);
    });
  }

  function renderManage() {
    const eras = Array.from(new Set(questions.map((q) => q.era)));
    const eraSelect = document.getElementById('manageEraFilter');
    const prevVal = eraSelect.value;
    eraSelect.innerHTML = '<option value="all">全部時期</option>' +
      eras.map((e) => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join('');
    if (eras.includes(prevVal)) eraSelect.value = prevVal;

    const datalist = document.getElementById('eraSuggestions');
    datalist.innerHTML = eras.map((e) => `<option value="${escapeHtml(e)}"></option>`).join('');

    renderManageList();
  }

  function renderManageList() {
    const keyword = (document.getElementById('manageSearch').value || '').trim().toLowerCase();
    const eraFilter = document.getElementById('manageEraFilter').value;
    const filtered = questions.filter((q) => {
      if (eraFilter !== 'all' && q.era !== eraFilter) return false;
      if (!keyword) return true;
      const yearsStr = Array.isArray(q.dseYears) ? q.dseYears.join(' ').toLowerCase() : '';
      return (
        q.question.toLowerCase().includes(keyword) ||
        q.topic.toLowerCase().includes(keyword) ||
        q.era.toLowerCase().includes(keyword) ||
        (q.category || '').toLowerCase().includes(keyword) ||
        (q.explanation || '').toLowerCase().includes(keyword) ||
        (q.keyPoint || q.noteRef || '').toLowerCase().includes(keyword) ||
        yearsStr.includes(keyword)
      );
    });

    document.getElementById('manageCountInfo').textContent = `共顯示 ${filtered.length} / ${questions.length} 題`;
    const list = document.getElementById('manageList');
    if (filtered.length === 0) {
      list.innerHTML = `<div class="empty-state"><p>找不到符合條件的題目</p></div>`;
      return;
    }

    list.innerHTML = '';
    filtered.slice(0, 100).forEach((q) => {
      const yearsStr = Array.isArray(q.dseYears) && q.dseYears.length > 0
        ? ` · DSE ${q.dseYears.slice(0, 4).join('/')}`
        : '';
      const item = document.createElement('div');
      item.className = 'manage-item';
      item.innerHTML = `
        <div class="manage-item-top">
          <div style="display:flex;gap:4px;flex-wrap:wrap;">
            ${q.isHot ? '<span class="tag tag-hot">🔥 大熱</span>' : ''}
            <span class="tag tag-era">${escapeHtml(q.topic)}</span>
            <span class="tag tag-type">${typeLabel(q.type)}</span>
            ${q.category ? `<span class="tag tag-cat">${escapeHtml(q.category)}</span>` : ''}
            ${q.isCustom ? '<span class="tag" style="background:var(--jade-soft);color:var(--jade)">自訂</span>' : ''}
          </div>
          <button class="btn btn-ghost btn-sm btn-del-q" style="color:var(--red);padding:4px 8px;flex-shrink:0;">刪除</button>
        </div>
        <p class="manage-q">${escapeHtml(q.question)}</p>
        <p class="manage-exp">答案：${escapeHtml(formatAnswerText(q))}${escapeHtml(yearsStr)}</p>
      `;
      item.querySelector('.btn-del-q').addEventListener('click', () => {
        if (confirm('確定刪除此題目？')) deleteQuestionById(q.id);
      });
      list.appendChild(item);
    });
  }

  // ---------- Quiz Engine ----------
  function startQuiz(qList, modeLabel, isDaily) {
    if (!qList || qList.length === 0) {
      showToast('暫無題目可供練習');
      return;
    }
    quizState = {
      questions: qList,
      index: 0,
      score: 0,
      modeLabel,
      isDaily,
      answered: false,
      missed: [],
      matchState: null
    };
    document.getElementById('quizOverlay').classList.remove('hidden');
    document.getElementById('quizQuestionView').classList.remove('hidden');
    document.getElementById('quizFooter').classList.remove('hidden');
    document.getElementById('quizSummaryView').classList.add('hidden');
    document.getElementById('quizModeLabel').textContent = modeLabel;
    renderCurrentQuestion();
  }

  function renderCurrentQuestion() {
    const q = quizState.questions[quizState.index];
    quizState.answered = false;
    quizState.matchState = null;

    const total = quizState.questions.length;
    const num = quizState.index + 1;
    document.getElementById('quizCounter').textContent = `${num} / ${total}`;
    document.getElementById('quizProgressBar').style.width = `${(num / total) * 100}%`;

    const p = q.priority || 3;
    const pTag = document.getElementById('qPriorityTag');
    pTag.className = `tag tag-p${p}`;
    pTag.textContent = priorityLabel(p);

    const hotTopicTag = document.getElementById('qHotTopicTag');
    hotTopicTag.classList.toggle('hidden', !(q.isHotTopic || q.isHot));

    const hotTypeTag = document.getElementById('qHotTypeTag');
    if (q.isHotType && q.examType) {
      hotTypeTag.textContent = `🎯 大熱題型・${q.examType}`;
      hotTypeTag.classList.remove('hidden');
    } else {
      hotTypeTag.classList.add('hidden');
    }

    document.getElementById('qEraTag').textContent = q.era;
    document.getElementById('qTopicTag').textContent = q.topic;
    document.getElementById('qTypeTag').textContent = typeLabel(q.type);

    const catTag = document.getElementById('qCatTag');
    const secondaryCat = !q.isHotType && q.examType ? q.examType : q.category;
    if (secondaryCat) {
      catTag.textContent = secondaryCat;
      catTag.classList.remove('hidden');
    } else {
      catTag.classList.add('hidden');
    }

    const yearsBar = document.getElementById('qDseYearsBar');
    if (Array.isArray(q.dseYears) && q.dseYears.length > 0) {
      yearsBar.innerHTML = `<span>📅 DSE 相關年份：</span>` +
        q.dseYears.map((y) => `<span class="dse-year-pill">${escapeHtml(y)}</span>`).join('');
      yearsBar.classList.remove('hidden');
    } else {
      yearsBar.classList.add('hidden');
    }

    document.getElementById('qText').textContent = q.question;

    const feedbackBox = document.getElementById('feedbackBox');
    feedbackBox.classList.add('hidden');
    feedbackBox.classList.remove('is-correct', 'is-wrong');

    const btnNext = document.getElementById('btnNextQuestion');
    btnNext.classList.add('hidden');
    btnNext.textContent = num === total ? '查看成績' : '下一題 →';

    const area = document.getElementById('qInteractiveArea');
    area.innerHTML = '';

    if (q.type === 'mc') {
      renderMC(q, area);
    } else if (q.type === 'tf') {
      renderTF(q, area);
    } else if (q.type === 'match') {
      renderMatch(q, area);
    }
    document.getElementById('quizQuestionView').scrollTop = 0;
  }

  function renderMC(q, area) {
    const list = document.createElement('div');
    list.className = 'option-list';
    const letters = ['A', 'B', 'C', 'D'];
    (q.options || []).forEach((opt, idx) => {
      const btn = document.createElement('button');
      btn.className = 'option-btn';
      btn.innerHTML = `<span class="option-letter">${letters[idx]}</span><span>${escapeHtml(opt)}</span>`;
      btn.addEventListener('click', () => {
        if (quizState.answered) return;
        const isCorrect = idx === q.answer;
        const allBtns = list.querySelectorAll('.option-btn');
        allBtns.forEach((b, i) => {
          b.disabled = true;
          if (i === q.answer) b.classList.add('correct');
          else if (i === idx && !isCorrect) b.classList.add('wrong');
        });
        completeQuestion(q, isCorrect);
      });
      list.appendChild(btn);
    });
    area.appendChild(list);
  }

  function renderTF(q, area) {
    const grid = document.createElement('div');
    grid.className = 'tf-grid';
    [
      { val: true, icon: '⭕', label: '正確' },
      { val: false, icon: '❌', label: '錯誤' }
    ].forEach((item) => {
      const btn = document.createElement('button');
      btn.className = 'tf-btn';
      btn.innerHTML = `<span class="tf-icon">${item.icon}</span><span>${item.label}</span>`;
      btn.addEventListener('click', () => {
        if (quizState.answered) return;
        const isCorrect = item.val === q.answer;
        const allBtns = grid.querySelectorAll('.tf-btn');
        allBtns.forEach((b, i) => {
          b.disabled = true;
          const bVal = i === 0;
          if (bVal === q.answer) b.classList.add('correct');
          else if (bVal === item.val && !isCorrect) b.classList.add('wrong');
        });
        completeQuestion(q, isCorrect);
      });
      grid.appendChild(btn);
    });
    area.appendChild(grid);
  }

  function renderMatch(q, area) {
    const pairs = (q.pairs || []).map((p, idx) => ({ idx, left: p.left, right: p.right }));
    const rightShuffled = shuffle(pairs);

    const state = {
      selectedLeft: null,
      matchedCount: 0,
      hadMistake: false
    };
    quizState.matchState = state;

    const hint = document.createElement('p');
    hint.className = 'match-hint';
    hint.textContent = '先點選左邊項目，再點選右邊對應描述完成配對：';
    area.appendChild(hint);

    const grid = document.createElement('div');
    grid.className = 'match-grid';
    const leftCol = document.createElement('div');
    leftCol.className = 'match-col';
    const rightCol = document.createElement('div');
    rightCol.className = 'match-col';

    pairs.forEach((p) => {
      const btn = document.createElement('button');
      btn.className = 'match-card';
      btn.dataset.idx = p.idx;
      btn.textContent = p.left;
      btn.addEventListener('click', () => {
        if (btn.classList.contains('matched') || quizState.answered) return;
        leftCol.querySelectorAll('.match-card').forEach((b) => b.classList.remove('selected'));
        btn.classList.add('selected');
        state.selectedLeft = btn;
      });
      leftCol.appendChild(btn);
    });

    rightShuffled.forEach((p) => {
      const btn = document.createElement('button');
      btn.className = 'match-card';
      btn.dataset.idx = p.idx;
      btn.textContent = p.right;
      btn.addEventListener('click', () => {
        if (btn.classList.contains('matched') || quizState.answered) return;
        if (!state.selectedLeft) {
          showToast('請先點選左欄項目');
          return;
        }
        const leftBtn = state.selectedLeft;
        if (leftBtn.dataset.idx === btn.dataset.idx) {
          leftBtn.classList.remove('selected');
          leftBtn.classList.add('matched');
          btn.classList.add('matched');
          state.selectedLeft = null;
          state.matchedCount++;
          if (state.matchedCount === pairs.length) {
            completeQuestion(q, !state.hadMistake);
          }
        } else {
          state.hadMistake = true;
          leftBtn.classList.add('wrong-flash');
          btn.classList.add('wrong-flash');
          setTimeout(() => {
            leftBtn.classList.remove('wrong-flash', 'selected');
            btn.classList.remove('wrong-flash');
          }, 360);
          state.selectedLeft = null;
        }
      });
      rightCol.appendChild(btn);
    });

    grid.appendChild(leftCol);
    grid.appendChild(rightCol);
    area.appendChild(grid);
  }

  function completeQuestion(q, isCorrect) {
    quizState.answered = true;
    progress.answeredTotal++;

    if (isCorrect) {
      quizState.score++;
      progress.correctTotal++;
      if (!progress.masteredIds.includes(q.id)) {
        progress.masteredIds.push(q.id);
      }
      if (progress.mistakes[q.id]) {
        delete progress.mistakes[q.id];
      }
    } else {
      quizState.missed.push(q);
      const prev = progress.mistakes[q.id] || { count: 0 };
      progress.mistakes[q.id] = {
        count: prev.count + 1,
        lastWrong: new Date().toISOString()
      };
    }
    saveProgress();

    const feedbackBox = document.getElementById('feedbackBox');
    feedbackBox.classList.remove('hidden');
    feedbackBox.classList.add(isCorrect ? 'is-correct' : 'is-wrong');
    document.getElementById('feedbackHead').textContent = isCorrect
      ? '✓ 答對了！'
      : (q.type === 'match' ? '完成配對（過程中有配錯，已加入錯題本重溫）' : '✕ 答錯了，已收錄到錯題本');
    const kp = q.keyPoint || q.noteRef || '';
    document.getElementById('feedbackRef').textContent = kp ? `📌 核心考點：${kp}` : '📌 溫習解析';
    document.getElementById('feedbackExp').textContent = q.explanation || '';

    document.getElementById('btnNextQuestion').classList.remove('hidden');
    setTimeout(() => {
      feedbackBox.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  }

  function nextQuestion() {
    if (!quizState) return;
    if (quizState.index + 1 < quizState.questions.length) {
      quizState.index++;
      renderCurrentQuestion();
    } else {
      showQuizSummary();
    }
  }

  function showQuizSummary() {
    const total = quizState.questions.length;
    const score = quizState.score;
    const pct = Math.round((score / total) * 100);

    if (quizState.isDaily) {
      const today = todayStr();
      progress.dailyHistory[today] = {
        done: true,
        score,
        total,
        ids: quizState.questions.map((q) => q.id)
      };
      computeStreak();
      saveProgress();
    }

    document.getElementById('quizQuestionView').classList.add('hidden');
    document.getElementById('quizFooter').classList.add('hidden');
    document.getElementById('quizSummaryView').classList.remove('hidden');

    document.getElementById('summaryScore').textContent = score;
    document.getElementById('summaryTotal').textContent = total;
    document.getElementById('summaryPct').textContent = `正確率 ${pct}%`;

    const emoji = pct >= 90 ? '🏆' : pct >= 70 ? '🎉' : pct >= 50 ? '💪' : '📖';
    document.getElementById('summaryEmoji').textContent = emoji;
    document.getElementById('summaryTitle').textContent = quizState.isDaily
      ? '今日十題打卡完成！'
      : '練習完成！';
    document.getElementById('summarySub').textContent = pct >= 80
      ? '表現出色，DSE 5** 在望！'
      : '答錯的題目已存入錯題本，記得重溫核心考點與史例。';

    const missedWrap = document.getElementById('summaryMissedWrap');
    const missedList = document.getElementById('summaryMissedList');
    const btnRetry = document.getElementById('btnRetryMissed');

    if (quizState.missed.length > 0) {
      missedWrap.classList.remove('hidden');
      btnRetry.classList.remove('hidden');
      missedList.innerHTML = quizState.missed.map((q) => `
        <div class="summary-missed-item">
          <div style="font-weight:700;margin-bottom:3px;">${escapeHtml(q.question)}</div>
          <div style="color:var(--jade);font-weight:600;">答案：${escapeHtml(formatAnswerText(q))}</div>
          <div style="color:var(--ink-soft);margin-top:2px;">${escapeHtml(q.explanation)}</div>
        </div>
      `).join('');
    } else {
      missedWrap.classList.add('hidden');
      btnRetry.classList.add('hidden');
    }

    renderAll();
  }

  function closeQuiz() {
    document.getElementById('quizOverlay').classList.add('hidden');
    quizState = null;
    renderAll();
  }

  // ---------- Import / Export / Add ----------
  function handleAddFormSubmit(e) {
    e.preventDefault();
    const era = document.getElementById('addEra').value.trim();
    const topic = document.getElementById('addTopic').value.trim();
    const type = document.getElementById('addType').value;
    const category = document.getElementById('addCategory').value;
    const isHot = document.getElementById('addIsHot').checked;
    const dseYearsRaw = document.getElementById('addDseYears').value.trim();
    const dseYears = dseYearsRaw
      ? dseYearsRaw.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean)
      : [];
    const question = document.getElementById('addQuestion').value.trim();
    const explanation = document.getElementById('addExplanation').value.trim();
    const keyPoint = document.getElementById('addKeyPoint').value.trim();

    const item = {
      id: 'custom-' + Date.now(),
      era,
      topic,
      type,
      category,
      isHot,
      dseYears,
      question,
      explanation,
      keyPoint: keyPoint || topic
    };

    if (type === 'mc') {
      const opts = [0, 1, 2, 3].map((i) => document.getElementById('addOpt' + i).value.trim());
      if (opts.some((o) => !o)) {
        showToast('請填寫全部 4 個選項');
        return;
      }
      item.options = opts;
      item.answer = Number(document.getElementById('addMcAnswer').value);
    } else if (type === 'tf') {
      item.answer = document.getElementById('addTfAnswer').value === 'true';
    } else if (type === 'match') {
      const lefts = Array.from(document.querySelectorAll('.pair-l')).map((el) => el.value.trim());
      const rights = Array.from(document.querySelectorAll('.pair-r')).map((el) => el.value.trim());
      const pairs = [];
      for (let i = 0; i < lefts.length; i++) {
        if (lefts[i] && rights[i]) pairs.push({ left: lefts[i], right: rights[i] });
      }
      if (pairs.length < 3) {
        showToast('配對題最少需要 3 組配對');
        return;
      }
      item.pairs = pairs;
    }

    saveCustomQuestions([item]);
    e.target.reset();
    toggleAddTypeFields();
    renderAll();
    showToast('已成功加入題庫！');
  }

  function parseImportText(raw) {
    const trimmed = raw.trim();
    if (!trimmed) throw new Error('請貼上 JSON 或 CSV 內容');

    if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      return arr.map((q, idx) => normalizeQuestion(q, idx)).filter(Boolean);
    }

    const lines = trimmed.split(/\r?\n/).filter((l) => l.trim());
    if (lines.length < 2) throw new Error('CSV 格式至少需要標題列及一筆題目');
    const headers = splitCsvLine(lines[0]).map((h) => h.trim());
    const result = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = splitCsvLine(lines[i]);
      const row = {};
      headers.forEach((h, idx) => (row[h] = (cols[idx] || '').trim()));
      const type = (row.type || 'mc').toLowerCase();
      const obj = {
        id: row.id || `imp-${Date.now()}-${i}`,
        era: row.era || '自訂時期',
        topic: row.topic || '自訂課題',
        type,
        category: row.category || '史實例子',
        isHot: ['true', '1', '是', 'yes'].includes((row.isHot || '').toLowerCase()),
        dseYears: row.dseYears ? row.dseYears.split(/[;|,，\s]+/).filter(Boolean) : [],
        question: row.question,
        explanation: row.explanation || '',
        keyPoint: row.keyPoint || row.noteRef || row.topic || ''
      };
      if (type === 'mc') {
        obj.options = [row.optA, row.optB, row.optC, row.optD].filter(Boolean);
        const ansRaw = (row.answer || '0').toUpperCase();
        const letterMap = { A: 0, B: 1, C: 2, D: 3 };
        obj.answer = ansRaw in letterMap ? letterMap[ansRaw] : Number(ansRaw) || 0;
      } else if (type === 'tf') {
        obj.answer = ['true', '1', '正確', '是', 'yes'].includes((row.answer || '').toLowerCase());
      } else if (type === 'match' && row.pairs) {
        obj.pairs = row.pairs.split(';').map((seg) => {
          const [l, r] = seg.split('=');
          return l && r ? { left: l.trim(), right: r.trim() } : null;
        }).filter(Boolean);
      }
      const norm = normalizeQuestion(obj, i);
      if (norm) result.push(norm);
    }
    return result;
  }

  function normalizeQuestion(q, idx) {
    if (!q || !q.question || !q.type) return null;
    const base = {
      id: q.id || `imp-${Date.now()}-${idx}`,
      era: q.era || '自訂時期',
      topic: q.topic || '自訂課題',
      type: q.type,
      category: q.category || '史實例子',
      isHot: Boolean(q.isHot),
      dseYears: Array.isArray(q.dseYears) ? q.dseYears.map(String) : [],
      question: String(q.question),
      explanation: String(q.explanation || ''),
      keyPoint: String(q.keyPoint || q.noteRef || q.topic || '')
    };
    if (q.type === 'mc' && Array.isArray(q.options) && q.options.length >= 2) {
      return { ...base, options: q.options.map(String), answer: Number(q.answer) || 0 };
    }
    if (q.type === 'tf') {
      return { ...base, answer: Boolean(q.answer) };
    }
    if (q.type === 'match' && Array.isArray(q.pairs) && q.pairs.length >= 2) {
      return { ...base, pairs: q.pairs };
    }
    return null;
  }

  function splitCsvLine(line) {
    const out = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur);
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur);
    return out;
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  function exportCSV() {
    const header = 'id,era,topic,type,category,isHot,dseYears,question,optA,optB,optC,optD,answer,pairs,explanation,keyPoint';
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = questions.map((q) => {
      const opts = q.type === 'mc' ? q.options : ['', '', '', ''];
      const ans = q.type === 'mc' ? ['A', 'B', 'C', 'D'][q.answer] : q.type === 'tf' ? String(q.answer) : '';
      const pairs = q.type === 'match' ? (q.pairs || []).map((p) => `${p.left}=${p.right}`).join(';') : '';
      const years = Array.isArray(q.dseYears) ? q.dseYears.join(';') : '';
      return [
        q.id, q.era, q.topic, q.type, q.category || '', q.isHot ? 'true' : 'false', years, q.question,
        opts[0], opts[1], opts[2], opts[3],
        ans, pairs, q.explanation, q.keyPoint || q.noteRef || ''
      ].map(esc).join(',');
    });
    downloadFile(`dse-chist-bank-${todayStr()}.csv`, '\uFEFF' + [header, ...rows].join('\n'), 'text/csv;charset=utf-8');
    showToast('已匯出 CSV 檔案');
  }

  // ---------- Helpers ----------
  function priorityLabel(p) {
    return p === 1 ? '⭐⭐⭐ 必溫' : p === 2 ? '⭐⭐ 保險' : '⭐ 冷卻';
  }

  function priorityBadgeHtml(p) {
    const cls = p === 1 ? 'tag-p1' : p === 2 ? 'tag-p2' : 'tag-p3';
    return `<span class="tag ${cls}">${priorityLabel(p)}</span>`;
  }

  function typeLabel(t) {
    return t === 'mc' ? '選擇題' : t === 'tf' ? '是非題' : '配對題';
  }

  function formatAnswerText(q) {
    if (q.type === 'mc') {
      const letters = ['A', 'B', 'C', 'D'];
      return `${letters[q.answer]}. ${q.options[q.answer] || ''}`;
    }
    if (q.type === 'tf') {
      return q.answer ? '⭕ 正確' : '❌ 錯誤';
    }
    if (q.type === 'match') {
      return (q.pairs || []).map((p) => `${p.left}→${p.right}`).join('；');
    }
    return '';
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  function toggleAddTypeFields() {
    const t = document.getElementById('addType').value;
    document.getElementById('addFieldsMC').classList.toggle('hidden', t !== 'mc');
    document.getElementById('addFieldsTF').classList.toggle('hidden', t !== 'tf');
    document.getElementById('addFieldsMatch').classList.toggle('hidden', t !== 'match');
  }

  // ---------- Events ----------
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.target;
        document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.tab === target));
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
    });

    document.getElementById('btnStartDaily').addEventListener('click', () => {
      startQuiz(getDailyQuestions(), '每日十題打卡', true);
    });
    document.getElementById('btnStartRandom').addEventListener('click', () => {
      startQuiz(shuffle(questions).slice(0, 10), '隨機十題挑戰', false);
    });
    document.getElementById('btnPriority1').addEventListener('click', () => {
      const list = questions.filter((q) => (q.priority || 3) === 1);
      startQuiz(shuffle(list).slice(0, 10), '⭐⭐⭐ 第一梯隊・必溫特訓', false);
    });
    document.getElementById('btnPriority2').addEventListener('click', () => {
      const list = questions.filter((q) => (q.priority || 3) === 2);
      startQuiz(shuffle(list).slice(0, 10), '⭐⭐ 第二梯隊・保險特訓', false);
    });
    document.getElementById('btnPriority3').addEventListener('click', () => {
      const list = questions.filter((q) => (q.priority || 3) === 3);
      startQuiz(shuffle(list).slice(0, 10), '⭐ 第三梯隊・冷卻速溫', false);
    });
    document.getElementById('btnQuickHot').addEventListener('click', () => {
      const hotList = questions.filter((q) => q.isHotTopic || q.isHot);
      startQuiz(shuffle(hotList).slice(0, 10), '🔥 大熱課題特訓', false);
    });
    document.getElementById('btnQuickHotType').addEventListener('click', () => {
      const list = questions.filter((q) => q.isHotType);
      startQuiz(shuffle(list).slice(0, 10), '🎯 大熱題型特訓', false);
    });
    document.getElementById('btnQuickRapid').addEventListener('click', () => {
      const rapidList = questions.filter((q) => q.isQuick);
      startQuiz(shuffle(rapidList).slice(0, 10), '⚡ 最少字快答（Point名・史例）', false);
    });
    document.getElementById('btnGoFlashcards').addEventListener('click', () => {
      document.querySelector('.nav-item[data-target="flashcards"]')?.click();
    });
    document.getElementById('btnQuickMistakes').addEventListener('click', () => {
      const mList = questions.filter((q) => progress.mistakes[q.id]);
      if (mList.length === 0) {
        showToast('暫時沒有錯題，做得好！');
      } else {
        startQuiz(shuffle(mList).slice(0, 10), '📕 錯題急救', false);
      }
    });

    // Flashcard events
    document.querySelectorAll('#fcKindFilter .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        fcKindFilter = chip.dataset.fckind;
        document.querySelectorAll('#fcKindFilter .chip').forEach((c) => c.classList.toggle('active', c === chip));
        fcIndex = 0;
        rebuildFlashcardDeck(false);
        renderFlashcards();
      });
    });
    document.getElementById('fcEraFilter').addEventListener('change', (e) => {
      fcEraFilter = e.target.value;
      fcIndex = 0;
      rebuildFlashcardDeck(false);
      renderFlashcards();
    });
    document.getElementById('btnFcShuffle').addEventListener('click', () => {
      fcIndex = 0;
      rebuildFlashcardDeck(true);
      renderFlashcards();
      showToast('已隨機洗牌');
    });
    document.getElementById('fcCard').addEventListener('click', () => {
      document.getElementById('fcCard').classList.toggle('flipped');
    });
    document.getElementById('btnFcPrev').addEventListener('click', () => {
      if (fcDeck.length === 0) return;
      fcIndex = (fcIndex - 1 + fcDeck.length) % fcDeck.length;
      renderFlashcards();
    });
    document.getElementById('btnFcNext').addEventListener('click', () => {
      if (fcDeck.length === 0) return;
      fcIndex = (fcIndex + 1) % fcDeck.length;
      renderFlashcards();
    });
    document.getElementById('btnFcAgain').addEventListener('click', () => {
      if (fcDeck.length === 0) return;
      const c = fcDeck[fcIndex];
      progress.masteredFlashcardIds = (progress.masteredFlashcardIds || []).filter((id) => id !== c.id);
      saveProgress();
      fcIndex = (fcIndex + 1) % fcDeck.length;
      renderHome();
      renderFlashcards();
    });
    document.getElementById('btnFcKnow').addEventListener('click', () => {
      if (fcDeck.length === 0) return;
      const c = fcDeck[fcIndex];
      if (!Array.isArray(progress.masteredFlashcardIds)) progress.masteredFlashcardIds = [];
      if (!progress.masteredFlashcardIds.includes(c.id)) progress.masteredFlashcardIds.push(c.id);
      saveProgress();
      if (fcKindFilter === 'unmastered') {
        rebuildFlashcardDeck(false);
      } else {
        fcIndex = (fcIndex + 1) % fcDeck.length;
      }
      renderHome();
      renderFlashcards();
      showToast('✓ 已標記背熟');
    });
    document.getElementById('btnFcStartQuickQuiz').addEventListener('click', () => {
      const pool = questions.filter((q) => {
        if (fcEraFilter !== 'all' && q.era !== fcEraFilter) return false;
        return Boolean(q.isQuick);
      });
      const fallback = pool.length > 0 ? pool : questions.filter((q) => q.isQuick);
      const label = fcEraFilter === 'all' ? '⚡ 最少字快答（全時期）' : `⚡ 最少字快答 · ${fcEraFilter}`;
      startQuiz(shuffle(fallback).slice(0, 10), label, false);
    });

    document.querySelectorAll('#topicTypeFilter .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        currentTopicFilter = chip.dataset.qtype;
        document.querySelectorAll('#topicTypeFilter .chip').forEach((c) => c.classList.toggle('active', c === chip));
        renderTopics();
      });
    });

    document.getElementById('btnReviewMistakes').addEventListener('click', () => {
      const mList = questions.filter((q) => progress.mistakes[q.id]);
      startQuiz(shuffle(mList), '錯題本重練', false);
    });

    document.getElementById('btnCloseQuiz').addEventListener('click', closeQuiz);
    document.getElementById('btnNextQuestion').addEventListener('click', nextQuestion);
    document.getElementById('btnFinishSummary').addEventListener('click', closeQuiz);
    document.getElementById('btnPlayAgain').addEventListener('click', () => {
      startQuiz(shuffle(questions).slice(0, 10), '隨機十題挑戰', false);
    });
    document.getElementById('btnRetryMissed').addEventListener('click', () => {
      if (quizState && quizState.missed.length > 0) {
        startQuiz(shuffle(quizState.missed), '重練本局錯題', false);
      }
    });

    document.querySelectorAll('.subtab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sub = btn.dataset.subtab;
        document.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.subtab-panel').forEach((p) => p.classList.toggle('active', p.id === 'subtab-' + sub));
      });
    });

    document.getElementById('manageSearch').addEventListener('input', renderManageList);
    document.getElementById('manageEraFilter').addEventListener('change', renderManageList);
    document.getElementById('addType').addEventListener('change', toggleAddTypeFields);
    document.getElementById('addQuestionForm').addEventListener('submit', handleAddFormSubmit);

    document.getElementById('btnCopyPrompt').addEventListener('click', () => {
      const promptText = `請根據我提供的 HKDSE 中國歷史課題內容，以繁體中文出 10 條練習題（包含 mc 選擇題、tf 是非題、match 配對題，重點考核史實例子、關鍵數據及人物制度），只輸出以下 JSON 陣列格式，題目與解析中切勿標明資料來源：\n[\n  {"era":"近代史：新中國","topic":"改革開放","type":"mc","category":"關鍵數據","isHot":true,"dseYears":["2025","2023"],"question":"...","options":["A","B","C","D"],"answer":0,"explanation":"...","keyPoint":"經濟特區"}\n]`;
      navigator.clipboard?.writeText(promptText).then(() => {
        showToast('已複製出題格式指令！');
      }).catch(() => {
        document.getElementById('importTextarea').value = promptText;
        showToast('已將指令貼到下方文字框');
      });
    });

    document.getElementById('btnFillSample').addEventListener('click', () => {
      const sample = [
        {
          era: '古代史：唐宋',
          topic: '安史之亂',
          type: 'mc',
          category: '關鍵數據',
          isHot: true,
          dseYears: ['2024', '2020'],
          question: '唐代安史之亂爆發於哪一年，並歷時約多久？',
          options: ['755年，歷時約八年', '742年，歷時約三年', '763年，歷時約十年', '780年，歷時約五年'],
          answer: 0,
          explanation: '安史之亂爆發於唐玄宗天寶十四年（755年），至唐代宗廣德元年（763年）平定，前後歷時約八年，成為唐代由盛轉衰的轉捩點。',
          keyPoint: '安史之亂爆發年份與歷時'
        }
      ];
      document.getElementById('importTextarea').value = JSON.stringify(sample, null, 2);
    });

    document.getElementById('importFileInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        document.getElementById('importTextarea').value = String(reader.result || '');
        showToast(`已讀取 ${file.name}，請按「匯入並合併題庫」`);
      };
      reader.readAsText(file, 'utf-8');
    });

    document.getElementById('btnRunImport').addEventListener('click', () => {
      try {
        const items = parseImportText(document.getElementById('importTextarea').value);
        if (items.length === 0) {
          showToast('未偵測到有效題目，請檢查格式');
          return;
        }
        saveCustomQuestions(items);
        document.getElementById('importTextarea').value = '';
        renderAll();
        showToast(`成功匯入 ${items.length} 道新題目！`);
      } catch (err) {
        showToast('匯入失敗：' + err.message);
      }
    });

    document.getElementById('btnClearImport').addEventListener('click', () => {
      document.getElementById('importTextarea').value = '';
    });

    document.getElementById('btnExportJSON').addEventListener('click', () => {
      downloadFile(
        `dse-chist-bank-${todayStr()}.json`,
        JSON.stringify(questions, null, 2),
        'application/json;charset=utf-8'
      );
      showToast('已匯出 JSON 題庫');
    });

    document.getElementById('btnExportCSV').addEventListener('click', exportCSV);

    document.getElementById('btnResetBank').addEventListener('click', () => {
      if (confirm('確定要還原至預設題庫？（自訂匯入的題目會被清除，但打卡紀錄會保留）')) {
        localStorage.removeItem(STORAGE_KEYS.CUSTOM_BANK);
        localStorage.removeItem(STORAGE_KEYS.REMOVED_IDS);
        loadQuestions();
        renderAll();
        showToast('已還原預設題庫');
      }
    });
  }

  document.addEventListener('DOMContentLoaded', init);
})();
