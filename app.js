/* DSE 中史每日十題 — App Logic (v7: 含 DSE 卷一操卷與 2027 AI 預測模組) */
(function () {
  'use strict';

  const STORAGE_KEYS = {
    CUSTOM_BANK: 'dse_chist_custom_bank_v1',
    REMOVED_IDS: 'dse_chist_removed_ids_v1',
    PROGRESS: 'dse_chist_progress_v1',
    DRILL_STATE: 'dse_chist_drill_state_v7',
    SAVED_EXAMPLES: 'dse_chist_saved_examples_v8',
    NOTES_STATE: 'dse_chist_notes_state_v11',
    LAYOUT_MODE: 'dse_chist_layout_mode_v12'
  };

  // ---------- State ----------
  let questions = [];
  let flashcards = [];
  let examDrills = [];
  let examples = [];
  let notesBooks = [];
  let progress = loadProgress();
  let drillUserState = loadDrillUserState();
  let savedExampleIds = loadSavedExamples();
  let notesState = loadNotesState();

  let currentTopicFilter = 'all';
  let fcKindFilter = 'all';
  let fcEraFilter = 'all';
  let fcDeck = [];
  let fcIndex = 0;
  let quizState = null;

  // Exam Drill UI state
  let drillFilter = 'all';
  let drillEraFilter = 'all';
  let drillSession = null; // { list, index, modeLabel, freeMode }

  // Pure Historical Examples Vault UI state (v8)
  let exFilter = 'all';
  let exEraFilter = 'all';
  let exMaskMode = false;
  let lastActiveTab = 'home';

  // Full Paper 1 Mock Exam state (v10)
  let mockPaper = null;
  let mockStep = 0; // 0: 1A, 1: 1B, 2: 2A (3 choose 1), 3: 2B (3 choose 1)
  let mockRemainingSec = 135 * 60;
  let mockTimerPaused = false;
  let mockTimerInterval = null;

  // Offline Notes Reader state (v11)
  let activeNoteBook = null;
  let activeNotePageIdx = 0;
  let noteZoomPct = 100;
  let noteScrollMode = false;
  let layoutMode = loadLayoutMode();

  // ---------- Init ----------
  function init() {
    applyLayoutMode();
    loadQuestions();
    loadFlashcards();
    loadExamDrills();
    loadExamples();
    loadNotesBooks();
    registerSW();
    bindEvents();
    renderAll();
  }

  function loadLayoutMode() {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.LAYOUT_MODE);
      if (saved === 'wide' || saved === 'mobile') return saved;
      return window.innerWidth >= 768 ? 'wide' : 'mobile';
    } catch {
      return 'mobile';
    }
  }

  function applyLayoutMode() {
    const isWide = layoutMode === 'wide';
    document.body.classList.toggle('layout-wide', isWide);
    const btn = document.getElementById('btnToggleLayout');
    if (btn) {
      btn.textContent = isWide ? '📱 手機版' : '💻 電腦／iPad';
      btn.classList.toggle('active', isWide);
      btn.title = isWide ? '切換回手機單欄介面' : '切換為電腦／iPad 寬屏介面';
    }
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

  function loadSavedExamples() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SAVED_EXAMPLES);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveSavedExamples() {
    localStorage.setItem(STORAGE_KEYS.SAVED_EXAMPLES, JSON.stringify(savedExampleIds));
  }

  function loadExamples() {
    examples = Array.isArray(window.BUILTIN_EXAMPLES) ? window.BUILTIN_EXAMPLES.slice() : [];
  }

  function loadNotesState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.NOTES_STATE);
      return raw ? JSON.parse(raw) : { lastPages: {}, bookmarks: {} };
    } catch {
      return { lastPages: {}, bookmarks: {} };
    }
  }

  function saveNotesState() {
    try {
      localStorage.setItem(STORAGE_KEYS.NOTES_STATE, JSON.stringify(notesState));
    } catch {}
  }

  function loadNotesBooks() {
    notesBooks = Array.isArray(window.BUILTIN_NOTES) ? window.BUILTIN_NOTES.slice() : [];
  }

  function loadDrillUserState() {
    const fallback = {
      masteredIds: [],
      reviewIds: [],
      drafts: {} // { [drillId]: { rows: [{pt, ex}], freeText: '', updatedAt } }
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.DRILL_STATE);
      if (!raw) return fallback;
      const parsed = JSON.parse(raw);
      return {
        masteredIds: Array.isArray(parsed.masteredIds) ? parsed.masteredIds : [],
        reviewIds: Array.isArray(parsed.reviewIds) ? parsed.reviewIds : [],
        drafts: parsed.drafts && typeof parsed.drafts === 'object' ? parsed.drafts : {}
      };
    } catch {
      return fallback;
    }
  }

  function saveDrillUserState() {
    localStorage.setItem(STORAGE_KEYS.DRILL_STATE, JSON.stringify(drillUserState));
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

  function loadExamDrills() {
    examDrills = Array.isArray(window.BUILTIN_EXAM_DRILLS) ? window.BUILTIN_EXAM_DRILLS.slice() : [];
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
    renderDrillTab();
    renderFlashcards();
    renderTopics();
    renderMistakes();
    renderManage();
    renderExamplesTab();
    renderNotesShelf();
  }

  function renderHeader() {
    const d = new Date();
    const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
    document.getElementById('headerDate').textContent =
      `${d.getMonth() + 1}月${d.getDate()}日（週${weekdays[d.getDay()]}）· 試卷一`;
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
      dailyHeroDesc.textContent = '今日打卡已完成！隨時可以去「操卷」寫 Point 或挑戰隨機十題。';
      btnStartDaily.textContent = '重溫今日十題';
    } else {
      dailyTag.textContent = '今日挑戰';
      dailyProgText.textContent = `0 / ${Math.min(10, questions.length)} 題`;
      dailyProgBar.style.width = '0%';
      dailyHeroDesc.textContent = '甲部（上古至十九世紀中葉）＋ 乙部（十九世紀中葉至二十世紀末）';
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

    // Drill summary on home banner & badge
    const drillMastered = drillUserState.masteredIds.filter((id) =>
      examDrills.some((d) => d.id === id)
    ).length;
    const drillReviewCount = drillUserState.reviewIds.filter((id) =>
      examDrills.some((d) => d.id === id)
    ).length;
    const predictCnt = examDrills.filter((d) => d.sourceType === 'predict2027').length;
    document.getElementById('homeDrillSub').textContent =
      `含 ${predictCnt} 題 2027 預測 · 已掌握 ${drillMastered} / ${examDrills.length} 題`;

    const exSavedCount = savedExampleIds.filter((id) => examples.some((e) => e.id === id)).length;
    const homeExSub = document.getElementById('homeExSub');
    if (homeExSub) {
      homeExSub.textContent = `只收錄數據・條約・人物・制度 · 共 ${examples.length} 條（已收藏 ${exSavedCount}）`;
    }
    const homeNotesSub = document.getElementById('homeNotesSub');
    if (homeNotesSub) {
      const totalPages = notesBooks.reduce((s, b) => s + (b.pages?.length || 0), 0);
      homeNotesSub.textContent = `已收錄 ${notesBooks.length} 冊（共 ${totalPages} 頁）`;
    }

    const drillBadge = document.getElementById('navDrillBadge');
    if (drillReviewCount > 0) {
      drillBadge.textContent = drillReviewCount > 99 ? '99+' : drillReviewCount;
      drillBadge.classList.remove('hidden');
    } else {
      drillBadge.classList.add('hidden');
    }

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
    document.getElementById('bankCountLabel').textContent = `題庫 ${questions.length} ＋ 操卷 ${examDrills.length} 題`;
    document.getElementById('statAnswered').textContent = progress.answeredTotal;
    document.getElementById('statAccuracy').textContent = `${acc}%`;
    document.getElementById('statMastered').textContent = progress.masteredIds.length;
    document.getElementById('statBestStreak').textContent = progress.bestStreak;
  }

  // ---------- NEW v7: EXAM DRILL TAB ----------
  function getFilteredDrills() {
    const keyword = (document.getElementById('drillSearch')?.value || '').trim().toLowerCase();
    const masteredSet = new Set(drillUserState.masteredIds);
    const reviewSet = new Set(drillUserState.reviewIds);

    return examDrills.filter((d) => {
      if (drillEraFilter !== 'all' && d.era !== drillEraFilter) return false;
      if (drillFilter === 'predict2027' && d.sourceType !== 'predict2027') return false;
      if (drillFilter === 'pastpaper' && d.sourceType !== 'pastpaper') return false;
      if (drillFilter === 'p1' && (d.priority || 3) !== 1) return false;
      if (drillFilter === 'part1' && d.paperPart !== 'part1') return false;
      if (drillFilter === 'part2' && d.paperPart !== 'part2') return false;
      if (drillFilter === 'secA' && d.section !== '甲部：上古至十九世紀中葉') return false;
      if (drillFilter === 'secB' && d.section !== '乙部：十九世紀中葉至二十世紀末') return false;
      if (drillFilter === 'review' && !reviewSet.has(d.id)) return false;
      if (drillFilter === 'unpracticed' && (masteredSet.has(d.id) || reviewSet.has(d.id) || hasDrillDraft(d.id))) return false;

      if (!keyword) return true;
      const mpText = (d.modelPoints || [])
        .map((m) => `${m.point} ${(m.examples || []).join(' ')} ${(m.keywords || []).join(' ')}`)
        .join(' ')
        .toLowerCase();
      return (
        d.topic.toLowerCase().includes(keyword) ||
        d.era.toLowerCase().includes(keyword) ||
        d.prompt.toLowerCase().includes(keyword) ||
        (d.sourceLabel || '').toLowerCase().includes(keyword) ||
        mpText.includes(keyword)
      );
    });
  }

  function hasDrillDraft(id) {
    const draft = drillUserState.drafts[id];
    if (!draft) return false;
    if ((draft.freeText || '').trim()) return true;
    return Array.isArray(draft.rows) && draft.rows.some((r) => (r.pt || '').trim() || (r.ex || '').trim());
  }

  function renderDrillTab() {
    const eraSelect = document.getElementById('drillEraFilter');
    if (eraSelect) {
      const eras = Array.from(new Set(examDrills.map((d) => d.era)));
      const prev = eraSelect.value;
      eraSelect.innerHTML = '<option value="all">全部時期</option>' +
        eras.map((e) => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join('');
      if (eras.includes(prev)) eraSelect.value = prev;
    }

    const masteredSet = new Set(drillUserState.masteredIds);
    const reviewSet = new Set(drillUserState.reviewIds);
    const masteredCnt = examDrills.filter((d) => masteredSet.has(d.id)).length;
    const reviewCnt = examDrills.filter((d) => reviewSet.has(d.id)).length;

    document.getElementById('drillHeroStat').textContent = `已掌握 ${masteredCnt} / ${examDrills.length} 題`;
    const btnRev = document.getElementById('btnDrillReviewQueue');
    btnRev.textContent = reviewCnt > 0 ? `🔖 重操待加強 (${reviewCnt})` : '🔖 待重操 (0)';

    const filtered = getFilteredDrills();
    document.getElementById('drillCountInfo').textContent = `顯示 ${filtered.length} / ${examDrills.length} 題`;
    renderMockHistoryCard();

    const listEl = document.getElementById('drillList');
    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="empty-state"><div class="empty-emoji">📝</div><p>此篩選暫無操卷題目<br/>試試切換「全部題目」或「🔮 2027 預測」。</p></div>`;
      return;
    }

    listEl.innerHTML = '';
    filtered.forEach((d, idx) => {
      const isPred = d.sourceType === 'predict2027';
      const isMastered = masteredSet.has(d.id);
      const isReview = reviewSet.has(d.id);
      const hasDraft = hasDrillDraft(d.id);

      let statusHtml = '<span class="drill-status-chip new">🆕 尚未作答</span>';
      if (isMastered) statusHtml = '<span class="drill-status-chip mastered">✓ 已掌握</span>';
      else if (isReview) statusHtml = '<span class="drill-status-chip review">🔖 待重操</span>';
      else if (hasDraft) statusHtml = '<span class="drill-status-chip draft">✍️ 已存草稿</span>';

      const card = document.createElement('div');
      card.className = `drill-card ${isPred ? 'is-predict' : 'is-pastpaper'} ${isMastered ? 'is-mastered' : ''}`;
      const partTagHtml = d.paperPart === 'part1'
        ? '<span class="tag tag-part1">📌 第一部分・必答</span>'
        : '<span class="tag tag-part2">📝 第二部分・選答</span>';
      card.innerHTML = `
        <div class="drill-card-tags">
          <span class="tag ${isPred ? 'tag-predict' : 'tag-pp'}">${escapeHtml(d.sourceLabel)}</span>
          ${partTagHtml}
          ${priorityBadgeHtml(d.priority || 2)}
          <span class="tag tag-marks">${escapeHtml(d.marks)} 分</span>
          <span class="tag tag-era">${escapeHtml(d.era)}</span>
        </div>
        <h3 class="drill-card-topic">${escapeHtml(d.topic)}</h3>
        <p class="drill-card-prompt">${escapeHtml(d.prompt)}</p>
        <div class="drill-card-foot">
          ${statusHtml}
          <button class="btn ${isPred ? 'btn-drill-primary' : 'btn-primary'} btn-sm btn-open-drill">開始操卷 →</button>
        </div>
      `;
      card.querySelector('.btn-open-drill').addEventListener('click', () => {
        openDrillSession(filtered, idx, isPred ? '🔮 2027 AI 預測操卷' : '📄 DSE 真題操卷');
      });
      listEl.appendChild(card);
    });
  }

  function openDrillSession(list, startIndex, modeLabel) {
    if (!list || list.length === 0) {
      showToast('暫無符合條件的操卷題目');
      return;
    }
    drillSession = {
      list,
      index: Math.max(0, Math.min(startIndex, list.length - 1)),
      modeLabel,
      freeMode: false
    };
    document.getElementById('drillOverlay').classList.remove('hidden');
    renderCurrentDrill();
  }

  function closeDrillSession() {
    saveCurrentDrillDraftFromDOM();
    document.getElementById('drillOverlay').classList.add('hidden');
    drillSession = null;
    renderHome();
    renderDrillTab();
  }

  function getDrillDraft(d) {
    const existing = drillUserState.drafts[d.id];
    const minRows = Math.max(2, d.requiredPointsCount || 3);
    if (existing) {
      const rows = Array.isArray(existing.rows) && existing.rows.length > 0
        ? existing.rows.map((r) => ({ pt: r.pt || '', ex: r.ex || '' }))
        : Array.from({ length: minRows }, () => ({ pt: '', ex: '' }));
      return { rows, freeText: existing.freeText || '' };
    }
    return {
      rows: Array.from({ length: minRows }, () => ({ pt: '', ex: '' })),
      freeText: ''
    };
  }

  function saveCurrentDrillDraftFromDOM() {
    if (!drillSession) return;
    const d = drillSession.list[drillSession.index];
    if (!d) return;
    const rowEls = document.querySelectorAll('#drillStructuredWrap .drill-point-row');
    const rows = Array.from(rowEls).map((el) => ({
      pt: el.querySelector('.dp-pt')?.value || '',
      ex: el.querySelector('.dp-ex')?.value || ''
    }));
    const freeText = document.getElementById('drillFreeTextarea')?.value || '';
    drillUserState.drafts[d.id] = {
      rows,
      freeText,
      updatedAt: new Date().toISOString()
    };
    saveDrillUserState();
  }

  function renderCurrentDrill() {
    if (!drillSession) return;
    const d = drillSession.list[drillSession.index];
    const total = drillSession.list.length;
    const num = drillSession.index + 1;

    document.getElementById('drillModeLabel').textContent = drillSession.modeLabel;
    document.getElementById('drillCounter').textContent = `${num} / ${total}`;
    document.getElementById('drillProgressBar').style.width = `${(num / total) * 100}%`;

    const isPred = d.sourceType === 'predict2027';
    document.getElementById('drillModalTags').innerHTML = `
      <span class="tag ${isPred ? 'tag-predict' : 'tag-pp'}">${escapeHtml(d.sourceLabel)}</span>
      ${priorityBadgeHtml(d.priority || 2)}
      <span class="tag tag-marks">${escapeHtml(d.marks)} 分</span>
      <span class="tag tag-era">${escapeHtml(d.era)}</span>
      <span class="tag tag-topic">${escapeHtml(d.topic)}</span>
      ${d.examType ? `<span class="tag tag-cat">${escapeHtml(d.examType)}</span>` : ''}
    `;

    const predBox = document.getElementById('drillPredictBox');
    if (d.predictReason) {
      predBox.innerHTML = `<strong>🎯 2027 預測依據：</strong>${escapeHtml(d.predictReason)}`;
      predBox.classList.remove('hidden');
    } else {
      predBox.classList.add('hidden');
    }

    const srcBox = document.getElementById('drillSourceBox');
    if (d.sourceMaterial) {
      srcBox.innerHTML = `<strong>📜 資料情境：</strong>${escapeHtml(d.sourceMaterial)}`;
      srcBox.classList.remove('hidden');
    } else {
      srcBox.classList.add('hidden');
    }

    document.getElementById('drillPromptText').textContent = d.prompt;

    // Render inputs from draft
    const draft = getDrillDraft(d);
    renderDrillPointRows(draft.rows);
    document.getElementById('drillFreeTextarea').value = draft.freeText;
    updateDrillInputModeUI();

    // Hide feedback until checked
    document.getElementById('drillFeedbackArea').classList.add('hidden');

    // Update footer rating button labels to reflect current state
    const isMastered = drillUserState.masteredIds.includes(d.id);
    const isReview = drillUserState.reviewIds.includes(d.id);
    document.getElementById('btnDrillMarkMaster').textContent = isMastered ? '✓ 已掌握（再按取消）' : '✓ 已掌握';
    document.getElementById('btnDrillMarkReview').textContent = isReview ? '🔖 已標待重操' : '🔖 待重操';

    document.getElementById('drillModalBody').scrollTop = 0;
  }

  function renderDrillPointRows(rows) {
    const wrap = document.getElementById('drillStructuredWrap');
    wrap.innerHTML = '';
    rows.forEach((r, idx) => {
      const div = document.createElement('div');
      div.className = 'drill-point-row';
      div.innerHTML = `
        <div class="drill-point-row-label">Point ${idx + 1}</div>
        <input type="text" class="input dp-pt" placeholder="Point 名／核心論點（例：設軍機處架空議政王大臣）" value="${escapeHtml(r.pt)}" />
        <input type="text" class="input dp-ex" placeholder="史例／人物／數據（例：雍正西北用兵、跪受筆錄、廷寄）" value="${escapeHtml(r.ex)}" />
      `;
      div.querySelectorAll('input').forEach((inp) => {
        inp.addEventListener('input', () => saveCurrentDrillDraftFromDOM());
      });
      wrap.appendChild(div);
    });
  }

  function updateDrillInputModeUI() {
    const isFree = Boolean(drillSession?.freeMode);
    document.getElementById('drillStructuredWrap').classList.toggle('hidden', isFree);
    document.getElementById('drillFreeWrap').classList.toggle('hidden', !isFree);
    document.getElementById('btnAddDrillPointRow').classList.toggle('hidden', isFree);
    document.getElementById('btnToggleDrillInputMode').textContent = isFree ? '切換結構化 Point＋史例' : '切換自由速寫';
  }

  function collectUserDrillAnswerText() {
    saveCurrentDrillDraftFromDOM();
    if (!drillSession) return '';
    const d = drillSession.list[drillSession.index];
    const draft = drillUserState.drafts[d.id] || { rows: [], freeText: '' };
    const rowText = (draft.rows || []).map((r) => `${r.pt || ''} ${r.ex || ''}`).join(' ');
    return `${rowText} ${draft.freeText || ''}`.trim();
  }

  function normalizeForMatch(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[\s，。、；：「」『』（）()【】\[\].,!?:;'"\-—–\/]/g, '');
  }

  function renderRubricReportHtml(res, showGeminiPrompt = true) {
    const modeBadge = res.mode === 'gemini'
      ? '✨ Gemini 2.5 Flash 考評局深度批改'
      : '🤖 考評局試卷一評分準則自動批改（離線引擎）';
    const dimsHtml = (res.dimensions || []).map((dm) => {
      const w = dm.max > 0 ? Math.round((dm.score / dm.max) * 100) : 0;
      return `
        <div class="rubric-dim-row">
          <div class="rubric-dim-head"><span>${escapeHtml(dm.name)}</span><span>${dm.score} / ${dm.max}%</span></div>
          <div class="rubric-dim-bar"><div class="rubric-dim-fill" style="width:${w}%"></div></div>
        </div>
      `;
    }).join('');
    const strHtml = (res.strengths || []).length > 0
      ? `<div class="rubric-section"><h4>✅ 得分亮點（優點）</h4><ul>${res.strengths.map((s) => `<li>${escapeHtml(s)}</li>`).join('')}</ul></div>`
      : '';
    const weakHtml = (res.weaknesses || []).length > 0
      ? `<div class="rubric-section"><h4>⚠️ 失分原因與待補史例</h4><ul>${res.weaknesses.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul></div>`
      : '';
    const errNote = res.geminiError
      ? `<div class="muted-text small-info" style="color:#B45309;">⚠️ ${escapeHtml(res.geminiError)}</div>`
      : '';
    const apiTip = showGeminiPrompt && res.mode !== 'gemini'
      ? `<div style="margin-top:8px;text-align:right;"><button class="btn btn-ghost btn-xs btn-open-key-inline">🔑 連接 Gemini API 升級深度評改（可選）</button></div>`
      : '';
    return `
      <div class="rubric-mode-tag">${modeBadge}</div>
      ${errNote}
      <div class="rubric-top-row">
        <div>
          <div class="rubric-score-big">${res.score} <span>/ ${res.maxMarks} 分（${res.pct}%）</span></div>
        </div>
        <span class="rubric-grade-pill ${res.level.cls}">${escapeHtml(res.level.band)} · 預測 ${escapeHtml(res.level.grade)}</span>
      </div>
      <p style="margin:0 0 8px;font-size:13.5px;line-height:1.5;font-weight:600;">${escapeHtml(res.overallComment)}</p>
      <div class="rubric-dims">${dimsHtml}</div>
      ${strHtml}
      ${weakHtml}
      <div class="rubric-upgrade-box"><strong>🚀 升 Grade 建議：</strong>${escapeHtml(res.upgradeAdvice)}</div>
      ${apiTip}
    `;
  }

  async function evaluateDrillAnswer(directReveal = false) {
    if (!drillSession) return;
    const d = drillSession.list[drillSession.index];
    const userRaw = collectUserDrillAnswerText();
    const normUser = normalizeForMatch(userRaw);

    if (!directReveal && !normUser) {
      showToast('先寫幾個 Point 名或史例，或按「直接展開參考」');
      return;
    }

    const banner = document.getElementById('drillScoreBanner');
    const rubricEl = document.getElementById('drillRubricReport');
    banner.className = 'drill-score-banner';

    let res = null;
    if (directReveal || !normUser) {
      res = window.HkeaaAiEngine.gradeLocalHkeaa(d, '', d.marks);
      banner.classList.add('info');
      banner.innerHTML = `
        <div class="drill-score-title">📖 參考評分框架（共 ${(d.modelPoints || []).length} 個核心 Point · ${d.marks} 分）</div>
        <div class="drill-score-sub">建議先用上方欄位默寫 Point 與史例，再按「AI 考評局自動批改」獲取分數與評語。</div>
      `;
      rubricEl.classList.add('hidden');
    } else {
      const hasKey = Boolean(window.HkeaaAiEngine.getApiKey());
      const btnCheck = document.getElementById('btnCheckDrill');
      if (hasKey && btnCheck) {
        btnCheck.disabled = true;
        btnCheck.textContent = '🤖 Gemini AI 正在按考評局準則批改...';
      }
      try {
        res = hasKey
          ? await window.HkeaaAiEngine.gradeWithGemini(d, userRaw, d.marks)
          : window.HkeaaAiEngine.gradeLocalHkeaa(d, userRaw, d.marks);
      } finally {
        if (btnCheck) {
          btnCheck.disabled = false;
          btnCheck.textContent = '🤖 AI 考評局自動批改（給分＋評語）';
        }
      }
      banner.classList.add(res.pct >= 66 ? 'good' : 'mid');
      banner.innerHTML = `
        <div class="drill-score-title">🤖 考評局自動批改完成：${res.score} / ${res.maxMarks} 分（${res.level.band} · 預測 ${res.level.grade}）</div>
        <div class="drill-score-sub">命中 <strong>${res.hitPoints.length} / ${(d.modelPoints || []).length}</strong> 個核心 Point · 詳見下方四維評分及失分分析</div>
      `;
      rubricEl.innerHTML = renderRubricReportHtml(res, true);
      rubricEl.classList.remove('hidden');
      rubricEl.querySelector('.btn-open-key-inline')?.addEventListener('click', openAiKeyModal);
    }

    const listEl = document.getElementById('drillModelList');
    listEl.innerHTML = (res.evaluatedPoints || []).map(({ mp, kwStatus, hitThisPoint }, idx) => {
      const cardCls = directReveal ? '' : (hitThisPoint ? 'hit' : 'miss');
      const badgeHtml = directReveal
        ? ''
        : (hitThisPoint
            ? '<span class="drill-hit-badge yes">✓ 已寫中方向</span>'
            : '<span class="drill-hit-badge no">! 待補充</span>');
      const exListHtml = (mp.examples || [])
        .map((ex) => `<li>${escapeHtml(ex)}</li>`)
        .join('');
      const kwHtml = kwStatus
        .map((k) => `<span class="drill-kw ${k.matched ? 'matched' : ''}">${k.matched ? '✓ ' : ''}${escapeHtml(k.kw)}</span>`)
        .join('');
      return `
        <div class="drill-model-card ${cardCls}">
          <div class="drill-model-head">
            <div class="drill-model-point">Point ${idx + 1}：${escapeHtml(mp.point)}</div>
            ${badgeHtml}
          </div>
          <ul class="drill-example-list">${exListHtml}</ul>
          <div class="drill-kw-row">${kwHtml}</div>
        </div>
      `;
    }).join('');

    const tipsBox = document.getElementById('drillTipsBox');
    if (d.tips) {
      tipsBox.innerHTML = `<strong>💡 5** 奪星思路／防伏提示：</strong>${escapeHtml(d.tips)}`;
      tipsBox.classList.remove('hidden');
    } else {
      tipsBox.classList.add('hidden');
    }

    const fb = document.getElementById('drillFeedbackArea');
    fb.classList.remove('hidden');
    setTimeout(() => {
      fb.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  }

  // ---------- NEW v10: 90-Mark Full Paper 1 Mock Exam ----------
  function renderMockHistoryCard() {
    const card = document.getElementById('mockHistoryCard');
    const listEl = document.getElementById('mockHistoryList');
    if (!card || !listEl || !window.HkeaaAiEngine) return;
    const hist = window.HkeaaAiEngine.loadMockHistory();
    if (hist.length === 0) {
      card.classList.add('hidden');
      return;
    }
    card.classList.remove('hidden');
    document.getElementById('mockHistoryCount').textContent = `${hist.length} 份`;
    listEl.innerHTML = hist.slice(0, 3).map((h) => `
      <div class="mock-hist-row">
        <div>
          <strong>${escapeHtml(h.paperCode)}</strong>
          <div class="muted-text" style="font-size:11.5px;">${escapeHtml(h.date)} · 用時 ${escapeHtml(h.timeUsed)}</div>
        </div>
        <div style="text-align:right;">
          <strong style="color:var(--red-dark);">${h.totalScore} / 90 分（${h.pct}%）</strong>
          <div style="font-size:11.5px;font-weight:700;color:#065F46;">預測 ${escapeHtml(h.grade)}</div>
        </div>
      </div>
    `).join('');
  }

  function formatTimerSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  }

  function startMockTimer() {
    clearInterval(mockTimerInterval);
    mockTimerInterval = setInterval(() => {
      if (mockTimerPaused || !mockPaper) return;
      if (mockRemainingSec > 0) mockRemainingSec--;
      const el = document.getElementById('mockTimerDisplay');
      if (el) el.textContent = formatTimerSec(mockRemainingSec);
    }, 1000);
  }

  function openFullMockExam(forceNew = false) {
    if (!window.HkeaaAiEngine || examDrills.length < 8) {
      showToast('題庫載入中，請稍候再試');
      return;
    }
    if (!mockPaper || forceNew) {
      mockPaper = window.HkeaaAiEngine.generateFullMockPaper(examDrills);
      mockStep = 0;
      mockRemainingSec = 135 * 60;
      mockTimerPaused = false;
    }
    document.getElementById('mockOverlay').classList.remove('hidden');
    document.getElementById('mockExamView').classList.remove('hidden');
    document.getElementById('mockExamFooter').classList.remove('hidden');
    document.getElementById('mockReportView').classList.add('hidden');
    document.getElementById('mockTimerDisplay').textContent = formatTimerSec(mockRemainingSec);
    document.getElementById('btnToggleMockTimer').textContent = mockTimerPaused ? '繼續' : '暫停';
    renderMockStep();
    startMockTimer();
  }

  function closeFullMockExam() {
    saveMockCurrentAnswer();
    clearInterval(mockTimerInterval);
    document.getElementById('mockOverlay').classList.add('hidden');
    renderMockHistoryCard();
  }

  function getMockStepKey(stepIdx) {
    return ['part1A', 'part1B', 'part2A', 'part2B'][stepIdx] || 'part1A';
  }

  function getActiveMockQuestion(stepIdx) {
    if (!mockPaper) return null;
    if (stepIdx === 0) return mockPaper.part1A;
    if (stepIdx === 1) return mockPaper.part1B;
    if (stepIdx === 2) return mockPaper.part2AOptions[mockPaper.selected2AIdx];
    return mockPaper.part2BOptions[mockPaper.selected2BIdx];
  }

  function saveMockCurrentAnswer() {
    if (!mockPaper) return;
    const ta = document.getElementById('mockAnswerTextarea');
    if (ta) {
      mockPaper.answers[getMockStepKey(mockStep)] = ta.value;
    }
  }

  function renderMockStep() {
    if (!mockPaper) return;
    document.getElementById('mockPaperCodeLabel').textContent = `2027 預測卷編號：${mockPaper.paperCode}`;

    // Update stepper states
    document.querySelectorAll('#mockStepper .mock-step').forEach((btn, idx) => {
      const hasAns = Boolean((mockPaper.answers[getMockStepKey(idx)] || '').trim());
      btn.classList.toggle('active', idx === mockStep);
      btn.classList.toggle('answered', hasAns);
    });

    // 3-choose-1 selector for steps 2 & 3
    const chooseWrap = document.getElementById('mockChooseWrap');
    const chooseList = document.getElementById('mockChooseList');
    if (mockStep === 2 || mockStep === 3) {
      const isA = mockStep === 2;
      const opts = isA ? mockPaper.part2AOptions : mockPaper.part2BOptions;
      const selIdx = isA ? mockPaper.selected2AIdx : mockPaper.selected2BIdx;
      document.getElementById('mockChooseTitle').textContent = isA
        ? '第二部分・甲部（上古至十九世紀中葉）：以下三題選答一題（25 分）'
        : '第二部分・乙部（十九世紀中葉至二十世紀末）：以下三題選答一題（25 分）';
      chooseList.innerHTML = '';
      opts.forEach((opt, i) => {
        const b = document.createElement('button');
        b.className = `mock-choice-btn ${i === selIdx ? 'selected' : ''}`;
        b.innerHTML = `<strong>第 ${opt.qNum} 題（${escapeHtml(opt.era)}）</strong>：${escapeHtml(opt.topic)}`;
        b.addEventListener('click', () => {
          saveMockCurrentAnswer();
          if (isA) mockPaper.selected2AIdx = i;
          else mockPaper.selected2BIdx = i;
          renderMockStep();
        });
        chooseList.appendChild(b);
      });
      chooseWrap.classList.remove('hidden');
    } else {
      chooseWrap.classList.add('hidden');
    }

    const q = getActiveMockQuestion(mockStep);
    if (!q) return;

    document.getElementById('mockActiveTags').innerHTML = `
      <span class="tag ${mockStep < 2 ? 'tag-part1' : 'tag-part2'}">${escapeHtml(q.mockLabel)}</span>
      ${priorityBadgeHtml(q.priority || 1)}
      <span class="tag tag-era">${escapeHtml(q.era)}</span>
    `;
    const srcEl = document.getElementById('mockActiveSource');
    if (q.sourceMaterial) {
      srcEl.innerHTML = `<strong>📜 試卷資料：</strong>${escapeHtml(q.sourceMaterial)}`;
      srcEl.classList.remove('hidden');
    } else {
      srcEl.classList.add('hidden');
    }
    document.getElementById('mockActivePrompt').textContent = q.prompt.replace(/（\d+分）\s*$/, `（${q.mockMarks}分）`);

    const ta = document.getElementById('mockAnswerTextarea');
    ta.value = mockPaper.answers[getMockStepKey(mockStep)] || '';
    document.getElementById('mockCharCount').textContent = `${ta.value.trim().length} 字`;

    document.getElementById('btnMockPrev').disabled = mockStep === 0;
    document.getElementById('btnMockNext').classList.toggle('hidden', mockStep === 3);
    document.getElementById('btnMockSubmit').classList.toggle('hidden', mockStep !== 3);
    document.getElementById('mockExamView').scrollTop = 0;
  }

  async function submitFullMockPaper() {
    saveMockCurrentAnswer();
    if (!mockPaper) return;
    const parts = [
      { key: 'part1A', q: mockPaper.part1A, ans: mockPaper.answers.part1A || '' },
      { key: 'part1B', q: mockPaper.part1B, ans: mockPaper.answers.part1B || '' },
      { key: 'part2A', q: mockPaper.part2AOptions[mockPaper.selected2AIdx], ans: mockPaper.answers.part2A || '' },
      { key: 'part2B', q: mockPaper.part2BOptions[mockPaper.selected2BIdx], ans: mockPaper.answers.part2B || '' }
    ];

    const anyAnswered = parts.some((p) => p.ans.trim().length > 0);
    if (!anyAnswered) {
      showToast('請最少作答其中一部分再交卷！');
      return;
    }

    const btnSub = document.getElementById('btnMockSubmit');
    const hasKey = Boolean(window.HkeaaAiEngine.getApiKey());
    if (btnSub) {
      btnSub.disabled = true;
      btnSub.textContent = hasKey ? '🤖 Gemini AI 正在逐題批改全卷...' : '🤖 正在按考評局評分準則批改全卷...';
    }

    const results = [];
    try {
      for (const p of parts) {
        const r = hasKey && p.ans.trim()
          ? await window.HkeaaAiEngine.gradeWithGemini(p.q, p.ans, p.q.mockMarks)
          : window.HkeaaAiEngine.gradeLocalHkeaa(p.q, p.ans, p.q.mockMarks);
        results.push({ ...p, res: r });
      }
    } finally {
      if (btnSub) {
        btnSub.disabled = false;
        btnSub.textContent = '🤖 交卷・AI 批改全卷 (90分)';
      }
    }

    mockTimerPaused = true;
    const totalScore = results.reduce((sum, x) => sum + x.res.score, 0);
    const pct = Math.round((totalScore / 90) * 100);
    const level = window.HkeaaAiEngine.getHkeaaLevel(pct);
    const usedSec = Math.max(0, 135 * 60 - mockRemainingSec);
    const timeUsed = `${Math.floor(usedSec / 60)} 分 ${usedSec % 60} 秒`;

    window.HkeaaAiEngine.saveMockHistory({
      paperCode: mockPaper.paperCode,
      date: todayStr(),
      totalScore,
      pct,
      grade: level.grade,
      timeUsed
    });
    renderMockHistoryCard();

    document.getElementById('mockReportHero').innerHTML = `
      <div style="font-size:12.5px;opacity:0.9;">📋 考評局試卷一（歷代發展）全卷評分報告 · ${escapeHtml(mockPaper.paperCode)}</div>
      <div class="mock-report-score">${totalScore} <span style="font-size:18px;font-weight:700;">/ 90 分（${pct}%）</span></div>
      <div style="font-size:15px;font-weight:800;color:#FDE68A;">預測試卷一等級：${escapeHtml(level.grade)}（${escapeHtml(level.band)}）</div>
      <div style="font-size:12px;opacity:0.88;margin-top:6px;">
        必答甲 ${results[0].res.score}/20 · 必答乙 ${results[1].res.score}/20 · 選答甲 ${results[2].res.score}/25 · 選答乙 ${results[3].res.score}/25 · 用時 ${escapeHtml(timeUsed)}
      </div>
    `;

    document.getElementById('mockReportParts').innerHTML = results.map(({ q, res }) => {
      const modelHtml = (q.modelPoints || []).map((mp, idx) => `
        <div class="drill-model-card" style="margin-top:8px;">
          <div class="drill-model-point">Point ${idx + 1}：${escapeHtml(mp.point)}</div>
          <ul class="drill-example-list">${(mp.examples || []).map((e) => `<li>${escapeHtml(e)}</li>`).join('')}</ul>
        </div>
      `).join('');
      return `
        <div class="mock-part-report-card">
          <div class="q-tags" style="margin-bottom:6px;">
            <span class="tag ${q.mockMarks === 20 ? 'tag-part1' : 'tag-part2'}">${escapeHtml(q.mockLabel)}</span>
            <span class="tag tag-era">${escapeHtml(q.era)}</span>
          </div>
          <h4 style="margin:0 0 8px;font-size:14.5px;">${escapeHtml(q.topic)}</h4>
          <div class="ai-rubric-report" style="margin-bottom:8px;">${renderRubricReportHtml(res, false)}</div>
          <details>
            <summary style="cursor:pointer;font-size:13px;font-weight:800;color:var(--red-dark);">👁️ 展開本題 5** 參考 Point 與史例</summary>
            ${modelHtml}
          </details>
        </div>
      `;
    }).join('');

    document.getElementById('mockExamView').classList.add('hidden');
    document.getElementById('mockExamFooter').classList.add('hidden');
    document.getElementById('mockReportView').classList.remove('hidden');
    document.getElementById('mockReportView').scrollTop = 0;
  }

  function openAiKeyModal() {
    const key = window.HkeaaAiEngine?.getApiKey() || '';
    document.getElementById('aiKeyInput').value = key;
    document.getElementById('aiKeyStatus').textContent = key
      ? '目前模式：✨ Gemini 2.5 Flash 實時深度評改（已連接 API Key）'
      : '目前模式：🤖 內建考評局評分引擎（免費離線）';
    document.getElementById('aiKeyOverlay').classList.remove('hidden');
  }

  // ---------- Existing Flashcards / Topics / Mistakes / Manage ----------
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

  // ---------- NEW v8/v10: Pure Historical Examples Vault ----------
  const TAB_LABELS = {
    home: '主頁',
    drill: '操卷',
    flashcards: '閃卡',
    topics: '課題',
    mistakes: '錯題',
    manage: '題庫'
  };

  function switchToTab(target) {
    lastActiveTab = target;
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.target === target));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.tab === target));
    document.getElementById('btnHeaderExamples')?.classList.remove('active');
    document.getElementById('btnHeaderNotes')?.classList.remove('active');
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function openExamplesTab() {
    const exPanel = document.getElementById('tab-examples');
    if (exPanel && exPanel.classList.contains('active')) {
      switchToTab(lastActiveTab || 'home');
      return;
    }
    const activeNav = document.querySelector('.nav-item.active');
    if (activeNav?.dataset?.target) {
      lastActiveTab = activeNav.dataset.target;
    }
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.tab === 'examples'));
    document.getElementById('btnHeaderExamples')?.classList.add('active');
    document.getElementById('btnHeaderNotes')?.classList.remove('active');
    const backBtn = document.getElementById('btnExBackHome');
    if (backBtn) {
      backBtn.textContent = `← 返回${TAB_LABELS[lastActiveTab] || '上一頁'}`;
    }
    renderExamplesTab();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function exampleTagIcon(tag) {
    const map = { '數據': '📊', '條約': '📜', '人物': '👤', '制度': '🏛️', '事件': '⚔️' };
    return `${map[tag] || '📌'} ${tag}`;
  }

  function renderExamplesTab() {
    const listEl = document.getElementById('exList');
    if (!listEl) return;

    const eraSelect = document.getElementById('exEraFilter');
    if (eraSelect) {
      const eras = Array.from(new Set(examples.map((e) => e.era)));
      const prev = eraSelect.value;
      eraSelect.innerHTML = '<option value="all">全部時期</option>' +
        eras.map((e) => `<option value="${escapeHtml(e)}">${escapeHtml(e)}</option>`).join('');
      if (eras.includes(prev)) eraSelect.value = prev;
    }

    const savedSet = new Set(savedExampleIds);
    const savedValid = examples.filter((e) => savedSet.has(e.id)).length;
    document.getElementById('exHeroStat').textContent = `已收藏 ${savedValid} / ${examples.length} 條`;

    const query = (document.getElementById('exSearch')?.value || '').trim().toLowerCase();
    const filtered = examples.filter((e) => {
      if (exEraFilter !== 'all' && e.era !== exEraFilter) return false;
      if (exFilter === 'p1' && (e.priority || 3) !== 1) return false;
      if (exFilter === 'hotTopic' && !e.isHotTopic) return false;
      if (exFilter === 'saved' && !savedSet.has(e.id)) return false;
      if (['數據', '條約', '人物', '制度', '事件'].includes(exFilter) && e.tag !== exFilter) return false;
      if (query) {
        const hay = `${e.era} ${e.topic} ${e.title} ${(e.facts || []).join(' ')} ${(e.dseYears || []).join(' ')}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    document.getElementById('exCountInfo').textContent = `顯示 ${filtered.length} / ${examples.length} 條史實例子`;

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="empty-state"><div class="empty-emoji">📚</div><p>找不到符合條件的史實例子，試試切換篩選或清空搜尋。</p></div>`;
      return;
    }

    listEl.innerHTML = '';
    filtered.forEach((ex) => {
      const isSaved = savedSet.has(ex.id);
      const yearsHtml = Array.isArray(ex.dseYears) && ex.dseYears.length > 0
        ? `<div class="topic-years" style="margin-bottom:8px;">📅 DSE：${ex.dseYears.slice(0, 5).map(escapeHtml).join(' · ')}</div>`
        : '';
      const card = document.createElement('div');
      card.className = 'ex-card';
      card.innerHTML = `
        <div class="ex-card-top">
          <div class="ex-card-tags">
            ${priorityBadgeHtml(ex.priority || 3)}
            ${ex.isHotTopic ? '<span class="tag tag-hot">🔥 大熱課題</span>' : ''}
            <span class="tag tag-ex-kind">${escapeHtml(exampleTagIcon(ex.tag))}</span>
          </div>
          <button class="ex-bookmark-btn ${isSaved ? 'saved' : ''}">${isSaved ? '★ 已收藏' : '☆ 收藏'}</button>
        </div>
        <h3 class="ex-card-title">${escapeHtml(ex.title)}</h3>
        <div class="ex-card-sub">${escapeHtml(ex.era)} · ${escapeHtml(ex.topic)}</div>
        ${yearsHtml}
        <div class="ex-facts-wrap ${exMaskMode ? 'masked' : ''}">
          <div class="ex-mask-cover">👆 點擊顯示具體史實與數據</div>
          <ul class="ex-facts-list">
            ${(ex.facts || []).map((f) => `<li>${escapeHtml(f)}</li>`).join('')}
          </ul>
        </div>
      `;
      card.querySelector('.ex-bookmark-btn').addEventListener('click', () => {
        if (savedExampleIds.includes(ex.id)) {
          savedExampleIds = savedExampleIds.filter((id) => id !== ex.id);
          showToast('已取消收藏');
        } else {
          savedExampleIds.push(ex.id);
          showToast('⭐ 已收藏史實例子');
        }
        saveSavedExamples();
        renderHome();
        renderExamplesTab();
      });
      const wrap = card.querySelector('.ex-facts-wrap');
      card.querySelector('.ex-mask-cover').addEventListener('click', () => {
        wrap.classList.remove('masked');
      });
      listEl.appendChild(card);
    });
  }

  // ---------- NEW v11/v13: Notes Reading Room ----------
  function openNotesTab() {
    const notesPanel = document.getElementById('tab-notes');
    if (notesPanel && notesPanel.classList.contains('active')) {
      switchToTab(lastActiveTab || 'home');
      return;
    }
    const activeNav = document.querySelector('.nav-item.active');
    if (activeNav?.dataset?.target) {
      lastActiveTab = activeNav.dataset.target;
    }
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.dataset.tab === 'notes'));
    document.getElementById('btnHeaderExamples')?.classList.remove('active');
    document.getElementById('btnHeaderNotes')?.classList.add('active');
    const backBtn = document.getElementById('btnNotesBack');
    if (backBtn) {
      backBtn.textContent = `← 返回${TAB_LABELS[lastActiveTab] || '主頁'}`;
    }
    renderNotesShelf();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderNotesShelf() {
    const shelf = document.getElementById('notesShelf');
    if (!shelf) return;
    document.getElementById('notesHeroStat').textContent = `已收錄 ${notesBooks.length} 冊`;
    document.getElementById('notesCountInfo').textContent = `共 ${notesBooks.length} 冊`;

    if (notesBooks.length === 0) {
      shelf.innerHTML = `<div class="empty-state"><div class="empty-emoji">📖</div><p>暫未收錄離線精讀冊數。</p></div>`;
      return;
    }

    shelf.innerHTML = '';
    notesBooks.forEach((book) => {
      const total = (book.pages || []).length;
      const lastPage = (notesState.lastPages?.[book.id] || 0) + 1;
      const bmCount = (notesState.bookmarks?.[book.id] || []).length;
      const card = document.createElement('div');
      card.className = 'note-book-card';
      card.innerHTML = `
        <img class="note-book-cover" src="${escapeHtml(book.cover)}" alt="${escapeHtml(book.title)}" loading="lazy" />
        <div class="note-book-info">
          <div class="ex-card-tags">
            ${priorityBadgeHtml(book.priority || 2)}
            <span class="tag tag-era">${escapeHtml(book.section)}</span>
          </div>
          <h3 class="note-book-title">${escapeHtml(book.title)}</h3>
          <p class="note-book-sub">${escapeHtml(book.subtitle)}</p>
          <div class="muted-text" style="font-size:11.5px;margin-bottom:8px;">共 ${total} 頁 · 上次讀至第 ${Math.min(lastPage, total)} 頁${bmCount > 0 ? ` · ⭐ ${bmCount} 書籤` : ''}</div>
          <button class="btn btn-primary btn-sm btn-open-note-book">📖 離線打開閱讀</button>
        </div>
      `;
      card.querySelector('.btn-open-note-book').addEventListener('click', () => openNoteReader(book.id));
      shelf.appendChild(card);
    });
  }

  function openNoteReader(bookId) {
    const book = notesBooks.find((b) => b.id === bookId);
    if (!book || !Array.isArray(book.pages) || book.pages.length === 0) return;
    activeNoteBook = book;
    activeNotePageIdx = Math.max(0, Math.min(notesState.lastPages?.[book.id] || 0, book.pages.length - 1));
    noteZoomPct = 100;
    noteScrollMode = false;

    document.getElementById('noteReaderTitle').textContent = book.title;
    const toc = document.getElementById('noteTocSelect');
    toc.innerHTML = book.pages.map((p, idx) =>
      `<option value="${idx}">P${p.page} · ${escapeHtml(p.title)}</option>`
    ).join('');

    // Warm offline cache for all pages in background if Cache API available
    if ('caches' in window) {
      caches.open('dse-chist-daily10-v13').then((cache) => {
        book.pages.forEach((p) => {
          cache.match(p.img).then((hit) => { if (!hit) cache.add(p.img).catch(() => {}); });
        });
      }).catch(() => {});
    }

    document.getElementById('noteReaderOverlay').classList.remove('hidden');
    renderNoteReaderView();
  }

  function renderNoteReaderView() {
    if (!activeNoteBook) return;
    const pages = activeNoteBook.pages;
    const cur = pages[activeNotePageIdx];
    const total = pages.length;

    notesState.lastPages = notesState.lastPages || {};
    notesState.lastPages[activeNoteBook.id] = activeNotePageIdx;
    saveNotesState();

    document.getElementById('noteReaderPageNum').textContent = `${activeNotePageIdx + 1} / ${total}`;
    document.getElementById('noteTocSelect').value = String(activeNotePageIdx);
    document.getElementById('noteZoomVal').textContent = `${noteZoomPct}%`;
    document.getElementById('btnNoteModeToggle').textContent = noteScrollMode ? '單頁翻閱' : '連續捲動';

    const bms = notesState.bookmarks?.[activeNoteBook.id] || [];
    const isBm = bms.includes(activeNotePageIdx);
    const bmBtn = document.getElementById('btnNoteBookmark');
    bmBtn.textContent = isBm ? '★' : '☆';
    bmBtn.classList.toggle('saved', isBm);

    const singleStage = document.getElementById('noteSingleStage');
    const scrollStage = document.getElementById('noteScrollStage');
    const footer = document.getElementById('noteReaderFooter');

    if (noteScrollMode) {
      singleStage.classList.add('hidden');
      scrollStage.classList.remove('hidden');
      footer.classList.add('hidden');
      if (scrollStage.dataset.bookId !== activeNoteBook.id) {
        scrollStage.dataset.bookId = activeNoteBook.id;
        scrollStage.innerHTML = pages.map((p, idx) => `
          <div class="note-scroll-item" id="note-scroll-p-${idx}">
            <div class="note-scroll-cap">第 ${p.page} / ${total} 頁 · ${escapeHtml(p.title)}</div>
            <img class="note-page-img" src="${escapeHtml(p.img)}" alt="${escapeHtml(p.title)}" loading="lazy" style="width:${noteZoomPct}%" />
          </div>
        `).join('');
      } else {
        scrollStage.querySelectorAll('.note-page-img').forEach((img) => {
          img.style.width = `${noteZoomPct}%`;
        });
      }
      document.getElementById(`note-scroll-p-${activeNotePageIdx}`)?.scrollIntoView({ behavior: 'instant', block: 'start' });
    } else {
      singleStage.classList.remove('hidden');
      scrollStage.classList.add('hidden');
      footer.classList.remove('hidden');
      const img = document.getElementById('noteSingleImg');
      img.src = cur.img;
      img.alt = cur.title;
      img.style.width = `${noteZoomPct}%`;
      document.getElementById('btnNotePrev').disabled = activeNotePageIdx === 0;
      document.getElementById('btnNoteNext').disabled = activeNotePageIdx === total - 1;
      document.getElementById('noteReaderViewport').scrollTop = 0;
    }
  }

  // ---------- Events ----------
  function bindEvents() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        switchToTab(btn.dataset.target);
      });
    });

    document.getElementById('btnToggleLayout')?.addEventListener('click', () => {
      layoutMode = layoutMode === 'wide' ? 'mobile' : 'wide';
      try {
        localStorage.setItem(STORAGE_KEYS.LAYOUT_MODE, layoutMode);
      } catch {}
      applyLayoutMode();
      showToast(layoutMode === 'wide' ? '💻 已切換為電腦／iPad 寬屏介面' : '📱 已切換為手機版介面');
    });

    document.getElementById('btnHeaderNotes')?.addEventListener('click', openNotesTab);
    document.getElementById('btnHeaderExamples')?.addEventListener('click', openExamplesTab);
    document.getElementById('btnGoExamples')?.addEventListener('click', openExamplesTab);
    document.getElementById('btnGoNotes')?.addEventListener('click', openNotesTab);
    document.getElementById('btnNotesBack')?.addEventListener('click', () => {
      switchToTab(lastActiveTab || 'home');
    });
    document.getElementById('btnCloseNoteReader')?.addEventListener('click', () => {
      document.getElementById('noteReaderOverlay').classList.add('hidden');
      renderNotesShelf();
    });
    document.getElementById('noteTocSelect')?.addEventListener('change', (e) => {
      activeNotePageIdx = Number(e.target.value || 0);
      renderNoteReaderView();
    });
    document.getElementById('btnNotePrev')?.addEventListener('click', () => {
      if (activeNoteBook && activeNotePageIdx > 0) {
        activeNotePageIdx--;
        renderNoteReaderView();
      }
    });
    document.getElementById('btnNoteNext')?.addEventListener('click', () => {
      if (activeNoteBook && activeNotePageIdx < activeNoteBook.pages.length - 1) {
        activeNotePageIdx++;
        renderNoteReaderView();
      }
    });
    document.getElementById('btnNoteZoomIn')?.addEventListener('click', () => {
      noteZoomPct = Math.min(350, noteZoomPct + 25);
      renderNoteReaderView();
    });
    document.getElementById('btnNoteZoomOut')?.addEventListener('click', () => {
      noteZoomPct = Math.max(75, noteZoomPct - 25);
      renderNoteReaderView();
    });

    // NEW v13: 2-Finger Pinch-to-Zoom + Double-Tap Zoom in Notes Reader
    const noteViewport = document.getElementById('noteReaderViewport');
    if (noteViewport) {
      let pinchStartDist = 0;
      let pinchStartZoom = 100;
      let lastTapTime = 0;

      function touchDist(t1, t2) {
        const dx = t1.clientX - t2.clientX;
        const dy = t1.clientY - t2.clientY;
        return Math.hypot(dx, dy);
      }

      function applyLiveNoteZoom(pct) {
        noteZoomPct = Math.max(75, Math.min(350, Math.round(pct)));
        const zEl = document.getElementById('noteZoomVal');
        if (zEl) zEl.textContent = `${noteZoomPct}%`;
        if (noteScrollMode) {
          document.querySelectorAll('#noteScrollStage .note-page-img').forEach((img) => {
            img.style.width = `${noteZoomPct}%`;
            img.style.maxWidth = noteZoomPct > 100 ? 'none' : '';
          });
        } else {
          const img = document.getElementById('noteSingleImg');
          if (img) {
            img.style.width = `${noteZoomPct}%`;
            img.style.maxWidth = noteZoomPct > 100 ? 'none' : '';
          }
        }
      }

      noteViewport.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
          pinchStartDist = touchDist(e.touches[0], e.touches[1]);
          pinchStartZoom = noteZoomPct;
        } else if (e.touches.length === 1) {
          const now = Date.now();
          if (now - lastTapTime < 280) {
            e.preventDefault();
            applyLiveNoteZoom(noteZoomPct > 120 ? 100 : 185);
            lastTapTime = 0;
          } else {
            lastTapTime = now;
          }
        }
      }, { passive: false });

      noteViewport.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2 && pinchStartDist > 10) {
          e.preventDefault();
          const curDist = touchDist(e.touches[0], e.touches[1]);
          const scale = curDist / pinchStartDist;
          applyLiveNoteZoom(pinchStartZoom * scale);
        }
      }, { passive: false });

      noteViewport.addEventListener('touchend', (e) => {
        if (e.touches.length < 2) {
          pinchStartDist = 0;
        }
      });
    }
    document.getElementById('btnNoteModeToggle')?.addEventListener('click', () => {
      noteScrollMode = !noteScrollMode;
      renderNoteReaderView();
    });
    document.getElementById('btnNoteBookmark')?.addEventListener('click', () => {
      if (!activeNoteBook) return;
      notesState.bookmarks = notesState.bookmarks || {};
      const list = notesState.bookmarks[activeNoteBook.id] || [];
      if (list.includes(activeNotePageIdx)) {
        notesState.bookmarks[activeNoteBook.id] = list.filter((x) => x !== activeNotePageIdx);
        showToast('已移除本頁書籤');
      } else {
        list.push(activeNotePageIdx);
        notesState.bookmarks[activeNoteBook.id] = list;
        showToast(`★ 已收藏第 ${activeNotePageIdx + 1} 頁`);
      }
      saveNotesState();
      renderNoteReaderView();
    });
    document.getElementById('btnExBackHome')?.addEventListener('click', () => {
      switchToTab(lastActiveTab || 'home');
    });

    // NEW v10: Full Paper Mock Exam & AI Key Settings events
    document.getElementById('btnStartFullMock')?.addEventListener('click', () => openFullMockExam(false));
    document.getElementById('btnCloseMock')?.addEventListener('click', closeFullMockExam);
    document.getElementById('btnMockFinishClose')?.addEventListener('click', closeFullMockExam);
    document.getElementById('btnRegenMockPaper')?.addEventListener('click', () => {
      if (confirm('重新生成一套全新的 2027 試卷一（90分）預測模擬試卷？現有草稿會重設。')) {
        openFullMockExam(true);
        showToast('已生成全新 90 分預測卷！');
      }
    });
    document.getElementById('btnMockNewAfterReport')?.addEventListener('click', () => {
      openFullMockExam(true);
      showToast('已生成全新 90 分預測卷！');
    });
    document.getElementById('btnMockBackToEdit')?.addEventListener('click', () => {
      document.getElementById('mockReportView').classList.add('hidden');
      document.getElementById('mockExamView').classList.remove('hidden');
      document.getElementById('mockExamFooter').classList.remove('hidden');
    });
    document.getElementById('btnToggleMockTimer')?.addEventListener('click', () => {
      mockTimerPaused = !mockTimerPaused;
      document.getElementById('btnToggleMockTimer').textContent = mockTimerPaused ? '繼續' : '暫停';
    });
    document.querySelectorAll('#mockStepper .mock-step').forEach((btn) => {
      btn.addEventListener('click', () => {
        saveMockCurrentAnswer();
        mockStep = Number(btn.dataset.mstep || 0);
        renderMockStep();
      });
    });
    document.getElementById('mockAnswerTextarea')?.addEventListener('input', (e) => {
      saveMockCurrentAnswer();
      document.getElementById('mockCharCount').textContent = `${e.target.value.trim().length} 字`;
    });
    document.getElementById('btnMockPrev')?.addEventListener('click', () => {
      saveMockCurrentAnswer();
      if (mockStep > 0) {
        mockStep--;
        renderMockStep();
      }
    });
    document.getElementById('btnMockNext')?.addEventListener('click', () => {
      saveMockCurrentAnswer();
      if (mockStep < 3) {
        mockStep++;
        renderMockStep();
      }
    });
    document.getElementById('btnMockSubmit')?.addEventListener('click', submitFullMockPaper);

    document.getElementById('btnOpenAiKeyModal')?.addEventListener('click', openAiKeyModal);
    document.getElementById('btnCloseAiKey')?.addEventListener('click', () => {
      document.getElementById('aiKeyOverlay').classList.add('hidden');
    });
    document.getElementById('btnSaveAiKey')?.addEventListener('click', () => {
      const val = document.getElementById('aiKeyInput').value.trim();
      window.HkeaaAiEngine.setApiKey(val);
      document.getElementById('aiKeyOverlay').classList.add('hidden');
      showToast(val ? '✨ 已儲存 Gemini API Key，將啟用實時深度批改' : '🤖 已切換為免費離線考評局評分引擎');
    });
    document.getElementById('btnClearAiKey')?.addEventListener('click', () => {
      window.HkeaaAiEngine.setApiKey('');
      document.getElementById('aiKeyInput').value = '';
      document.getElementById('aiKeyStatus').textContent = '目前模式：🤖 內建考評局評分引擎（免費離線）';
      showToast('已清除 API Key');
    });
    document.getElementById('btnExToggleMask')?.addEventListener('click', () => {
      exMaskMode = !exMaskMode;
      const btn = document.getElementById('btnExToggleMask');
      btn.textContent = exMaskMode ? '👁️ 關閉背誦遮罩' : '🙈 開啟背誦遮罩';
      renderExamplesTab();
      showToast(exMaskMode ? '已開啟背誦遮罩，點擊卡片即可揭曉史例' : '已顯示全部史實例子');
    });
    document.getElementById('btnExStartQuiz')?.addEventListener('click', () => {
      const pool = questions.filter((q) => {
        if (exEraFilter !== 'all' && q.era !== exEraFilter) return false;
        return q.examType === '史實數據與條約' || q.category === '史實例子' || q.category === '關鍵數據';
      });
      const fallback = pool.length > 0 ? pool : questions.filter((q) => q.examType === '史實數據與條約');
      const label = exEraFilter === 'all' ? '📚 史實例子快測（全時期）' : `📚 史實例子快測 · ${exEraFilter}`;
      startQuiz(shuffle(fallback).slice(0, 10), label, false);
    });
    document.querySelectorAll('#exFilterBar .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        exFilter = chip.dataset.exfilter;
        document.querySelectorAll('#exFilterBar .chip').forEach((c) => c.classList.toggle('active', c === chip));
        renderExamplesTab();
      });
    });
    document.getElementById('exSearch')?.addEventListener('input', renderExamplesTab);
    document.getElementById('exEraFilter')?.addEventListener('change', (e) => {
      exEraFilter = e.target.value;
      renderExamplesTab();
    });

    document.getElementById('btnStartDaily').addEventListener('click', () => {
      startQuiz(getDailyQuestions(), '每日十題打卡', true);
    });
    document.getElementById('btnStartRandom').addEventListener('click', () => {
      startQuiz(shuffle(questions).slice(0, 10), '隨機十題挑戰', false);
    });
    document.getElementById('btnGoDrill').addEventListener('click', () => {
      document.querySelector('.nav-item[data-target="drill"]')?.click();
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

    // NEW v7: Exam Drill Tab Events
    document.querySelectorAll('#drillFilterBar .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        drillFilter = chip.dataset.dfilter;
        document.querySelectorAll('#drillFilterBar .chip').forEach((c) => c.classList.toggle('active', c === chip));
        renderDrillTab();
      });
    });
    document.getElementById('drillSearch').addEventListener('input', renderDrillTab);
    document.getElementById('drillEraFilter').addEventListener('change', (e) => {
      drillEraFilter = e.target.value;
      renderDrillTab();
    });
    document.getElementById('btnDrillPredict2027').addEventListener('click', () => {
      const list = examDrills
        .filter((d) => d.sourceType === 'predict2027')
        .sort((a, b) => (a.priority || 3) - (b.priority || 3));
      openDrillSession(list, 0, '🔮 2027 AI 預測卷連操');
    });
    document.getElementById('btnDrillRandom5').addEventListener('click', () => {
      const pool = getFilteredDrills();
      const source = pool.length > 0 ? pool : examDrills;
      openDrillSession(shuffle(source).slice(0, 5), 0, '🎲 隨機 5 題操卷');
    });
    document.getElementById('btnDrillReviewQueue').addEventListener('click', () => {
      const revSet = new Set(drillUserState.reviewIds);
      const list = examDrills.filter((d) => revSet.has(d.id));
      if (list.length === 0) {
        showToast('暫無待重操題目，可先挑選題目開始操練！');
      } else {
        openDrillSession(list, 0, '🔖 待重操清單');
      }
    });

    // NEW v7: Exam Drill Modal Events
    document.getElementById('btnCloseDrill').addEventListener('click', closeDrillSession);
    document.getElementById('btnToggleDrillInputMode').addEventListener('click', () => {
      if (!drillSession) return;
      saveCurrentDrillDraftFromDOM();
      drillSession.freeMode = !drillSession.freeMode;
      updateDrillInputModeUI();
    });
    document.getElementById('btnAddDrillPointRow').addEventListener('click', () => {
      if (!drillSession) return;
      saveCurrentDrillDraftFromDOM();
      const d = drillSession.list[drillSession.index];
      const draft = getDrillDraft(d);
      draft.rows.push({ pt: '', ex: '' });
      drillUserState.drafts[d.id] = { ...draft, updatedAt: new Date().toISOString() };
      saveDrillUserState();
      renderDrillPointRows(draft.rows);
    });
    document.getElementById('btnClearDrillDraft').addEventListener('click', () => {
      if (!drillSession) return;
      const d = drillSession.list[drillSession.index];
      delete drillUserState.drafts[d.id];
      saveDrillUserState();
      const fresh = getDrillDraft(d);
      renderDrillPointRows(fresh.rows);
      document.getElementById('drillFreeTextarea').value = '';
      document.getElementById('drillFeedbackArea').classList.add('hidden');
      showToast('已清空本題草稿');
    });
    document.getElementById('drillFreeTextarea').addEventListener('input', () => {
      saveCurrentDrillDraftFromDOM();
    });
    document.getElementById('btnCheckDrill').addEventListener('click', () => evaluateDrillAnswer(false));
    document.getElementById('btnRevealDrillDirect').addEventListener('click', () => evaluateDrillAnswer(true));
    document.getElementById('btnDrillPrev').addEventListener('click', () => {
      if (!drillSession) return;
      saveCurrentDrillDraftFromDOM();
      drillSession.index = (drillSession.index - 1 + drillSession.list.length) % drillSession.list.length;
      renderCurrentDrill();
    });
    document.getElementById('btnDrillNext').addEventListener('click', () => {
      if (!drillSession) return;
      saveCurrentDrillDraftFromDOM();
      drillSession.index = (drillSession.index + 1) % drillSession.list.length;
      renderCurrentDrill();
    });
    document.getElementById('btnDrillMarkReview').addEventListener('click', () => {
      if (!drillSession) return;
      saveCurrentDrillDraftFromDOM();
      const d = drillSession.list[drillSession.index];
      if (!drillUserState.reviewIds.includes(d.id)) drillUserState.reviewIds.push(d.id);
      drillUserState.masteredIds = drillUserState.masteredIds.filter((x) => x !== d.id);
      saveDrillUserState();
      renderHome();
      renderDrillTab();
      showToast('🔖 已加入待重操清單');
      if (drillSession.list.length > 1) {
        drillSession.index = (drillSession.index + 1) % drillSession.list.length;
        renderCurrentDrill();
      } else {
        renderCurrentDrill();
      }
    });
    document.getElementById('btnDrillMarkMaster').addEventListener('click', () => {
      if (!drillSession) return;
      saveCurrentDrillDraftFromDOM();
      const d = drillSession.list[drillSession.index];
      const already = drillUserState.masteredIds.includes(d.id);
      if (already) {
        drillUserState.masteredIds = drillUserState.masteredIds.filter((x) => x !== d.id);
        saveDrillUserState();
        renderHome();
        renderDrillTab();
        renderCurrentDrill();
        showToast('已取消掌握標記');
        return;
      }
      drillUserState.masteredIds.push(d.id);
      drillUserState.reviewIds = drillUserState.reviewIds.filter((x) => x !== d.id);
      saveDrillUserState();
      renderHome();
      renderDrillTab();
      showToast('✓ 已標記掌握！');
      if (drillSession.list.length > 1) {
        drillSession.index = (drillSession.index + 1) % drillSession.list.length;
        renderCurrentDrill();
      } else {
        renderCurrentDrill();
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
      const promptText = `請根據我提供的 HKDSE 中國歷史試卷一（歷代發展）課題內容，以繁體中文出 10 條練習題（包含 mc 選擇題、tf 是非題、match 配對題，重點考核史實例子、關鍵數據及人物制度），只輸出以下 JSON 陣列格式，題目與解析中切勿標明資料來源：\n[\n  {"era":"乙部：新中國","topic":"改革開放","type":"mc","category":"關鍵數據","isHot":true,"dseYears":["2025","2023"],"question":"...","options":["A","B","C","D"],"answer":0,"explanation":"...","keyPoint":"經濟特區"}\n]`;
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
          era: '甲部：隋唐',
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

    document.getElementById('btnExportDrills').addEventListener('click', () => {
      downloadFile(
        `dse-chist-drills-progress-${todayStr()}.json`,
        JSON.stringify(drillUserState, null, 2),
        'application/json;charset=utf-8'
      );
      showToast('已匯出操卷草稿與進度');
    });

    document.getElementById('btnResetBank').addEventListener('click', () => {
      if (confirm('確定要還原至預設題庫？（自訂匯入的題目會被清除，但打卡及操卷紀錄會保留）')) {
        localStorage.removeItem(STORAGE_KEYS.CUSTOM_BANK);
        localStorage.removeItem(STORAGE_KEYS.REMOVED_IDS);
        loadQuestions();
        renderAll();
        showToast('已還原預設題庫');
      }
    });
  }

  init();
})();
