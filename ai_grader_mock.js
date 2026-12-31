/* HKDSE 中國歷史 試卷一（歷代發展）— 考評局 AI 自動批改引擎 & 90 分全卷模擬組卷系統 (v10) */
(function () {
  'use strict';

  const GEMINI_KEY_STORAGE = 'dse_chist_gemini_api_key_v10';
  const MOCK_HISTORY_STORAGE = 'dse_chist_mock_history_v10';

  function getApiKey() {
    try {
      return (localStorage.getItem(GEMINI_KEY_STORAGE) || '').trim();
    } catch {
      return '';
    }
  }

  function setApiKey(key) {
    try {
      const clean = String(key || '').trim();
      if (clean) localStorage.setItem(GEMINI_KEY_STORAGE, clean);
      else localStorage.removeItem(GEMINI_KEY_STORAGE);
    } catch {}
  }

  function loadMockHistory() {
    try {
      const raw = localStorage.getItem(MOCK_HISTORY_STORAGE);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveMockHistory(entry) {
    try {
      const hist = loadMockHistory();
      hist.unshift(entry);
      localStorage.setItem(MOCK_HISTORY_STORAGE, JSON.stringify(hist.slice(0, 20)));
    } catch {}
  }

  function normalizeText(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/[\s，。、；：「」『』（）()【】\[\].,!?:;'"\-—–\/]/g, '');
  }

  function getHkeaaLevel(pct) {
    if (pct >= 85) return { grade: '5**', band: '上品（頂尖）', cls: 'lvl-top' };
    if (pct >= 76) return { grade: '5*', band: '上品', cls: 'lvl-top' };
    if (pct >= 66) return { grade: '5', band: '中上品', cls: 'lvl-high' };
    if (pct >= 54) return { grade: '4', band: '中品偏上', cls: 'lvl-mid' };
    if (pct >= 42) return { grade: '3', band: '中品', cls: 'lvl-mid' };
    if (pct >= 28) return { grade: '2', band: '中下品', cls: 'lvl-low' };
    return { grade: '1 / U', band: '下品', cls: 'lvl-low' };
  }

  // ---------- 1. Built-in HKEAA Paper 1 Rubric Grader (Instant, Offline-Ready) ----------
  function gradeLocalHkeaa(drill, rawAnswer, customMaxMarks) {
    const maxMarks = Number(customMaxMarks || drill.marks || 12);
    const raw = String(rawAnswer || '').trim();
    const norm = normalizeText(raw);
    const points = Array.isArray(drill.modelPoints) ? drill.modelPoints : [];

    if (!norm) {
      return {
        mode: 'local',
        score: 0,
        maxMarks,
        pct: 0,
        level: getHkeaaLevel(0),
        dimensions: [
          { name: '審題與論點覆蓋', score: 0, max: 40 },
          { name: '史實例證準確度', score: 0, max: 35 },
          { name: '論證深度與扣題', score: 0, max: 15 },
          { name: '組織條理與用語', score: 0, max: 10 }
        ],
        hitPoints: [],
        missedPoints: points.map((p) => p.point),
        evaluatedPoints: points.map((mp) => ({
          mp,
          hitThisPoint: false,
          kwStatus: (mp.keywords || []).map((kw) => ({ kw, matched: false }))
        })),
        strengths: [],
        weaknesses: ['未有作答內容，未能按考評局評分準則給分。'],
        upgradeAdvice: '建議先按題目要求列出 3 至 4 個清晰 Point 名，每個 Point 配上最少 1 至 2 項具體史實（人物、年份、條約或數據）。',
        overallComment: '本題尚未填寫作答內容。可先嘗試寫下核心 Point 與史例，再重新進行自動批改。'
      };
    }

    let hitPointCount = 0;
    let totalKw = 0;
    let matchedKw = 0;
    const hitPoints = [];
    const missedPoints = [];
    const matchedKeywordsAll = [];

    const evaluatedPoints = points.map((mp) => {
      const kws = Array.isArray(mp.keywords) ? mp.keywords : [];
      totalKw += kws.length;
      let pointKwHits = 0;
      const kwStatus = kws.map((kw) => {
        const nk = normalizeText(kw);
        const matched = Boolean(nk && norm.includes(nk));
        if (matched) {
          matchedKw++;
          pointKwHits++;
          matchedKeywordsAll.push(kw);
        }
        return { kw, matched };
      });
      // Also check core nouns from point title (2+ char chunks)
      const hitThisPoint = pointKwHits >= 1;
      if (hitThisPoint) {
        hitPointCount++;
        hitPoints.push(mp.point);
      } else {
        missedPoints.push(mp.point);
      }
      return { mp, kwStatus, hitThisPoint, pointKwHits };
    });

    // Dimension 1: Point Coverage (40%)
    const reqPts = Math.max(1, Math.min(points.length, drill.requiredPointsCount || points.length));
    const ptRatio = Math.min(1, hitPointCount / reqPts);
    const dim1 = Math.round(ptRatio * 40);

    // Dimension 2: Historical Evidence Density (35%)
    const kwTarget = Math.max(4, Math.round(totalKw * 0.45));
    const kwRatio = Math.min(1, matchedKw / kwTarget);
    const hasConcreteNumbers = /(\d{3,4}年|\d+%|\d+萬|\d+億|《[^》]+》)/.test(raw);
    const evidenceBonus = hasConcreteNumbers ? 4 : 0;
    const dim2 = Math.min(35, Math.round(kwRatio * 31) + evidenceBonus);

    // Dimension 3: Argumentation & Exam-Type Alignment (15%)
    let argPts = 0;
    const charLen = norm.length;
    if (charLen >= 35) argPts += 4;
    if (charLen >= 90) argPts += 4;
    if (charLen >= 180) argPts += 3;
    const hasReasoningWords = /(因此|導致|促使|反映|可見|然而|但是|惟|誠然|相比|反之|一方面|另一方面|雖然|總括|同意|不同意|局限|成效|弊端)/.test(raw);
    if (hasReasoningWords) argPts += 4;
    const dim3 = Math.min(15, argPts);

    // Dimension 4: Structure & Terminology (10%)
    const lineCount = raw.split(/\n+/).filter((l) => l.trim().length > 4).length;
    let orgPts = 0;
    if (hitPointCount >= 2) orgPts += 4;
    if (lineCount >= 2 || /(首先|其次|此外|再者|第一|第二|Point|一、|二、)/.test(raw)) orgPts += 3;
    if (matchedKw >= 4) orgPts += 3;
    const dim4 = Math.min(10, orgPts);

    // Prevent inflated score when 0 points hit
    let totalPct = dim1 + dim2 + dim3 + dim4;
    if (hitPointCount === 0) {
      totalPct = Math.min(totalPct, 18);
    } else if (hitPointCount === 1 && reqPts >= 3) {
      totalPct = Math.min(totalPct, 42);
    }

    const score = Math.min(maxMarks, Math.max(0, Math.round((totalPct / 100) * maxMarks)));
    const finalPct = Math.round((score / maxMarks) * 100);
    const level = getHkeaaLevel(finalPct);

    // Build HKEAA Examiner Strengths & Weaknesses
    const strengths = [];
    if (hitPointCount > 0) {
      strengths.push(`審題方向正確，成功命中 ${hitPointCount} / ${points.length} 個核心評分論點（Point）。`);
    }
    if (matchedKeywordsAll.length > 0) {
      strengths.push(`能援引具體史實關鍵詞：${matchedKeywordsAll.slice(0, 8).join('、')}${matchedKeywordsAll.length > 8 ? ' 等' : ''}。`);
    }
    if (hasConcreteNumbers) {
      strengths.push('具備具體年份、數據或條約名稱佐證，有助提升史實準確度分數。');
    }
    if (hasReasoningWords) {
      strengths.push('行文具備因果推論、對比或正反轉折意識，符合試卷一高階論述要求。');
    }

    const weaknesses = [];
    if (missedPoints.length > 0) {
      weaknesses.push(`尚遺漏 ${missedPoints.length} 個核心論點：${missedPoints.slice(0, 2).map((p) => `「${p}」`).join('、')}${missedPoints.length > 2 ? ' 等' : ''}。`);
    }
    if (matchedKw < kwTarget) {
      weaknesses.push(`史實細節密度偏低（命中 ${matchedKw} / ${totalKw} 個參考關鍵詞），建議每個 Point 補寫具體人物、年份、條約或數據。`);
    }
    if (charLen < 90 && maxMarks >= 10) {
      weaknesses.push(`以 ${maxMarks} 分題而言，現有闡釋較為精簡（約 ${charLen} 字），正式考試須就每個史例加以析論如何扣回題眼。`);
    }
    if (!hasReasoningWords && (drill.examType || '').match(/駁論|評價|比較/)) {
      weaknesses.push(`本題屬「${drill.examType}」題型，建議加入明確立場、正反轉折或點對點比較句式。`);
    }

    let upgradeAdvice = '';
    if (finalPct >= 76) {
      upgradeAdvice = '表現已達上品水準！如要穩奪 5**，可進一步補齊剩餘次要史例，並在段尾加一句扣題小結強化史論深度。';
    } else if (finalPct >= 50) {
      upgradeAdvice = '已達中品至中上品基礎，升 Grade 關鍵在於補齊上方「待補充」的核心 Point，並為每個論點配齊 2 項具體史實（人物＋事件／數據）。';
    } else {
      upgradeAdvice = '現階段仍屬中下品，建議先熟背下方參考框架的 Point 名與紅框遺漏關鍵詞，再用「Point 名 → 史實例子 → 扣題分析」三步重寫一次。';
    }

    const overallComment = `按考評局試卷一評分準則評定為「${level.band}」（預測 ${level.grade} 水準，${score} / ${maxMarks} 分）。${
      hitPointCount >= reqPts
        ? '論點覆蓋全面，史例切題。'
        : `目前覆蓋 ${hitPointCount}/${points.length} 個核心 Point，補足遺漏論點與史實細節即可大幅提分。`
    }`;

    return {
      mode: 'local',
      score,
      maxMarks,
      pct: finalPct,
      level,
      dimensions: [
        { name: '審題與論點覆蓋', score: dim1, max: 40 },
        { name: '史實例證準確度', score: dim2, max: 35 },
        { name: '論證深度與扣題', score: dim3, max: 15 },
        { name: '組織條理與用語', score: dim4, max: 10 }
      ],
      hitPoints,
      missedPoints,
      evaluatedPoints,
      strengths,
      weaknesses,
      upgradeAdvice,
      overallComment
    };
  }

  // ---------- 2. Optional Live Gemini AI HKEAA Grader ----------
  async function gradeWithGemini(drill, rawAnswer, customMaxMarks) {
    const apiKey = getApiKey();
    const localResult = gradeLocalHkeaa(drill, rawAnswer, customMaxMarks);
    if (!apiKey || !String(rawAnswer || '').trim()) {
      return localResult;
    }

    const maxMarks = Number(customMaxMarks || drill.marks || 12);
    const refSummary = (drill.modelPoints || [])
      .map((mp, i) => `Point ${i + 1}: ${mp.point}\n史例: ${(mp.examples || []).join('；')}`)
      .join('\n');

    const prompt = `你是香港考試及評核局（HKEAA）HKDSE 中國歷史科試卷一（歷代發展）閱卷員。請嚴格按照考評局「上品／中品／下品」評分準則（審題與論點覆蓋、史實例證準確度、論證深度與扣題、組織條理），批改以下考生答案。

【題目】（滿分 ${maxMarks} 分）
${drill.prompt}

【資料情境】
${drill.sourceMaterial || '無'}

【參考評分要點】
${refSummary}

【考生答案】
${rawAnswer}

請只輸出嚴格 JSON（不要加 markdown 代碼塊外任何文字），格式如下：
{
  "score": 整數（0 至 ${maxMarks}）,
  "overallComment": "2至3句考評局風格總評（繁體中文）",
  "strengths": ["具體得分優點1", "具體得分優點2"],
  "weaknesses": ["具體失分位／遺漏史實1", "具體失分位2"],
  "upgradeAdvice": "1至2句具體升 Grade（衝 5* / 5**）建議"
}`;

    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.2,
              responseMimeType: 'application/json'
            }
          })
        }
      );
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      const parsed = JSON.parse(text.replace(/^```json\s*|\s*```$/g, '').trim());
      const aiScore = Math.max(0, Math.min(maxMarks, Math.round(Number(parsed.score ?? localResult.score))));
      const aiPct = Math.round((aiScore / maxMarks) * 100);
      return {
        ...localResult,
        mode: 'gemini',
        score: aiScore,
        pct: aiPct,
        level: getHkeaaLevel(aiPct),
        overallComment: parsed.overallComment || localResult.overallComment,
        strengths: Array.isArray(parsed.strengths) && parsed.strengths.length > 0 ? parsed.strengths : localResult.strengths,
        weaknesses: Array.isArray(parsed.weaknesses) && parsed.weaknesses.length > 0 ? parsed.weaknesses : localResult.weaknesses,
        upgradeAdvice: parsed.upgradeAdvice || localResult.upgradeAdvice
      };
    } catch (err) {
      return {
        ...localResult,
        geminiError: err.message || 'API 連線失敗，已自動切換為考評局內建評分引擎'
      };
    }
  }

  // ---------- 3. 90-Mark Full Paper 1 Mock Exam Generator ----------
  function shuffleCopy(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function pickDistinctByEra(pool, count, excludedIds, excludedEras) {
    const chosen = [];
    const usedEras = new Set(excludedEras);
    const usedIds = new Set(excludedIds);

    // First pass: prefer priority 1 & 2 from distinct eras
    const ordered = [
      ...shuffleCopy(pool.filter((d) => (d.priority || 3) === 1)),
      ...shuffleCopy(pool.filter((d) => (d.priority || 3) === 2)),
      ...shuffleCopy(pool.filter((d) => (d.priority || 3) === 3))
    ];

    for (const d of ordered) {
      if (chosen.length >= count) break;
      if (usedIds.has(d.id) || usedEras.has(d.era)) continue;
      chosen.push(d);
      usedIds.add(d.id);
      usedEras.add(d.era);
    }
    // Fallback if not enough distinct eras
    for (const d of ordered) {
      if (chosen.length >= count) break;
      if (usedIds.has(d.id)) continue;
      chosen.push(d);
      usedIds.add(d.id);
    }
    return chosen;
  }

  function generateFullMockPaper(allDrills) {
    const secA = allDrills.filter((d) => d.section === '甲部：上古至十九世紀中葉');
    const secB = allDrills.filter((d) => d.section === '乙部：十九世紀中葉至二十世紀末');

    // Part 1: Q1 甲部必答 (20分) + Q1 乙部必答 (20分) — prefer predict2027 P1 / part1
    const q1APool = secA.filter((d) => d.paperPart === 'part1' || (d.sourceType === 'predict2027' && d.priority === 1));
    const q1BPool = secB.filter((d) => d.paperPart === 'part1' || (d.sourceType === 'predict2027' && d.priority === 1));

    const q1A = shuffleCopy(q1APool.length > 0 ? q1APool : secA)[0];
    const q1B = shuffleCopy(q1BPool.length > 0 ? q1BPool : secB)[0];

    // Part 2 Section A: Q2, Q3, Q4 (3 choose 1, 25 marks) — distinct eras from q1A
    const part2A = pickDistinctByEra(secA, 3, [q1A.id], [q1A.era]);
    // Part 2 Section B: Q5, Q6, Q7 (3 choose 1, 25 marks) — distinct eras from q1B
    const part2B = pickDistinctByEra(secB, 3, [q1B.id], [q1B.era]);

    const paperCode = `2027-PRED-${String(Math.floor(100 + Math.random() * 900))}`;
    return {
      paperCode,
      createdAt: new Date().toISOString(),
      part1A: { ...q1A, mockMarks: 20, mockLabel: '第一部分・第 1 題（甲部必答・20 分）' },
      part1B: { ...q1B, mockMarks: 20, mockLabel: '第一部分・第 1 題（乙部必答・20 分）' },
      part2AOptions: part2A.map((d, i) => ({
        ...d,
        qNum: i + 2,
        mockMarks: 25,
        mockLabel: `第二部分・甲部第 ${i + 2} 題（選答・25 分）`
      })),
      part2BOptions: part2B.map((d, i) => ({
        ...d,
        qNum: i + 5,
        mockMarks: 25,
        mockLabel: `第二部分・乙部第 ${i + 5} 題（選答・25 分）`
      })),
      selected2AIdx: 0,
      selected2BIdx: 0,
      answers: {
        part1A: '',
        part1B: '',
        part2A: '',
        part2B: ''
      }
    };
  }

  window.HkeaaAiEngine = {
    getApiKey,
    setApiKey,
    loadMockHistory,
    saveMockHistory,
    getHkeaaLevel,
    gradeLocalHkeaa,
    gradeWithGemini,
    generateFullMockPaper
  };
})();
