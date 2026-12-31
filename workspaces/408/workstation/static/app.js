/* 408 Local Review Workstation — Pragmatic Main Controller */
(function () {
  const ERR_TYPES = ['成对概念混淆', '边界或条件遗漏', '过程或时序推错', '计算或进制换算错'];
  const SRS_INTERVALS = [1, 3, 7, 15, 30];

  let BOOT = null;
  let ALL_CHAPTERS = [];
  let CH_MAP = {};
  let QUESTIONS = [];
  let Q_MAP = {};
  let SEARCH_INDEX = [];

  let state = {
    theme: 'light', chapterStatus: {}, chapterNotes: {}, slideStatus: {}, nodeStatus: {},
    reviewMeta: {}, priorityIds: null, lastView: { type: 'home' }, srs: {}, quizHistory: [],
    guessedQuestions: {}, learnedChapters: null, qTelemetry: {},
  };
  let mistakes = { items: {} };
  let FEYNMAN_ARCHIVE = { exists: false, records: [], targets: [] };
  const NODE_META = {};
  const eliminatedOpts = {}; // qId -> { 0:true, ... } (S1)
  const qStartTimes = {};    // qId -> epochMs (S2)
  let lastQuizActionTs = Date.now();
  let bookReqSeq = 0;
  let activeMindmapPZ = null;

  let currentView = { type: 'home' };
  let clozeOn = false, onlyFuzzyNodes = false, hideInlineImgs = false;
  let bookState = { open: false, book: 'wd_os', printed: 1, physical: 15, total: 372, textMode: false, lastData: null };

  const $ = id => document.getElementById(id);
  function mediaUrl(rel) { return '/media/' + rel.split('/').map(encodeURIComponent).join('/'); }
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
  function fmtCode(s) { return esc(s).replace(/`([^`\n]+)`/g, '<code class="ic">$1</code>'); }
  function highlightHtml(text, q) {
    const safe = esc(text);
    if (!q) return safe;
    const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig');
    return safe.replace(re, m => `<mark>${m}</mark>`);
  }
  function subChipHtml(ch) {
    return `<span class="tag-chip" style="background:${ch.subSoftBg || 'var(--primary-soft)'};color:${ch.subAccent || 'var(--primary)'}">${esc(ch.subShort)}</span>`;
  }
  function getPriorityIds() {
    if (!Array.isArray(state.priorityIds)) return ALL_CHAPTERS.filter(c => c.priority).map(c => c.id);
    return state.priorityIds.filter(id => CH_MAP[id]);
  }
  function isPriority(chId) { return getPriorityIds().includes(chId); }
  function touchMeta(id) {
    if (!state.reviewMeta) state.reviewMeta = {};
    const prev = state.reviewMeta[id] || { count: 0 };
    state.reviewMeta[id] = { updatedAt: Date.now(), count: prev.count + 1 };
  }
  function daysAgoBadge(id) {
    const m = state.reviewMeta && state.reviewMeta[id];
    if (!m || !m.updatedAt) return '';
    const days = Math.floor((Date.now() - m.updatedAt) / 86400000);
    const txt = days === 0 ? '今天复习过' : `${days} 天前复习`;
    const overdue = days > 7;
    return `<span class="tag-chip ${overdue ? 'tag-err' : 'tag-ok'}" title="累计标记 ${m.count} 次">${overdue ? '⏰ ' : ''}${txt}</span>`;
  }
  function getFuzzyNodeKeys() { return Object.keys(state.nodeStatus || {}).filter(k => state.nodeStatus[k] === 'fuzzy' && NODE_META[k]); }
  function getFuzzySlides() {
    const out = [];
    ALL_CHAPTERS.forEach(ch => ch.slides.forEach((s, idx) => { if (state.slideStatus[s.id] === 'fuzzy') out.push({ ch, s, idx }); }));
    return out;
  }
  function todayStr() { return new Date().toISOString().slice(0, 10); }
  function addDays(days) {
    const d = new Date(); d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  /* ==================== Disk Persistence (debounced) ==================== */
  let saveTimer = null;
  function persist() {
    const badge = $('saveBadge');
    badge.textContent = '● 保存中...';
    badge.classList.add('saving');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try {
        await fetch('/api/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ state, mistakes }),
        });
        badge.textContent = '● 已落盘';
        badge.classList.remove('saving');
      } catch (e) {
        badge.textContent = '⚠ 保存失败';
      }
    }, 260);
    updateTopBadges();
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme === 'dark' ? 'dark' : 'light');
    $('btnTheme').textContent = state.theme === 'dark' ? '☀️' : '🌙';
  }

  function getDueSrs() {
    const today = todayStr();
    return Object.entries(state.srs || {})
      .filter(([, v]) => (v.due || '9999-99-99') <= today)
      .sort((a, b) => (a[1].due || '').localeCompare(b[1].due || ''));
  }

  function getActiveMistakes() {
    return Object.values(mistakes.items || {}).filter(m => !m.resolved);
  }

  function updateTopBadges() {
    $('dueCountTop').textContent = getDueSrs().length;
  }

  function upsertSrs(key, info, dueNow = true) {
    if (!state.srs) state.srs = {};
    const prev = state.srs[key];
    state.srs[key] = {
      type: info.type,
      chId: info.chId,
      label: info.label,
      detail: info.detail || '',
      wdPage: info.wdPage || null,
      qId: info.qId || null,
      due: dueNow ? todayStr() : (prev?.due || addDays(1)),
      interval: prev?.interval || 1,
      reps: prev?.reps || 0,
      d: typeof prev?.d === 'number' ? prev.d : 5.0,
      s: typeof prev?.s === 'number' ? prev.s : Math.max(1, prev?.interval || 1),
      lapses: prev?.lapses || 0,
      lastReview: prev?.lastReview || todayStr(),
    };
  }

  /* ==================== S1 Strike-through, S2 Silent Telemetry & S4 FSRS Engine ==================== */
  function toggleEliminateOpt(qid, oi) {
    if (!eliminatedOpts[qid]) eliminatedOpts[qid] = {};
    eliminatedOpts[qid][oi] = !eliminatedOpts[qid][oi];
  }
  function clearEliminateOpts(qid) {
    delete eliminatedOpts[qid];
  }

  function startQuestionTimers(qIds) {
    const now = Date.now();
    (qIds || []).forEach(id => {
      if (!qStartTimes[id]) qStartTimes[id] = now;
    });
  }
  function fmtSec(sec) {
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60), s = sec % 60;
    return s ? `${m}m${s}s` : `${m}m`;
  }
  function recordTelemetry(q, ok) {
    if (!q) return null;
    const now = Date.now();
    const base = Math.max(qStartTimes[q.id] || lastQuizActionTs, lastQuizActionTs);
    const sec = Math.max(1, Math.min(600, Math.round((now - base) / 1000)));
    lastQuizActionTs = now;
    qStartTimes[q.id] = now;
    let quad = 'fast-ok';
    if (ok && sec > 90) quad = 'slow-ok';
    else if (!ok && sec <= 25) quad = 'fast-err';
    else if (!ok && sec > 25) quad = 'slow-err';
    if (!state.qTelemetry) state.qTelemetry = {};
    const rec = { sec, quad, ok, ts: todayStr() };
    state.qTelemetry[q.id] = rec;
    return rec;
  }
  function teleBadgeHtml(qid) {
    const t = state.qTelemetry && state.qTelemetry[qid];
    if (!t) return '';
    const map = {
      'fast-ok':  { cls: 'tele-fast-ok',  txt: `⚡ ${fmtSec(t.sec)} · 快且对` },
      'slow-ok':  { cls: 'tele-slow-ok',  txt: `🐢 ${fmtSec(t.sec)} · 慢但对（需提速）` },
      'fast-err': { cls: 'tele-fast-err', txt: `⚡ ${fmtSec(t.sec)} · 快且错（审题坑）` },
      'slow-err': { cls: 'tele-slow-err', txt: `🕳️ ${fmtSec(t.sec)} · 慢且错（知识盲区）` },
    };
    const info = map[t.quad] || map['fast-ok'];
    return `<span class="tele-pill ${info.cls}" title="静默单题耗时四象限诊断">${info.txt}</span>`;
  }

  function daysBetween(ymdA, ymdB) {
    const pa = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymdA || ''));
    const pb = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymdB || ''));
    if (!pa || !pb) return 1;
    const da = new Date(+pa[1], +pa[2] - 1, +pa[3]);
    const db = new Date(+pb[1], +pb[2] - 1, +pb[3]);
    return Math.max(0, Math.round((db - da) / 86400000));
  }
  function fsrsEnsure(it) {
    if (typeof it.d !== 'number' || Number.isNaN(it.d)) it.d = 5.0;
    if (typeof it.s !== 'number' || Number.isNaN(it.s) || it.s <= 0) it.s = Math.max(1, it.interval || 1);
    if (!it.lastReview) it.lastReview = it.due || todayStr();
    if (typeof it.lapses !== 'number') it.lapses = 0;
    return it;
  }
  function fsrsRetrievability(it) {
    fsrsEnsure(it);
    const elapsed = Math.max(0, daysBetween(it.lastReview, todayStr()));
    return Math.max(0.05, Math.min(1, 1 / (1 + elapsed / (9 * Math.max(0.5, it.s)))));
  }
  function fsrsCompute(it, rating) {
    fsrsEnsure(it);
    const R = fsrsRetrievability(it);
    let d = it.d, s = it.s, lapses = it.lapses, reps = it.reps || 0;
    if (rating === 'again') {
      lapses += 1;
      reps = 0;
      d = Math.min(10, +(d + 1.2).toFixed(2));
      s = Math.max(0.5, +(s * 0.35).toFixed(2));
      return { d, s, lapses, reps, interval: 1 };
    }
    reps += 1;
    if (rating === 'hard') {
      d = Math.min(10, +(d + 0.45).toFixed(2));
      s = Math.max(1, +(s * 1.25).toFixed(2));
    } else if (rating === 'good') {
      d = Math.max(1, +(d - 0.15).toFixed(2));
      const boost = 1 + (11 - d) * 0.28 * Math.max(0.6, 1.5 - R);
      s = Math.max(s + 1, +(s * boost).toFixed(2));
    } else {
      d = Math.max(1, +(d - 0.65).toFixed(2));
      const boost = 1 + (11 - d) * 0.42 * Math.max(0.8, 1.6 - R);
      s = Math.max(s + 2, +(s * boost).toFixed(2));
    }
    const interval = Math.max(1, Math.min(180, Math.round(s)));
    return { d, s, lapses, reps, interval };
  }

  /* ==================== Toast & Feynman One-Click Rescue & Confidence Calibration ==================== */
  let toastTimer = null;
  function showToast(msg) {
    let el = document.getElementById('wsToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'wsToast';
      el.className = 'toast-pop';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  async function copyFeynmanRescue({ title, sub = '', wdPage = null, clPage = null, anchor = '', note = '' }) {
    const pgParts = [];
    if (wdPage) pgParts.push(`王道 2027 P${wdPage}`);
    if (clPage) pgParts.push(`经典教材 P${clPage}`);
    const lines = [
      `【408 单点费曼语音急救】`,
      `请激活 kaoyan-feynman-reviewer，先听我合书口述下面这个知识点，帮我抓出逻辑漏洞、成对混淆或边界反例（3 分钟内打通即可）：`,
      `- 科目章节：${sub || '408'}`,
      `- 核心考点：${title}`,
    ];
    if (pgParts.length) lines.push(`- 教材页码：${pgParts.join(' / ')}`);
    if (anchor) lines.push(`- 教材标准口径锚点：${anchor.slice(0, 260)}`);
    if (note) lines.push(`- 我当前的卡点/备注：${note}`);
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
    }
    showToast('🎙️ 费曼急救提示词已复制！直接粘给手机 Gemini 语音开讲');
  }

  function toggleGuess(q) {
    if (!q) return;
    if (!state.guessedQuestions) state.guessedQuestions = {};
    const next = !state.guessedQuestions[q.id];
    if (next) {
      state.guessedQuestions[q.id] = true;
      upsertSrs('guess:' + q.id, {
        type: 'q', chId: q.ch, qId: q.id, wdPage: q.wdPage,
        label: `[🤔 蒙对回炉 · ${q.sec}] ${q.stem}`,
        detail: `正确答案：${'ABCD'[q.ans]}. ${q.options[q.ans]}\n\n解析：${q.exp}${q.kernel ? '\n\n内核深挖：' + q.kernel : ''}`,
      }, true);
      showToast('🤔 已标为「蒙对」，自动送入艾宾浩斯复习队列！');
    } else {
      delete state.guessedQuestions[q.id];
      if (state.srs && state.srs['guess:' + q.id]) delete state.srs['guess:' + q.id];
      showToast('已取消「蒙对」标记');
    }
    persist();
    renderSidebar();
  }

  /* ==================== Pan & Zoom Helper ==================== */
  function createPanZoom(stageEl, imgEl, onZoomChange) {
    let scale = 1, tx = 0, ty = 0;
    let dragging = false, sx = 0, sy = 0, stx = 0, sty = 0;
    function apply() {
      imgEl.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
      if (onZoomChange) onZoomChange(scale);
    }
    function fit() {
      const sw = stageEl.clientWidth, sh = stageEl.clientHeight;
      const iw = imgEl.naturalWidth || 1, ih = imgEl.naturalHeight || 1;
      if (!sw || !sh) return;
      const padX = sw > 720 ? 110 : 24;
      scale = Math.min((sw - padX) / iw, (sh - 24) / ih, 1);
      tx = (sw - iw * scale) / 2;
      ty = (sh - ih * scale) / 2;
      apply();
    }
    function fitWidth() {
      const sw = stageEl.clientWidth, sh = stageEl.clientHeight;
      const iw = imgEl.naturalWidth || 1, ih = imgEl.naturalHeight || 1;
      if (!sw || !sh) return;
      scale = Math.min((sw - 24) / iw, 1.15);
      tx = (sw - iw * scale) / 2;
      ty = ih * scale > sh ? 12 : (sh - ih * scale) / 2;
      apply();
    }
    function smartFit() {
      const iw = imgEl.naturalWidth || 1, ih = imgEl.naturalHeight || 1;
      if (ih / iw > 1.65) fitWidth(); else fit();
    }
    function setZoom(ns, cx, cy) {
      const rect = stageEl.getBoundingClientRect();
      const px = cx !== undefined ? cx - rect.left : rect.width / 2;
      const py = cy !== undefined ? cy - rect.top : rect.height / 2;
      ns = Math.max(0.08, Math.min(6, ns));
      const k = ns / scale;
      tx = px - (px - tx) * k;
      ty = py - (py - ty) * k;
      scale = ns;
      apply();
    }
    stageEl.onwheel = e => {
      e.preventDefault();
      setZoom(scale * (e.deltaY < 0 ? 1.18 : 1 / 1.18), e.clientX, e.clientY);
    };
    stageEl.onpointerdown = e => {
      if (e.target.closest('button')) return;
      dragging = true; sx = e.clientX; sy = e.clientY; stx = tx; sty = ty;
      stageEl.classList.add('grabbing');
      try { stageEl.setPointerCapture(e.pointerId); } catch (err) {}
    };
    stageEl.onpointermove = e => {
      if (!dragging) return;
      tx = stx + (e.clientX - sx);
      ty = sty + (e.clientY - sy);
      apply();
    };
    const stop = () => { dragging = false; stageEl.classList.remove('grabbing'); };
    stageEl.onpointerup = stop; stageEl.onpointercancel = stop;
    stageEl.ondblclick = e => {
      if (e.target.closest('button')) return;
      if (scale < 0.75) setZoom(Math.min(1, scale * 2.2), e.clientX, e.clientY); else smartFit();
    };
    return {
      fit, fitWidth, smartFit, setZoom,
      zoomIn: () => setZoom(scale * 1.28),
      zoomOut: () => setZoom(scale / 1.28),
      oneToOne: () => setZoom(1),
    };
  }

  /* ==================== Right Split-Screen Textbook Drawer ==================== */
  function setBookOpen(open) {
    bookState.open = open;
    $('workspace').classList.toggle('book-open', open);
    $('btnToggleBook').classList.toggle('on', open);
    if (activeMindmapPZ) setTimeout(() => activeMindmapPZ.smartFit(), 240);
  }

  function updateBookChipsForChapter(chId) {
    const ch = CH_MAP[chId];
    const box = $('bdSectionChips');
    if (!ch || !ch.sections || !ch.sections.length) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = ch.sections.map(s => `
      <button class="bd-chip" data-bk="${ch.wdBook}" data-pg="${s.wd}" title="王道 2027 书 P${s.wd}">王道 ${s.code} P${s.wd}</button>
      <button class="bd-chip" data-bk="${ch.classicBook}" data-pg="${s.cl}" title="经典教材 书 P${s.cl}">经典 ${s.code} P${s.cl}</button>
    `).join('');
    box.querySelectorAll('.bd-chip').forEach(b => {
      b.onclick = () => loadBookPage(b.dataset.bk, { printed: parseInt(b.dataset.pg, 10) });
    });
  }

  async function loadBookPage(bookId, { printed = null, physical = null } = {}) {
    setBookOpen(true);
    const seq = ++bookReqSeq;
    bookState.book = bookId;
    if (BOOT && BOOT.books && BOOT.books[bookId]) $('bdBookSel').value = bookId;
    $('bdSearchHits').style.display = 'none';
    const bName = BOOT?.books?.[bookId]?.name || bookId;
    $('bdMeta').textContent = `正在渲染《${bName}》...`;
    $('bdBody').innerHTML = `<div class="empty">📖 正在高清渲染《${esc(bName)}》${printed ? '书 P' + printed : ''}...</div>`;
    const qs = new URLSearchParams({ book: bookId, dpi: '150' });
    if (physical !== null) qs.set('physical', String(physical));
    else qs.set('printed', String(printed || 1));

    try {
      const resp = await fetch('/api/book/page?' + qs.toString(), { cache: 'no-store' });
      const d = await resp.json();
      if (seq !== bookReqSeq) return;
      if (!resp.ok || d.error) throw new Error(d.error || `HTTP ${resp.status}`);
      bookState.printed = d.printed;
      bookState.physical = d.physical;
      bookState.total = d.total;
      bookState.lastData = d;
      $('bdPageInput').value = d.printed;
      renderBookBody();
    } catch (e) {
      if (seq !== bookReqSeq) return;
      const hint = String(e.message || '').includes('Failed to fetch')
        ? '无法连接本地工作站服务（请确认启动器黑窗口没有关闭，或重新双击 启动408工作台.bat）'
        : e.message;
      $('bdMeta').textContent = '加载失败：' + hint;
      $('bdBody').innerHTML = `<div class="empty" style="color:var(--err)">⚠ 教材页面加载失败：${esc(hint)}<div style="margin-top:10px"><button class="icon-btn primary" id="btnRetryBook">🔄 重试加载</button></div></div>`;
      const rb = $('btnRetryBook');
      if (rb) rb.onclick = () => loadBookPage(bookId, { printed, physical });
    }
  }

  function renderBookBody() {
    const d = bookState.lastData;
    if (!d) return;
    $('bdMeta').innerHTML = `<span><b>${esc(d.bookName)}</b> · 书 P${d.printed}（物理页 ${d.physical}/${d.total}）${d.isSupp ? ' · 补拍原图' : ''}</span>`;
    const body = $('bdBody');
    if (bookState.textMode) {
      body.innerHTML = `<div class="bd-text-box">${esc(d.text || '（本页暂无提取文本，请切回原图查看）')}</div>`;
    } else {
      body.innerHTML = `<img id="bdPageImg" src="${d.imgUrl}" alt="书 P${d.printed}">`;
      const im = $('bdPageImg');
      if (im) {
        im.onclick = () => openLightbox([{ src: d.imgUrl, rawUrl: true, title: `${d.bookName} · 书 P${d.printed}（物理页 ${d.physical}）` }], 0);
        im.onerror = () => {
          body.innerHTML = `<div class="empty" style="color:var(--err)">⚠ 原页图片读取失败（${esc(d.imgUrl)}），请确认工作站服务正常运行。<div style="margin-top:10px"><button class="icon-btn primary" id="btnRetryImg">🔄 重新加载</button></div></div>`;
          const rb = $('btnRetryImg');
          if (rb) rb.onclick = () => loadBookPage(d.book, { physical: d.physical });
        };
      }
    }
  }

  async function searchBookText(bookId, q) {
    setBookOpen(true);
    bookState.book = bookId;
    $('bdBookSel').value = bookId;
    $('bdSearchInput').value = q;
    if (!q.trim()) { $('bdSearchHits').style.display = 'none'; return; }
    const hitsBox = $('bdSearchHits');
    hitsBox.style.display = 'block';
    hitsBox.innerHTML = '<div style="padding:8px;font-size:12px;color:var(--muted)">正在检索教材全文...</div>';
    try {
      const resp = await fetch('/api/book/search?' + new URLSearchParams({ book: bookId, q }).toString());
      const data = await resp.json();
      if (!data.hits.length) {
        hitsBox.innerHTML = `<div style="padding:8px;font-size:12px;color:var(--muted)">在 ${esc(BOOT.books[bookId]?.short || bookId)} 中未找到「${esc(q)}」</div>`;
        return;
      }
      hitsBox.innerHTML = data.hits.map(h => `
        <div class="bd-hit" data-phys="${h.physical}">
          <b>书 P${h.printed}</b> <span style="color:var(--muted)">(物理页 ${h.physical})</span> — ${esc(h.snippet)}
        </div>
      `).join('');
      hitsBox.querySelectorAll('.bd-hit').forEach(el => {
        el.onclick = () => loadBookPage(bookId, { physical: parseInt(el.dataset.phys, 10) });
      });
    } catch (e) {
      hitsBox.innerHTML = `<div style="padding:8px;color:var(--err);font-size:12px">检索出错：${esc(e.message)}</div>`;
    }
  }

  /* ==================== Sidebar ==================== */
  function renderSidebar() {
    const sb = $('sidebar');
    const pids = getPriorityIds();
    const dueCnt = getDueSrs().length;
    const misCnt = getActiveMistakes().length;
    const fuzzyTotal = getFuzzyNodeKeys().length + getFuzzySlides().length;
    const kernelCnt = QUESTIONS.filter(q => q.diff === '120+内核').length;
    const dStats = window.Daily408 ? window.Daily408.getStats() : { total: 0, remaining: 0 };
    const dailyChip = dStats.total === 0 ? `<span class="tag-chip">待派发</span>`
      : dStats.remaining === 0 ? `<span class="tag-chip tag-ok">✓ 清零</span>`
      : `<span class="tag-chip tag-hot">剩 ${dStats.remaining}</span>`;
    const feynWeak = (FEYNMAN_ARCHIVE.records || []).filter(r => r.level === 'B' || r.level === 'C').length;
    const isT = t => currentView.type === t ? 'active' : '';

    let html = `
      <div class="side-group">
        <div class="side-label"><span>工作台核心</span></div>
        <div class="nav-item ${isT('daily')}" data-view="daily"><span>🎯</span><span class="name">今日学习台（今晚任务）</span>${dailyChip}</div>
        <div class="nav-item ${isT('feynman')}" data-view="feynman"><span>🎙️</span><span class="name">费曼概念档案</span><span class="tag-chip ${feynWeak ? 'tag-hot' : 'tag-os'}">${feynWeak ? `B/C ${feynWeak}` : '双轨'}</span></div>
        <div class="nav-item ${isT('mix')}" data-view="mix"><span>🔀</span><span class="name">已学范围交错混刷</span><span class="tag-chip tag-co">抗遗忘</span></div>
        <div class="nav-item ${isT('home')}" data-view="home"><span>🏠</span><span class="name">重点抢救总览</span><span class="tag-chip tag-hot">${pids.length}章</span></div>
        <div class="nav-item ${isT('kernel')}" data-view="kernel"><span>🔥</span><span class="name">120+ 内核深挖专项</span><span class="tag-chip tag-kernel">${kernelCnt}题</span></div>
        <div class="nav-item ${isT('fuzzy')}" data-view="fuzzy"><span>⚠️</span><span class="name">模糊点集中消灭</span><span class="tag-chip ${fuzzyTotal ? 'tag-hot' : 'tag-ok'}">${fuzzyTotal}</span></div>
        <div class="nav-item ${isT('srs')}" data-view="srs"><span>📅</span><span class="name">今日待复习 (艾宾浩斯)</span><span class="tag-chip ${dueCnt ? 'tag-hot' : 'tag-ok'}">${dueCnt}</span></div>
        <div class="nav-item ${isT('mistakes')}" data-view="mistakes"><span>📕</span><span class="name">错题本 (四类错因)</span><span class="tag-chip ${misCnt ? 'tag-err' : 'tag-ok'}">${misCnt}</span></div>
        <div class="nav-item ${isT('tools')}" data-view="tools"><span>🔧</span><span class="name">计算分步验算器</span><span class="meta">4工具</span></div>
        <div class="nav-item ${isT('ref')}" data-view="ref"><span>📊</span><span class="name">考频 · 易混 · 挂账</span></div>
      </div>

      <div class="side-group">
        <div class="side-label"><span>🎯 重点抢救</span><span>${pids.length} 章</span></div>`;
    pids.forEach(id => {
      const ch = CH_MAP[id]; if (!ch) return;
      const st = state.chapterStatus[ch.id] || 'none';
      const active = currentView.type === 'chapter' && currentView.chId === ch.id;
      html += `<div class="nav-item ${active ? 'active' : ''}" data-ch="${ch.id}">
        <span class="dot ${st}"></span>
        ${subChipHtml(ch)}
        <span class="name">${esc(ch.title)}</span>
      </div>`;
    });
    html += `</div>`;

    BOOT.subjects.forEach(sub => {
      const doneCnt = sub.chapters.filter(c => state.chapterStatus[c.id] === 'done').length;
      html += `<div class="side-group">
        <div class="side-label"><span>${esc(sub.icon || '📘')} ${esc(sub.name)}</span><span>${doneCnt}/${sub.chapters.length}</span></div>`;
      sub.chapters.forEach(ch => {
        const st = state.chapterStatus[ch.id] || 'none';
        const active = currentView.type === 'chapter' && currentView.chId === ch.id;
        html += `<div class="nav-item ${active ? 'active' : ''}" data-ch="${ch.id}">
          <span class="dot ${st}"></span>
          <span class="name">${esc(ch.title)}</span>
          <span class="meta">${ch.slides.length}图</span>
        </div>`;
      });
      html += `</div>`;
    });

    sb.innerHTML = html;
    sb.querySelectorAll('[data-view]').forEach(el => el.onclick = () => {
      sb.classList.remove('open');
      openView(el.dataset.view);
    });
    sb.querySelectorAll('[data-ch]').forEach(el => el.onclick = () => {
      sb.classList.remove('open');
      openChapter(el.dataset.ch, 'mindmap');
    });
  }

  function openView(type) {
    currentView = { type };
    renderSidebar();
    const main = $('main');
    main.scrollTop = 0;
    if (type === 'daily') window.Daily408.render(main);
    else if (type === 'feynman') renderFeynmanArchiveView(main);
    else if (type === 'mix') renderMixView(main);
    else if (type === 'home') renderHome(main);
    else if (type === 'kernel') renderKernelView(main);
    else if (type === 'fuzzy') renderFuzzyView(main);
    else if (type === 'srs') renderSrsView(main);
    else if (type === 'mistakes') renderMistakesView(main);
    else if (type === 'tools') window.Tools408.renderToolsPage(main);
    else if (type === 'ref') renderRefView(main);
  }

  /* ==================== View: Home Dashboard ==================== */
  function renderHome(main) {
    const pids = getPriorityIds();
    const pChs = pids.map(id => CH_MAP[id]).filter(Boolean);
    const restChs = ALL_CHAPTERS.filter(c => !pids.includes(c.id));
    const pDone = pids.filter(id => state.chapterStatus[id] === 'done').length;
    const dueCnt = getDueSrs().length;
    const misCnt = getActiveMistakes().length;
    const kernelCnt = QUESTIONS.filter(q => q.diff === '120+内核').length;
    const totalNodes = ALL_CHAPTERS.reduce((a, c) => a + c.nodeCount, 0);
    const lastCh = state.lastView && state.lastView.type === 'chapter' ? CH_MAP[state.lastView.chId] : null;

    main.innerHTML = `
      <div class="hero">
        <div>
          <h1>408 本地复习工作站</h1>
          <p>整合 <b>${ALL_CHAPTERS.length} 章高清导图 + ${totalNodes} 节点挖空大纲（含对比表格） + 124 张王道考点图 + 双教材高清原页穿透 + 全 ${ALL_CHAPTERS.length} 章 ${QUESTIONS.length} 题深度题库（含 ${kernelCnt} 道 120+ 内核深挖）与四大计算验算</b>。<br>
          所有复习进度、错题四类错因与艾宾浩斯队列实时落盘至 <code>./_review_data/</code>。</p>
          ${lastCh ? `<div style="margin-top:9px"><button class="icon-btn primary" id="btnResumeLast">▶ 继续上次复习：${esc(lastCh.subShort + ' · ' + lastCh.title)}</button></div>` : ''}
        </div>
        <div class="hero-stats">
          <div class="kpi" data-go="home"><b style="color:var(--amber)">${pDone}/${pids.length}</b><span>重点章已掌握</span></div>
          <div class="kpi" data-go="kernel"><b style="color:var(--err)">${kernelCnt}</b><span>120+内核题</span></div>
          <div class="kpi" data-go="srs"><b style="color:${dueCnt ? 'var(--warn)' : 'var(--ok)'}">${dueCnt}</b><span>今日待复习</span></div>
          <div class="kpi" data-go="mistakes"><b style="color:${misCnt ? 'var(--err)' : 'var(--ok)'}">${misCnt}</b><span>未消灭错题</span></div>
        </div>
      </div>

      <div class="section-title">🎯 当前重点抢救（${pChs.length} 章 · 可在任意章节页头用「⭐ 设为重点」动态调整）</div>
      <div class="dash-grid">${pChs.length ? pChs.map(renderDashCard).join('') : '<div class="empty">暂未设置重点章节，进入任意章节点击「⭐ 设为重点」即可置顶。</div>'}</div>

      <div class="section-title">📚 其余章节（${restChs.length} 章）</div>
      <div class="dash-grid">${restChs.map(renderDashCard).join('')}</div>
    `;
    if (lastCh) $('btnResumeLast').onclick = () => openChapter(lastCh.id, state.lastView.tab || 'mindmap');
    main.querySelectorAll('[data-go]').forEach(el => el.onclick = () => openView(el.dataset.go));
    main.querySelectorAll('[data-open]').forEach(el => el.onclick = () => openChapter(el.dataset.open, el.dataset.tab));
    main.querySelectorAll('[data-book]').forEach(el => el.onclick = e => {
      e.stopPropagation();
      const ch = CH_MAP[el.dataset.book];
      updateBookChipsForChapter(ch.id);
      loadBookPage(ch.wdBook, { printed: ch.sections[0]?.wd || 1 });
    });
  }

  function renderDashCard(ch) {
    const st = state.chapterStatus[ch.id] || 'none';
    const stText = st === 'done' ? '✅ 已掌握' : st === 'fuzzy' ? '⚠️ 模糊' : '○ 待复习';
    const thumb = ch.mindmap ? mediaUrl(ch.mindmap.thumb) : '';
    const qCnt = QUESTIONS.filter(q => q.ch === ch.id).length;
    return `
      <div class="ch-card">
        <div class="ch-thumb" data-open="${ch.id}" data-tab="mindmap">
          ${thumb ? `<img loading="lazy" src="${thumb}" alt="${esc(ch.title)}">` : ''}
          <div class="badges">
            <span class="pill" style="background:${ch.subAccent || 'var(--primary)'}">${esc(ch.subName)}</span>
            ${isPriority(ch.id) ? '<span class="pill hot">⭐ 重点</span>' : ''}
          </div>
        </div>
        <div class="ch-body">
          <h3><span>${esc(ch.title)}</span><span class="mini-tag ${st}">${stText}</span></h3>
          ${ch.freq ? `<div class="ch-freq">${esc(ch.freq)}</div>` : ''}
          <div class="ch-meta"><span>🧠 ${ch.nodeCount} 节点</span><span>🗂️ ${ch.slides.length} 讲</span>${qCnt ? `<span>📝 ${qCnt} 题</span>` : ''}${daysAgoBadge(ch.id)}</div>
          <div class="ch-actions">
            <button data-open="${ch.id}" data-tab="mindmap">导图</button>
            <button data-open="${ch.id}" data-tab="tree">挖空</button>
            <button data-open="${ch.id}" data-tab="${qCnt ? 'quiz' : 'slides'}">${qCnt ? '刷题' : '考点'}</button>
            <button data-book="${ch.id}">📖 查书</button>
          </div>
        </div>
      </div>`;
  }

  /* ==================== View: Global Fuzzy Elimination ==================== */
  let fuzzySubFilter = 'all';
  function renderFuzzyView(main) {
    const allNodes = getFuzzyNodeKeys().map(k => ({ key: k, ...NODE_META[k], ch: CH_MAP[NODE_META[k].chId] }));
    const allSlides = getFuzzySlides();
    const fNodes = allNodes.filter(n => fuzzySubFilter === 'all' || n.ch.sub === fuzzySubFilter);
    const fSlides = allSlides.filter(x => fuzzySubFilter === 'all' || x.ch.sub === fuzzySubFilter);

    main.innerHTML = `
      <div class="ch-header">
        <div class="ch-header-top">
          <span class="tag-chip tag-hot">全局模糊点汇总</span>
          <h1>⚠️ 模糊点集中消灭（${allNodes.length} 个导图节点 · ${allSlides.length} 张考点图）</h1>
        </div>
        <div class="slides-bar" style="margin:10px 0 0">
          <button class="filter-pill ${fuzzySubFilter === 'all' ? 'on' : ''}" data-fs="all">全部科目</button>
          ${BOOT.subjects.map(s => `<button class="filter-pill ${fuzzySubFilter === s.id ? 'on' : ''}" data-fs="${s.id}">${esc(s.icon || '📘')} ${esc(s.name)}</button>`).join('')}
          <span style="flex:1"></span>
          ${fSlides.length ? `<button class="icon-btn primary" id="btnReviewFuzzySlides">📖 翻页连刷模糊考点图 (${fSlides.length})</button>` : ''}
        </div>
      </div>
      <div class="section-title">🧠 模糊大纲节点（${fNodes.length}）</div>
      ${fNodes.length ? fNodes.map(n => `
        <div class="fuzzy-card">
          <div style="flex:1;min-width:0">
            <div style="font-size:12px;color:var(--muted);margin-bottom:3px">${subChipHtml(n.ch)} ${esc(n.crumb)}</div>
            <div style="font-weight:600;font-size:13.8px">${esc(n.title)}</div>
          </div>
          <button class="icon-btn" data-feyn-node="${esc(n.key)}" title="一键复制费曼急救提示词发给手机 Gemini">🎙️ 费曼急救</button>
          <button class="icon-btn" data-jump-node="${esc(n.key)}" data-jch="${n.chId}">定位导图</button>
          <button class="icon-btn primary" data-clear-node="${esc(n.key)}">✅ 已会</button>
        </div>`).join('') : '<div class="empty">当前筛选下没有模糊的大纲节点！</div>'}
      <div class="section-title">🗂️ 模糊王道考点图（${fSlides.length}）</div>
      ${fSlides.length ? `<div class="slides-grid">${fSlides.map((x, idx) => `
        <div class="slide-card">
          <div class="img-box" data-fsi="${idx}"><img loading="lazy" src="${mediaUrl(x.s.p)}" alt="${esc(x.s.t)}"></div>
          <div class="slide-foot">
            ${subChipHtml(x.ch)}<span class="title">${esc(x.s.pg + ' ' + x.s.t)}</span>
            <button class="mini-tag done" data-clear-slide="${esc(x.s.id)}">✅ 已会</button>
          </div>
        </div>`).join('')}</div>` : '<div class="empty">当前筛选下没有模糊的王道考点图！</div>'}
    `;
    main.querySelectorAll('[data-fs]').forEach(b => b.onclick = () => { fuzzySubFilter = b.dataset.fs; renderFuzzyView(main); });
    main.querySelectorAll('[data-jump-node]').forEach(b => b.onclick = () => openChapter(b.dataset.jch, 'tree', { hlKey: b.dataset.jumpNode }));
    main.querySelectorAll('[data-feyn-node]').forEach(b => b.onclick = () => {
      const n = NODE_META[b.dataset.feynNode];
      if (!n) return;
      const ch = CH_MAP[n.chId];
      copyFeynmanRescue({ title: n.title, sub: ch ? `${ch.subShort} ${ch.title}` : n.chId, anchor: `导图路径：${n.crumb}` });
    });
    main.querySelectorAll('[data-clear-node]').forEach(b => b.onclick = () => {
      const k = b.dataset.clearNode;
      state.nodeStatus[k] = 'done'; touchMeta(k);
      if (state.srs['node:' + k]) state.srs['node:' + k].due = addDays(7);
      persist(); renderSidebar(); renderFuzzyView(main);
    });
    main.querySelectorAll('[data-clear-slide]').forEach(b => b.onclick = () => {
      state.slideStatus[b.dataset.clearSlide] = 'done'; touchMeta(b.dataset.clearSlide);
      persist(); renderSidebar(); renderFuzzyView(main);
    });
    const openFSlides = i => openLightbox(fSlides.map(x => ({ src: x.s.p, title: `${x.ch.subShort} · ${x.s.pg} ${x.s.t}`, slideId: x.s.id })), i, () => { renderSidebar(); renderFuzzyView(main); });
    main.querySelectorAll('[data-fsi]').forEach(el => el.onclick = () => openFSlides(parseInt(el.dataset.fsi, 10)));
    if ($('btnReviewFuzzySlides')) $('btnReviewFuzzySlides').onclick = () => openFSlides(0);
  }

  /* ==================== View: Chapter Workbench (+ S5 Pretesting) ==================== */
  const pretestState = {}; // chId -> { open, ids, answers }
  function pickPretestIds(chId) {
    const pool = QUESTIONS.filter(q => q.ch === chId);
    const basic = pool.filter(q => q.diff === '基础夯实');
    const src = basic.length >= 2 ? basic : pool;
    return [...src].sort(() => Math.random() - 0.5).slice(0, 2).map(q => q.id);
  }

  function openChapter(chId, tab = 'mindmap', opts = {}) {
    activeMindmapPZ = null;
    const ch = CH_MAP[chId];
    if (!ch) return openView('home');
    currentView = { type: 'chapter', chId, tab, hlKey: opts.hlKey || null, slideFilter: opts.slideFilter || 'all' };
    state.lastView = { type: 'chapter', chId, tab };
    persist();
    renderSidebar();
    updateBookChipsForChapter(chId);

    const st = state.chapterStatus[chId] || 'none';
    const noteVal = state.chapterNotes[chId] || '';
    const isP = isPriority(chId);
    const qList = QUESTIONS.filter(q => q.ch === chId);
    const chIdx = ALL_CHAPTERS.findIndex(c => c.id === chId);
    const prevCh = ALL_CHAPTERS[chIdx - 1], nextCh = ALL_CHAPTERS[chIdx + 1];
    const pt = pretestState[chId] || { open: false, ids: [], answers: {} };

    const main = $('main');
    main.innerHTML = `
      <div class="ch-header">
        <div class="ch-header-top">
          <span class="tag-chip" style="background:${ch.subSoftBg || 'var(--primary-soft)'};color:${ch.subAccent || 'var(--primary)'}">${esc(ch.subIcon || '')} ${esc(ch.subName)}</span>
          <button class="icon-btn ${isP ? 'on' : ''}" id="btnTogglePriority" title="动态加入/移出重点抢救">${isP ? '⭐ 重点' : '☆ 设为重点'}</button>
          <h1>${esc(ch.title)}</h1>
          <span id="chDaysBadge">${daysAgoBadge(chId)}</span>
          ${qList.length ? `<button class="icon-btn ${pt.open ? 'on' : ''}" id="btnPretest" title="前测效应：学新章前盲测 2 道基础题，猜错不入错题本、只激活大脑专注度">⚡ 学前 2 题盲测</button>` : ''}
          <div class="status-group" id="chStatusGroup">
            <button class="status-btn ${st === 'none' ? 'on-none' : ''}" data-st="none">○ 待复习</button>
            <button class="status-btn ${st === 'fuzzy' ? 'on-fuzzy' : ''}" data-st="fuzzy">⚠️ 模糊</button>
            <button class="status-btn ${st === 'done' ? 'on-done' : ''}" data-st="done">✅ 已掌握</button>
          </div>
          ${prevCh ? `<button class="icon-btn" id="btnPrevCh">‹ 上一章</button>` : ''}
          ${nextCh ? `<button class="icon-btn" id="btnNextCh">下一章 ›</button>` : ''}
        </div>
        ${ch.freq ? `<div style="margin-top:6px;font-size:12px;color:var(--amber);font-weight:600">考情权重：${esc(ch.freq)}</div>` : ''}
        ${ch.sections.length ? `
          <div class="sec-bar">
            <span style="font-size:11.5px;color:var(--muted)">📖 快速翻书：</span>
            ${ch.sections.map(s => `<span class="sec-pill-group"><button class="sec-pill" data-wd="${s.wd}"><b>${s.code}</b> ${esc(s.title)}（王道P${s.wd}）</button><button class="sec-pill sec-pill-cl" data-cl="${s.cl}" title="打开经典教材书 P${s.cl}">📘P${s.cl}</button></span>`).join('')}
          </div>` : ''}
        <div class="note-box">
          <div class="note-head" id="noteToggle">📝 本章多行笔记（${noteVal ? noteVal.length + ' 字' : '点击展开记录卡点、真题年份与错题号'}）▾</div>
          <textarea id="chNoteInput" class="note-ta" style="${noteVal ? '' : 'display:none'}" placeholder="支持多行记录本章卡点、书页、真题号（自动落盘并参与全局搜索）...">${esc(noteVal)}</textarea>
        </div>
      </div>

      <div id="pretestMount"></div>

      ${ch.callout ? `
        <div class="callout" id="chCallout">
          <div class="callout-head" id="chCalloutHead">
            <span>⚡</span><b>${esc(ch.callout.title)}</b>
            <span style="margin-left:auto;font-size:12px;color:var(--text2)">折叠 / 展开 ▾</span>
          </div>
          <div class="callout-body"><ul>${ch.callout.items.map(it => `<li>${esc(it)}</li>`).join('')}</ul></div>
        </div>` : ''}

      <div class="tabs">
        <button class="tab-btn ${tab === 'mindmap' ? 'active' : ''}" data-tab="mindmap">🗺️ 整章高清导图</button>
        <button class="tab-btn ${tab === 'tree' ? 'active' : ''}" data-tab="tree">🧠 交互导图 & 挖空 <span class="cnt">${ch.nodeCount}</span></button>
        <button class="tab-btn ${tab === 'slides' ? 'active' : ''}" data-tab="slides">🗂️ 王道逐讲考点 <span class="cnt">${ch.slides.length}</span></button>
        ${qList.length ? `<button class="tab-btn ${tab === 'quiz' ? 'active' : ''}" data-tab="quiz">📝 本章自测 <span class="cnt">${qList.length}题</span></button>` : ''}
      </div>

      <div id="tabBody"></div>
    `;

    // P0-2: Surgical status update (preserves pan/zoom, tree collapse, filter state!)
    main.querySelectorAll('#chStatusGroup button').forEach(b => {
      b.onclick = () => {
        const nextSt = b.dataset.st;
        state.chapterStatus[chId] = nextSt;
        touchMeta(chId);
        persist();
        main.querySelectorAll('#chStatusGroup button').forEach(x => {
          x.classList.remove('on-none', 'on-fuzzy', 'on-done');
          if (x.dataset.st === nextSt) x.classList.add('on-' + nextSt);
        });
        $('chDaysBadge').innerHTML = daysAgoBadge(chId);
        renderSidebar();
      };
    });
    // P1-2: Dynamic priority toggle
    $('btnTogglePriority').onclick = e => {
      if (!Array.isArray(state.priorityIds)) state.priorityIds = getPriorityIds();
      const idx = state.priorityIds.indexOf(chId);
      if (idx >= 0) state.priorityIds.splice(idx, 1); else state.priorityIds.push(chId);
      persist();
      const nowP = isPriority(chId);
      e.currentTarget.classList.toggle('on', nowP);
      e.currentTarget.textContent = nowP ? '⭐ 重点' : '☆ 设为重点';
      renderSidebar();
    };
    $('noteToggle').onclick = () => {
      const ta = $('chNoteInput');
      ta.style.display = ta.style.display === 'none' ? '' : 'none';
      if (ta.style.display !== 'none') ta.focus();
    };
    $('chNoteInput').addEventListener('input', e => {
      state.chapterNotes[chId] = e.target.value;
      $('noteToggle').textContent = `📝 本章多行笔记（${e.target.value ? e.target.value.length + ' 字' : '点击展开记录卡点、真题年份与错题号'}）▾`;
      persist();
    });
    main.querySelectorAll('.sec-pill[data-wd]').forEach(b => {
      b.onclick = () => loadBookPage(ch.wdBook, { printed: parseInt(b.dataset.wd, 10) });
    });
    main.querySelectorAll('.sec-pill-cl[data-cl]').forEach(b => {
      b.onclick = () => loadBookPage(ch.classicBook, { printed: parseInt(b.dataset.cl, 10) });
    });

    function renderPretestPanel() {
      const mount = $('pretestMount');
      if (!mount) return;
      const cur = pretestState[chId];
      if (!cur || !cur.open) { mount.innerHTML = ''; return; }
      const pQs = cur.ids.map(id => Q_MAP[id]).filter(Boolean);
      mount.innerHTML = `
        <div class="pretest-panel">
          <div class="pretest-head">
            <span class="tag-chip tag-co">⚡ 前测预热（Pretesting）</span>
            <b>学前盲测 2 题 · 猜错不入错题本、不扣分，纯用于激活大脑听课锚点</b>
            <span style="flex:1"></span>
            <button class="pz-btn" id="btnPretestRefresh">🔄 换 2 题</button>
            <button class="pz-btn" id="btnPretestClose">✕ 结束预热</button>
          </div>
          <div id="pretestCards">
            ${pQs.map((q, idx) => renderQuestionCard(q, idx, cur.answers[q.id] !== undefined, ch.wdBook, ch.classicBook, false, { chosen: cur.answers[q.id], hideMistakeLog: true, showTele: false })).join('')}
          </div>
        </div>`;
      $('btnPretestRefresh').onclick = () => {
        pretestState[chId] = { open: true, ids: pickPretestIds(chId), answers: {} };
        renderPretestPanel();
      };
      $('btnPretestClose').onclick = () => {
        pretestState[chId].open = false;
        const tb = $('btnPretest'); if (tb) tb.classList.remove('on');
        renderPretestPanel();
      };
      const pm = $('pretestCards');
      pm.querySelectorAll('.q-opt').forEach(btn => {
        btn.onclick = () => {
          const qid = btn.dataset.qid;
          if (cur.answers[qid] !== undefined) return;
          cur.answers[qid] = parseInt(btn.dataset.oi, 10);
          renderPretestPanel();
        };
        btn.oncontextmenu = e => {
          e.preventDefault();
          const qid = btn.dataset.qid;
          if (cur.answers[qid] !== undefined) return;
          toggleEliminateOpt(qid, parseInt(btn.dataset.oi, 10));
          renderPretestPanel();
        };
      });
      pm.querySelectorAll('[data-open-book]').forEach(btn => {
        btn.onclick = () => loadBookPage(btn.dataset.openBook, { printed: parseInt(btn.dataset.openPage, 10) });
      });
    }
    if ($('btnPretest')) {
      $('btnPretest').onclick = e => {
        if (!pretestState[chId]) pretestState[chId] = { open: false, ids: pickPretestIds(chId), answers: {} };
        pretestState[chId].open = !pretestState[chId].open;
        if (pretestState[chId].open && !pretestState[chId].ids.length) pretestState[chId].ids = pickPretestIds(chId);
        e.currentTarget.classList.toggle('on', pretestState[chId].open);
        renderPretestPanel();
      };
      renderPretestPanel();
    }
    const chHead = $('chCalloutHead');
    if (chHead) chHead.onclick = () => $('chCallout').classList.toggle('collapsed');
    if (prevCh) $('btnPrevCh').onclick = () => openChapter(prevCh.id, tab === 'quiz' && !QUESTIONS.some(q => q.ch === prevCh.id) ? 'mindmap' : tab);
    if (nextCh) $('btnNextCh').onclick = () => openChapter(nextCh.id, tab === 'quiz' && !QUESTIONS.some(q => q.ch === nextCh.id) ? 'mindmap' : tab);
    main.querySelectorAll('.tab-btn').forEach(b => b.onclick = () => openChapter(chId, b.dataset.tab));

    if (tab === 'mindmap') renderMindmapTab(ch);
    else if (tab === 'tree') renderTreeTab(ch, opts.hlKey, opts.queryFilter);
    else if (tab === 'slides') renderSlidesTab(ch, opts.openSlideIdx);
    else renderQuizTab(ch, qList);

    if (!opts.hlKey) main.scrollTop = 0;
  }

  function renderMindmapTab(ch) {
    const body = $('tabBody');
    if (!ch.mindmap) { body.innerHTML = `<div class="empty">本章暂无整章 PNG 导图。</div>`; return; }
    body.innerHTML = `
      <div class="pz-wrap">
        <div class="pz-toolbar">
          <span><b>${esc(ch.mindmap.name)}</b> · ${ch.mindmap.w}×${ch.mindmap.h}px (${ch.mindmap.mb}MB)</span>
          <span style="flex:1"></span>
          <button class="pz-btn" id="pzOut">－</button>
          <span id="pzPct" style="min-width:42px;text-align:center">100%</span>
          <button class="pz-btn" id="pzIn">＋</button>
          <button class="pz-btn" id="pzFit">适应窗口</button>
          <button class="pz-btn" id="pzFitW">适应宽度</button>
          <button class="pz-btn" id="pzOne">100%</button>
          <button class="icon-btn primary" id="pzFull">⛶ 全屏看图</button>
        </div>
        <div class="pz-stage" id="pzStage">
          <img id="pzImg" src="${mediaUrl(ch.mindmap.src)}" alt="${esc(ch.title)}" draggable="false">
          <div class="pz-hint">滚轮缩放 · 拖拽平移 · 双击复位 · 右上角可同时打开侧边原书对照</div>
        </div>
      </div>
    `;
    const pz = createPanZoom($('pzStage'), $('pzImg'), s => { $('pzPct').textContent = Math.round(s * 100) + '%'; });
    activeMindmapPZ = pz;
    const im = $('pzImg');
    im.onload = () => pz.smartFit();
    if (im.complete && im.naturalWidth) pz.smartFit();
    $('pzIn').onclick = pz.zoomIn; $('pzOut').onclick = pz.zoomOut;
    $('pzFit').onclick = pz.fit; $('pzFitW').onclick = pz.fitWidth; $('pzOne').onclick = pz.oneToOne;
    $('pzFull').onclick = () => openLightbox([{ src: ch.mindmap.src, title: ch.subName + ' · ' + ch.title }], 0);
  }

  function renderNodeTextHtml(title, isLeaf) {
    if (title === '[配图]') return `<span class="mm-text">${esc(title)}</span>`;
    const m = title.match(/^([^：:\n]{1,28}[：:])([\s\S]+)$/);
    if (m) return `<span class="mm-text">${esc(m[1])}<span class="cloze-mask">${esc(m[2])}</span></span>`;
    if (isLeaf) return `<span class="mm-text cloze-mask">${esc(title)}</span>`;
    return `<span class="mm-text">${esc(title)}</span>`;
  }

  function renderTableHtml(tbl) {
    return `<table class="mm-table"><thead><tr>${tbl.headers.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${tbl.rows.map(r => `<tr>${r.map((c, ci) => ci === 0 ? `<td><b>${esc(c)}</b></td>` : `<td><span class="cloze-mask">${esc(c)}</span></td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }

  function renderTreeTab(ch, hlKey, queryFilter) {
    const body = $('tabBody');
    if (!ch.tree) { body.innerHTML = `<div class="empty">本章暂无结构化思维导图。</div>`; return; }
    body.innerHTML = `
      <div class="tree-panel ${clozeOn ? 'cloze-on' : ''}" id="treePanel">
        <div class="tree-controls">
          <button class="icon-btn" id="tLvl1">仅看骨架</button>
          <button class="icon-btn" id="tLvl2">展开 2 层</button>
          <button class="icon-btn" id="tAll">全部展开</button>
          <button class="icon-btn" id="tCol">全部折叠</button>
          <button class="icon-btn cloze-btn ${clozeOn ? 'on' : ''}" id="tCloze">${clozeOn ? '👁️ 退出挖空' : '🙈 闭卷挖空'}</button>
          <button class="icon-btn ${onlyFuzzyNodes ? 'primary' : ''}" id="tFuzzy">⚠️ 只看模糊</button>
          <button class="icon-btn" id="tToggleImg">${hideInlineImgs ? '显示配图' : '隐藏配图'}</button>
          <input id="tFilter" value="${esc(queryFilter || '')}" placeholder="筛选本章节点...">
        </div>
        <div class="mm-root-title">
          <span>🧠 ${esc(ch.tree.t)}</span>
          <span style="font-size:11.5px;font-weight:400;color:var(--text2)">点圆点标「模糊」自动入艾宾浩斯队列 · 挖空隐藏叶子与「冒号后解释」 · 对比表已结构化</span>
        </div>
        <div id="treeMount"></div>
      </div>
    `;
    const mount = $('treeMount');

    function buildHtml(nodes, depth, prefix, crumb) {
      if (!nodes || !nodes.length) return '';
      return '<ul class="mm-list">' + nodes.map((node, i) => {
        const key = ch.id + ':' + prefix + '.' + i;
        const kids = node.c || [];
        const hasKids = kids.length > 0;
        const st = state.nodeStatus[key] || 'none';
        const collapsed = (depth >= 2 && hasKids) ? 'collapsed' : '';
        const fullCrumb = crumb ? crumb + ' › ' + node.t : node.t;
        const leafDetail = hasKids ? kids.map(k => '• ' + k.t).join('\n') : node.t;
        const imgHtml = (node.i && !hideInlineImgs)
          ? `<img class="mm-img-thumb" loading="lazy" src="${mediaUrl(node.i)}" data-zoom="${esc(node.i)}" data-zt="${esc(node.t)}">` : '';
        const tblHtml = node.table ? renderTableHtml(node.table) : '';
        const refHtml = node.ref ? `<button class="mm-ref-btn" data-ref-ch="${esc(node.ref.chId)}" data-ref-q="${esc(node.ref.q || '')}">🔗 ${esc(node.ref.label)}</button>` : '';
        const qWord = node.t.replace(/[^\u4e00-\u9fa5A-Za-z0-9]/g, ' ').trim().split(/\s+/)[0] || '';
        return `<li class="mm-node ${depth <= 2 ? 'mm-d' + depth : ''} ${collapsed}" data-depth="${depth}" data-key="${key}">
          <div class="mm-row ${hlKey === key ? 'hl' : ''}">
            <span class="mm-toggle ${hasKids ? '' : 'leaf'}" data-act="toggle">${hasKids ? (collapsed ? '▸' : '▾') : '•'}</span>
            <span class="mm-dot" data-act="mark" data-key="${key}" data-s="${st}" data-crumb="${esc(fullCrumb)}" data-detail="${esc(leafDetail)}" title="切换：未标 → 模糊(加入待复习) → 已会"></span>
            <div class="mm-content">
              ${renderNodeTextHtml(node.t, !hasKids && !node.table)}
              ${hasKids ? `<span class="mm-cnt">(${kids.length})</span>` : ''}${refHtml}
              <span class="mm-quick"><button data-qmark="${key}" data-qst="fuzzy">⚠️ 模糊</button><button data-qmark="${key}" data-qst="done">✅ 已会</button></span>
              ${qWord.length >= 2 && node.t !== '[配图]' ? `<button class="mm-book-btn" data-search-book="${esc(qWord)}" title="在王道 2027 原书检索「${esc(qWord)}」">📖 查书</button>` : ''}
              ${tblHtml}${imgHtml}
            </div>
          </div>
          ${hasKids ? buildHtml(kids, depth + 1, prefix + '.' + i, fullCrumb) : ''}
        </li>`;
      }).join('') + '</ul>';
    }
    mount.innerHTML = buildHtml(ch.tree.c || [], 1, '0', ch.title);

    function setExpandDepth(maxD) {
      mount.querySelectorAll('.mm-node').forEach(li => {
        const d = parseInt(li.dataset.depth, 10);
        const tgl = li.querySelector(':scope > .mm-row > .mm-toggle');
        if (!tgl || tgl.classList.contains('leaf')) return;
        const c = d >= maxD;
        li.classList.toggle('collapsed', c);
        tgl.textContent = c ? '▸' : '▾';
      });
    }

    function applyTreeFilter(forceShowKey) {
      const q = $('tFilter').value.trim().toLowerCase();
      const nodes = Array.from(mount.querySelectorAll('.mm-node'));
      if (!q && !onlyFuzzyNodes) { nodes.forEach(li => li.style.display = ''); return; }
      const keep = new Set();
      nodes.forEach(li => {
        const txt = (li.querySelector(':scope > .mm-row')?.textContent || '').toLowerCase();
        const k = li.dataset.key;
        const hit = (forceShowKey && k === forceShowKey) || ((!q || txt.includes(q)) && (!onlyFuzzyNodes || (state.nodeStatus[k] || 'none') === 'fuzzy'));
        if (hit) {
          let cur = li;
          while (cur && cur.classList.contains('mm-node')) {
            keep.add(cur); cur.classList.remove('collapsed');
            const t = cur.querySelector(':scope > .mm-row > .mm-toggle');
            if (t && !t.classList.contains('leaf')) t.textContent = '▾';
            cur = cur.parentElement?.closest('.mm-node');
          }
        }
      });
      nodes.forEach(li => li.style.display = keep.has(li) ? '' : 'none');
    }

    // P0-3: Sync global clozeOn & onlyFuzzyNodes on chapter entry
    if (clozeOn) setExpandDepth(99);
    if (onlyFuzzyNodes || queryFilter) applyTreeFilter(hlKey);

    // P0-4: Expand ONLY ancestors of hlKey
    if (hlKey) {
      const target = mount.querySelector(`[data-key="${CSS.escape(hlKey)}"]`);
      if (target) {
        let cur = target;
        while (cur && cur.classList.contains('mm-node')) {
          cur.style.display = '';
          cur.classList.remove('collapsed');
          const tgl = cur.querySelector(':scope > .mm-row > .mm-toggle');
          if (tgl && !tgl.classList.contains('leaf')) tgl.textContent = '▾';
          cur = cur.parentElement?.closest('.mm-node');
        }
        setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'center' }), 70);
      }
    }

    mount.onclick = e => {
      const tgl = e.target.closest('[data-act="toggle"]');
      if (tgl && !tgl.classList.contains('leaf')) {
        const li = tgl.closest('.mm-node');
        li.classList.toggle('collapsed');
        tgl.textContent = li.classList.contains('collapsed') ? '▸' : '▾';
        return;
      }
      const dot = e.target.closest('[data-act="mark"]');
      if (dot) {
        const k = dot.dataset.key;
        const cur = state.nodeStatus[k] || 'none';
        const nxt = cur === 'none' ? 'fuzzy' : cur === 'fuzzy' ? 'done' : 'none';
        state.nodeStatus[k] = nxt; touchMeta(k); dot.dataset.s = nxt;
        if (nxt === 'fuzzy') upsertSrs('node:' + k, { type: 'node', chId: ch.id, label: dot.dataset.crumb, detail: dot.dataset.detail }, true);
        else if (nxt === 'done' && state.srs['node:' + k]) state.srs['node:' + k].due = addDays(7);
        else if (nxt === 'none') delete state.srs['node:' + k];
        persist(); renderSidebar();
        if (onlyFuzzyNodes) applyTreeFilter();
        return;
      }
      const qm = e.target.closest('[data-qmark]');
      if (qm) {
        const k = qm.dataset.qmark, nxt = qm.dataset.qst;
        state.nodeStatus[k] = nxt; touchMeta(k);
        const d = mount.querySelector(`.mm-dot[data-key="${CSS.escape(k)}"]`);
        if (d) {
          d.dataset.s = nxt;
          if (nxt === 'fuzzy') upsertSrs('node:' + k, { type: 'node', chId: ch.id, label: d.dataset.crumb, detail: d.dataset.detail }, true);
          else if (nxt === 'done' && state.srs['node:' + k]) state.srs['node:' + k].due = addDays(7);
        }
        persist(); renderSidebar();
        return;
      }
      const refBtn = e.target.closest('[data-ref-ch]');
      if (refBtn) { openChapter(refBtn.dataset.refCh, 'tree', { queryFilter: refBtn.dataset.refQ }); return; }
      const sbBtn = e.target.closest('[data-search-book]');
      if (sbBtn) { searchBookText(ch.wdBook, sbBtn.dataset.searchBook); return; }
      const img = e.target.closest('[data-zoom]');
      if (img) { openLightbox([{ src: img.dataset.zoom, title: img.dataset.zt || '导图配图' }], 0); return; }
      const mask = e.target.closest('.cloze-mask');
      if (mask && clozeOn) {
        mask.classList.toggle('revealed');
        mask.closest('.mm-row')?.classList.toggle('is-revealed', mask.classList.contains('revealed'));
      }
    };

    $('tLvl1').onclick = () => setExpandDepth(1);
    $('tLvl2').onclick = () => setExpandDepth(2);
    $('tAll').onclick = () => setExpandDepth(99);
    $('tCol').onclick = () => setExpandDepth(0);
    $('tCloze').onclick = () => {
      clozeOn = !clozeOn;
      $('treePanel').classList.toggle('cloze-on', clozeOn);
      $('tCloze').classList.toggle('on', clozeOn);
      $('tCloze').textContent = clozeOn ? '👁️ 退出挖空' : '🙈 闭卷挖空';
      if (clozeOn) {
        setExpandDepth(99);
        mount.querySelectorAll('.cloze-mask.revealed').forEach(x => x.classList.remove('revealed'));
        mount.querySelectorAll('.mm-row.is-revealed').forEach(x => x.classList.remove('is-revealed'));
      }
    };
    $('tToggleImg').onclick = () => { hideInlineImgs = !hideInlineImgs; renderTreeTab(ch); };
    $('tFilter').addEventListener('input', () => applyTreeFilter());
    $('tFuzzy').onclick = () => { onlyFuzzyNodes = !onlyFuzzyNodes; $('tFuzzy').classList.toggle('primary', onlyFuzzyNodes); applyTreeFilter(); };
  }

  function renderSlidesTab(ch, openSlideIdx) {
    const body = $('tabBody');
    if (!ch.slides.length) { body.innerHTML = `<div class="empty">本章暂无逐讲考点图。</div>`; return; }
    const f = currentView.slideFilter || 'all';
    const filtered = ch.slides.filter(s => f === 'all' || (state.slideStatus[s.id] || 'none') === f);
    body.innerHTML = `
      <div class="slides-bar">
        <button class="filter-pill ${f === 'all' ? 'on' : ''}" data-f="all">全部 (${ch.slides.length})</button>
        <button class="filter-pill ${f === 'fuzzy' ? 'on' : ''}" data-f="fuzzy">⚠️ 模糊 (${ch.slides.filter(s => state.slideStatus[s.id] === 'fuzzy').length})</button>
        <button class="filter-pill ${f === 'done' ? 'on' : ''}" data-f="done">✅ 已会 (${ch.slides.filter(s => state.slideStatus[s.id] === 'done').length})</button>
        <span style="flex:1"></span>
        <button class="icon-btn primary" id="btnStartReader">📖 全屏翻页阅读</button>
      </div>
      <div class="slides-grid">${filtered.map((s, idx) => {
        const st = state.slideStatus[s.id] || 'none';
        return `<div class="slide-card">
          <div class="img-box" data-sidx="${idx}"><img loading="lazy" src="${mediaUrl(s.p)}" alt="${esc(s.t)}"></div>
          <div class="slide-foot">
            <span class="pg">${esc(s.pg)}</span>
            <span class="title" title="${esc(s.t)}">${esc(s.t)}</span>
            <button class="mini-tag ${st}" data-ms="${esc(s.id)}">${st === 'done' ? '✅ 已会' : st === 'fuzzy' ? '⚠️ 模糊' : '○ 未标'}</button>
          </div>
        </div>`;
      }).join('')}</div>
    `;
    body.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { currentView.slideFilter = b.dataset.f; renderSlidesTab(ch); });
    body.querySelectorAll('[data-ms]').forEach(b => b.onclick = () => {
      const id = b.dataset.ms, cur = state.slideStatus[id] || 'none';
      state.slideStatus[id] = cur === 'none' ? 'fuzzy' : cur === 'fuzzy' ? 'done' : 'none';
      persist(); renderSlidesTab(ch);
    });
    const openList = i => openLightbox(filtered.map(s => ({ src: s.p, title: (s.pg ? s.pg + ' ' : '') + s.t, slideId: s.id })), i, () => renderSlidesTab(ch));
    body.querySelectorAll('[data-sidx]').forEach(el => el.onclick = () => openList(parseInt(el.dataset.sidx, 10)));
    $('btnStartReader').onclick = () => { if (filtered.length) openList(0); };
    if (typeof openSlideIdx === 'number' && ch.slides[openSlideIdx]) {
      openLightbox(ch.slides.map(s => ({ src: s.p, title: (s.pg ? s.pg + ' ' : '') + s.t, slideId: s.id })), openSlideIdx, () => renderSlidesTab(ch));
    }
  }

  /* ==================== Chapter Quiz Tab (Difficulty / Section / Instant Check / Dual-Book) ==================== */
  let quizAnswers = {};   // qId -> chosen idx
  let quizSubmitted = {}; // scopeKey -> bool
  let quizDiffFilter = 'all';
  let quizSecFilter = 'all';
  let quizInstantMode = false;

  function diffTagHtml(diff) {
    if (diff === '120+内核') return `<span class="tag-chip tag-kernel">🔥 120+内核</span>`;
    if (diff === '进阶陷阱') return `<span class="tag-chip tag-hot">进阶陷阱</span>`;
    return `<span class="tag-chip tag-os">基础夯实</span>`;
  }

  function renderQuizTab(ch, fullList) {
    const body = $('tabBody');
    const secs = Array.from(new Set(fullList.map(q => q.sec)));
    if (quizSecFilter !== 'all' && !secs.includes(quizSecFilter)) quizSecFilter = 'all';
    const qList = fullList.filter(q =>
      (quizDiffFilter === 'all' || q.diff === quizDiffFilter) &&
      (quizSecFilter === 'all' || q.sec === quizSecFilter)
    );
    const scopeKey = ch.id;
    const submitted = !!quizSubmitted[scopeKey];
    const answeredCnt = qList.filter(q => quizAnswers[q.id] !== undefined).length;
    const okCnt = qList.filter(q => quizAnswers[q.id] === q.ans).length;

    let scoreHtml = `<span style="font-size:12.8px;color:var(--text2)">当前筛选 <b>${qList.length}</b> 题，已作答 <b>${answeredCnt}</b> 题（达标线：一刷弄懂错因 ≥60% 即推进 / 二刷冲 ≥75%–85%）</span>`;
    if ((submitted || (quizInstantMode && answeredCnt > 0)) && qList.length) {
      const denom = submitted ? qList.length : answeredCnt;
      const pct = Math.round(okCnt / Math.max(1, denom) * 100);
      const badge = pct >= 75 ? `<span class="tag-chip tag-ok">✅ ${pct}% · 达到二刷优秀线</span>`
        : pct >= 60 ? `<span class="tag-chip tag-hot">✅ ${pct}% · 达到一刷 60% 推进线（弄懂错因即翻页）</span>`
        : `<span class="tag-chip tag-err">⚠ ${pct}% · 低于 60%，回书查清错因</span>`;
      scoreHtml = `<b>得分：${okCnt}/${denom}</b> ${badge}`;
    }

    const cntByDiff = d => fullList.filter(q => q.diff === d).length;
    body.innerHTML = `
      <div class="quiz-bar" style="flex-direction:column;align-items:stretch;gap:9px">
        <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
          <button class="filter-pill ${quizDiffFilter === 'all' ? 'on' : ''}" data-qd="all">全部 (${fullList.length})</button>
          <button class="filter-pill ${quizDiffFilter === '基础夯实' ? 'on' : ''}" data-qd="基础夯实">基础夯实 (${cntByDiff('基础夯实')})</button>
          <button class="filter-pill ${quizDiffFilter === '进阶陷阱' ? 'on' : ''}" data-qd="进阶陷阱">进阶陷阱 (${cntByDiff('进阶陷阱')})</button>
          <button class="filter-pill ${quizDiffFilter === '120+内核' ? 'on' : ''}" data-qd="120+内核">🔥 120+内核 (${cntByDiff('120+内核')})</button>
          <select id="qSecSel" style="padding:4px 8px;border-radius:7px;border:1px solid var(--border);background:var(--surface2);font-size:12px">
            <option value="all">全部小节</option>
            ${secs.map(s => `<option value="${esc(s)}" ${quizSecFilter === s ? 'selected' : ''}>小节 ${esc(s)}</option>`).join('')}
          </select>
          <span style="flex:1"></span>
          <button class="icon-btn ${quizInstantMode ? 'on' : ''}" id="btnToggleInstant" title="开启后每选一题立刻揭晓解析与内核原理">${quizInstantMode ? '⚡ 逐题即时核对：开' : '⚡ 逐题即时核对：关'}</button>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          ${scoreHtml}
          <span style="flex:1"></span>
          ${!submitted && !quizInstantMode ? `<button class="icon-btn primary" id="btnSubmitQuiz">交卷判分</button>` : ''}
          <button class="icon-btn" id="btnResetQuiz">清空当前作答</button>
        </div>
      </div>
      <div id="quizMount">
        ${qList.length ? qList.map((q, idx) => renderQuestionCard(q, idx, submitted || (quizInstantMode && quizAnswers[q.id] !== undefined), ch.wdBook, ch.classicBook)).join('') : '<div class="empty">当前筛选条件下暂无题目。</div>'}
      </div>
    `;

    body.querySelectorAll('[data-qd]').forEach(b => b.onclick = () => { quizDiffFilter = b.dataset.qd; renderQuizTab(ch, fullList); });
    $('qSecSel').onchange = e => { quizSecFilter = e.target.value; renderQuizTab(ch, fullList); };
    $('btnToggleInstant').onclick = () => { quizInstantMode = !quizInstantMode; renderQuizTab(ch, fullList); };
    bindQuizCardEvents($('quizMount'), () => renderQuizTab(ch, fullList), submitted);

    if ($('btnSubmitQuiz')) {
      $('btnSubmitQuiz').onclick = () => {
        quizSubmitted[scopeKey] = true;
        let ok = 0;
        qList.forEach(q => {
          if (quizAnswers[q.id] === q.ans) ok++;
          else if (quizAnswers[q.id] !== undefined) recordMistake(q, q.defaultErr);
        });
        state.quizHistory.push({ ts: todayStr(), chId: ch.id, total: qList.length, correct: ok, rate: Math.round(ok / Math.max(1, qList.length) * 100) });
        persist(); renderSidebar(); renderQuizTab(ch, fullList);
      };
    }
    $('btnResetQuiz').onclick = () => {
      qList.forEach(q => delete quizAnswers[q.id]);
      quizSubmitted[scopeKey] = false;
      renderQuizTab(ch, fullList);
    };
  }

  function bindQuizCardEvents(mount, rerender, batchSubmitted) {
    mount.querySelectorAll('.q-opt').forEach(btn => {
      btn.onclick = () => {
        const qid = btn.dataset.qid;
        const alreadyLocked = batchSubmitted || (quizInstantMode && quizAnswers[qid] !== undefined);
        if (alreadyLocked) return;
        const oi = parseInt(btn.dataset.oi, 10);
        quizAnswers[qid] = oi;
        const q = Q_MAP[qid];
        if (q) recordTelemetry(q, oi === q.ans);
        if (quizInstantMode && q) {
          if (oi !== q.ans) { recordMistake(q, q.defaultErr); persist(); renderSidebar(); }
          else { persist(); }
        }
        rerender();
      };
      btn.oncontextmenu = e => {
        e.preventDefault();
        const qid = btn.dataset.qid;
        const alreadyLocked = batchSubmitted || (quizInstantMode && quizAnswers[qid] !== undefined);
        if (alreadyLocked) return;
        toggleEliminateOpt(qid, parseInt(btn.dataset.oi, 10));
        rerender();
      };
    });
    mount.querySelectorAll('[data-open-book]').forEach(btn => {
      btn.onclick = () => loadBookPage(btn.dataset.openBook, { printed: parseInt(btn.dataset.openPage, 10) });
    });
    mount.querySelectorAll('[data-set-err]').forEach(btn => {
      btn.onclick = () => {
        const qid = btn.dataset.qid, et = btn.dataset.setErr;
        if (!mistakes.items[qid]) recordMistake(Q_MAP[qid], et);
        else mistakes.items[qid].errType = et;
        persist(); rerender();
      };
    });
    mount.querySelectorAll('[data-guess-q]').forEach(btn => {
      btn.onclick = () => { toggleGuess(Q_MAP[btn.dataset.guessQ]); rerender(); };
    });
    mount.querySelectorAll('[data-q-feynman]').forEach(btn => {
      btn.onclick = () => {
        const q = Q_MAP[btn.dataset.qFeynman];
        if (!q) return;
        const ch = CH_MAP[q.ch];
        const ms = mistakes.items[q.id];
        copyFeynmanRescue({
          title: `[${q.sec}] ${q.stem.slice(0, 64)}`,
          sub: ch ? `${ch.subShort} ${ch.title}` : q.ch,
          wdPage: q.wdPage,
          clPage: q.clPage,
          anchor: `正确答案：${'ABCD'[q.ans]}. ${q.options[q.ans]}。${q.exp}`,
          note: ms?.userNote || (state.guessedQuestions?.[q.id] ? '这题是蒙对的，逻辑不稳' : ''),
        });
      };
    });
  }

  /* ==================== Dedicated View: 🔥 120+ 内核深挖专项 ==================== */
  let kernelScope = 'all'; // 'all' | 'priority' | 'os' | 'co' | 'sample10'
  let kernelSampleIds = null;

  function renderKernelView(main) {
    const allK = QUESTIONS.filter(q => q.diff === '120+内核');
    let list = allK;
    if (kernelScope === 'priority') list = allK.filter(q => isPriority(q.ch));
    else if (kernelScope === 'os') list = allK.filter(q => q.ch.startsWith('os-'));
    else if (kernelScope === 'co') list = allK.filter(q => q.ch.startsWith('co-'));
    else if (kernelScope === 'sample10' && kernelSampleIds) list = kernelSampleIds.map(id => Q_MAP[id]).filter(Boolean);

    const submitted = !!quizSubmitted['kernel'];
    const answeredCnt = list.filter(q => quizAnswers[q.id] !== undefined).length;
    const okCnt = list.filter(q => quizAnswers[q.id] === q.ans).length;

    main.innerHTML = `
      <div class="ch-header">
        <div class="ch-header-top">
          <span class="tag-chip tag-kernel">冲刺 120+ 专属</span>
          <h1>🔥 408 内核深挖专项题库（共 ${allK.length} 题 · 全 12 章覆盖）</h1>
        </div>
        <div style="font-size:12.5px;color:var(--text2);margin-top:4px">
          直击近三年 408 拉分核心：跨科硬件/内核联动、TLB+页表+Cache、数组缺失率、OF/CF 条件转移、C 语言浮点舍入边界、多核锁与 PV 反例、五段流水线与多重中断。
        </div>
        <div class="sec-bar" style="margin-top:10px">
          <button class="filter-pill ${kernelScope === 'all' ? 'on' : ''}" data-ks="all">全部 (${allK.length})</button>
          <button class="filter-pill ${kernelScope === 'priority' ? 'on' : ''}" data-ks="priority">重点章 (${allK.filter(q => isPriority(q.ch)).length})</button>
          <button class="filter-pill ${kernelScope === 'os' ? 'on' : ''}" data-ks="os">操作系统 (${allK.filter(q => q.ch.startsWith('os-')).length})</button>
          <button class="filter-pill ${kernelScope === 'co' ? 'on' : ''}" data-ks="co">计组硬件 (${allK.filter(q => q.ch.startsWith('co-')).length})</button>
          <button class="icon-btn primary" id="btnSample10">🔀 随机抽 10 题拉分自测</button>
          <span style="flex:1"></span>
          <button class="icon-btn ${quizInstantMode ? 'on' : ''}" id="btnKernelInstant">${quizInstantMode ? '⚡ 逐题即时核对：开' : '⚡ 逐题即时核对：关'}</button>
          ${!submitted && !quizInstantMode ? `<button class="icon-btn primary" id="btnKernelSubmit">交卷判分</button>` : ''}
          <button class="icon-btn" id="btnKernelReset">清空作答</button>
        </div>
      </div>
      ${(submitted || (quizInstantMode && answeredCnt > 0)) ? `
        <div class="quiz-bar">
          <b>专项得分：${okCnt}/${submitted ? list.length : answeredCnt}（${Math.round(okCnt / Math.max(1, submitted ? list.length : answeredCnt) * 100)}%）</b>
          <span style="font-size:12.5px;color:var(--text2)">高难题做错不必焦虑，重点读绿色「🔬 120+ 内核原理」框并点「📘 经典教材」打通底层逻辑。</span>
        </div>` : ''}
      <div id="kernelMount">
        ${list.map((q, idx) => {
          const ch = CH_MAP[q.ch];
          return renderQuestionCard(q, idx, submitted || (quizInstantMode && quizAnswers[q.id] !== undefined), ch?.wdBook || 'wd_co', ch?.classicBook || 'classic_co', true);
        }).join('')}
      </div>
    `;

    main.querySelectorAll('[data-ks]').forEach(b => b.onclick = () => {
      kernelScope = b.dataset.ks; quizSubmitted['kernel'] = false; renderKernelView(main);
    });
    $('btnSample10').onclick = () => {
      const pool = [...allK].sort(() => Math.random() - 0.5).slice(0, 10);
      kernelSampleIds = pool.map(q => q.id);
      pool.forEach(q => delete quizAnswers[q.id]);
      kernelScope = 'sample10'; quizSubmitted['kernel'] = false;
      renderKernelView(main);
    };
    $('btnKernelInstant').onclick = () => { quizInstantMode = !quizInstantMode; renderKernelView(main); };
    if ($('btnKernelSubmit')) {
      $('btnKernelSubmit').onclick = () => {
        quizSubmitted['kernel'] = true;
        list.forEach(q => { if (quizAnswers[q.id] !== undefined && quizAnswers[q.id] !== q.ans) recordMistake(q, q.defaultErr); });
        persist(); renderSidebar(); renderKernelView(main);
      };
    }
    $('btnKernelReset').onclick = () => {
      list.forEach(q => delete quizAnswers[q.id]);
      quizSubmitted['kernel'] = false; renderKernelView(main);
    };
    bindQuizCardEvents($('kernelMount'), () => renderKernelView(main), submitted);
  }

  function recordMistake(q, errType) {
    const prev = mistakes.items[q.id];
    mistakes.items[q.id] = {
      qId: q.id, chId: q.ch, sec: q.sec,
      wrongCount: (prev?.wrongCount || 0) + 1,
      lastWrong: todayStr(),
      errType: prev?.errType || errType || q.defaultErr,
      userNote: prev?.userNote || '',
      chi: prev?.chi || { assume: '', cue: '', rule: '' },
      redoStreak: 0,
      resolved: false,
    };
    upsertSrs('q:' + q.id, {
      type: 'q', chId: q.ch, qId: q.id, wdPage: q.wdPage,
      label: `[${q.diff} · ${q.sec}] ${q.stem}`,
      detail: `正确答案：${'ABCD'[q.ans]}. ${q.options[q.ans]}\n\n解析：${q.exp}${q.kernel ? '\n\n内核深挖：' + q.kernel : ''}`,
    }, true);
  }

  function renderQuestionCard(q, idx, showAnswer, wdBook, classicBook, showChapterBadge = false, opts = {}) {
    const chosen = opts.chosen !== undefined ? opts.chosen : quizAnswers[q.id];
    const isWrong = showAnswer && chosen !== q.ans;
    const m = mistakes.items[q.id];
    const ch = CH_MAP[q.ch];
    const elim = eliminatedOpts[q.id] || {};
    if (!showAnswer && !qStartTimes[q.id]) qStartTimes[q.id] = Date.now();
    return `
      <div class="q-card" data-card-qid="${q.id}">
        <div class="q-head">
          <span class="tag-chip tag-co">第 ${idx + 1} 题</span>
          ${diffTagHtml(q.diff)}
          ${showChapterBadge && ch ? `<span class="tag-chip tag-${ch.sub}">${esc(ch.subShort + ' ' + ch.title)}</span>` : ''}
          <span>考点 ${esc(q.sec)}</span>
          <span style="flex:1"></span>
          <button class="pz-btn" data-open-book="${wdBook}" data-open-page="${q.wdPage}">📖 王道 P${q.wdPage}</button>
          ${q.clPage && classicBook ? `<button class="pz-btn" data-open-book="${classicBook}" data-open-page="${q.clPage}">📘 经典 P${q.clPage}</button>` : ''}
        </div>
        <div class="q-stem" style="white-space:pre-wrap">${fmtCode(q.stem)}</div>
        <div class="q-opts">
          ${q.options.map((opt, oi) => {
            let cls = '';
            if (showAnswer) {
              if (oi === q.ans) cls = 'correct';
              else if (oi === chosen) cls = 'wrong';
            } else {
              if (oi === chosen) cls = 'selected';
              if (elim[oi]) cls += ' eliminated';
            }
            return `<button class="q-opt ${cls}" data-qid="${q.id}" data-oi="${oi}" title="${showAnswer ? '' : '左键选答案 · 右键或 Shift+A/B/C/D 划线排除干扰项'}"><b>${'ABCD'[oi]}.</b><span>${esc(opt)}</span>${!showAnswer && elim[oi] ? '<em class="elim-tag">已排除</em>' : ''}</button>`;
          }).join('')}
        </div>
        ${showAnswer ? `
          <div class="q-exp">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:5px">
              <b>${chosen === q.ans ? '✅ 回答正确' : `❌ 回答错误（正确答案：${'ABCD'[q.ans]}）`}</b>
              ${opts.showTele !== false ? teleBadgeHtml(q.id) : ''}
              ${chosen === q.ans && !opts.hideMistakeLog ? `<button class="guess-btn ${state.guessedQuestions?.[q.id] ? 'on' : ''}" data-guess-q="${q.id}" title="如果这题是犹豫蒙对的，点一下送进 FSRS 复习队列防假熟">${state.guessedQuestions?.[q.id] ? '🤔 已标蒙对（已入复习队列）' : '🤔 这题是蒙的'}</button>` : ''}
              <span style="flex:1"></span>
              ${!opts.hideMistakeLog ? `<button class="pz-btn" data-q-feynman="${q.id}" title="一键复制此题的费曼语音急救提示词发给手机 Gemini">🎙️ 费曼急救</button>` : ''}
            </div>
            ${fmtCode(q.exp)}
            ${q.kernel ? `<div class="q-kernel"><b>🔬 120+ 内核原理深挖：</b>${fmtCode(q.kernel)}</div>` : ''}
            ${isWrong && !opts.hideMistakeLog ? `
              <div class="q-err-row">
                <span style="color:var(--muted)">归类错因（自动入错题本 & FSRS 队列）：</span>
                ${ERR_TYPES.map(et => `<button class="err-chip ${(m?.errType || q.defaultErr) === et ? 'on' : ''}" data-qid="${q.id}" data-set-err="${et}">${et}</button>`).join('')}
              </div>` : ''}
          </div>` : ''}
      </div>`;
  }

  /* ==================== View: Spaced Repetition (S4 Lightweight FSRS DSR Engine) ==================== */
  let srsRevealed = {};
  let srsAnswers = {}; // key -> chosen option idx for question-type SRS cards
  function renderSrsView(main) {
    const due = getDueSrs();
    const total = Object.keys(state.srs || {}).length;
    main.innerHTML = `<div class="daily-shell">
      <div class="ch-header">
        <div class="ch-header-top">
          <span class="tag-chip tag-hot">FSRS 动态遗忘曲线（DSR 模型）</span>
          <h1>📅 今日待复习（${due.length} 项到期 / 队列共 ${total} 项）</h1>
        </div>
        <div style="font-size:12.5px;color:var(--text2);margin-top:4px">
          升级为 <b>FSRS 轻量 DSR 动态记忆引擎</b>（实时计算记忆留存率 <code>R%</code>、稳定性 <code>S</code> 与难度 <code>D</code>，告别机械固定间隔）。选择题卡片支持 A/B/C/D 直接交互重做与右键划线排除。
        </div>
      </div>
      <div id="srsMount">
        ${due.length ? due.map(([key, it]) => {
          fsrsEnsure(it);
          const R = Math.round(fsrsRetrievability(it) * 100);
          const pAgain = fsrsCompute(it, 'again');
          const pHard = fsrsCompute(it, 'hard');
          const pGood = fsrsCompute(it, 'good');
          const pEasy = fsrsCompute(it, 'easy');
          const ch = CH_MAP[it.chId];
          const q = it.qId ? Q_MAP[it.qId] : null;
          const chosen = srsAnswers[key];
          const rev = !!srsRevealed[key] || chosen !== undefined;
          const isQOk = q && chosen !== undefined && chosen === q.ans;
          const elim = q ? (eliminatedOpts[q.id] || {}) : {};
          return `
            <div class="srs-card">
              <div class="srs-crumb" style="display:flex;align-items:center;gap:7px;flex-wrap:wrap">
                ${ch ? `<span class="tag-chip tag-${ch.sub}">${esc(ch.subShort + ' ' + ch.title)}</span>` : ''}
                ${q ? diffTagHtml(q.diff) : `<span class="tag-chip tag-hot">概念/节点</span>`}
                <span class="tag-chip ${R < 80 ? 'tag-err' : R < 90 ? 'tag-hot' : 'tag-ok'}" title="基于幂律遗忘曲线 R = (1 + t / 9S)^-1 估算的当前回忆概率">留存 R≈${R}%</span>
                <span>稳定性 S=${it.s.toFixed(1)}天 · 难度 D=${it.d.toFixed(1)} · 到期 ${esc(it.due)}</span>
              </div>
              <div class="srs-prompt" style="white-space:pre-wrap">${q ? esc(q.stem) : esc(it.label)}</div>
              ${q ? `
                <div class="q-opts" style="margin-bottom:12px">
                  ${q.options.map((opt, oi) => {
                    let cls = '';
                    if (rev) {
                      if (oi === q.ans) cls = 'correct';
                      else if (oi === chosen) cls = 'wrong';
                    } else if (elim[oi]) cls = 'eliminated';
                    return `<button class="q-opt ${cls}" data-srs-opt="${esc(key)}" data-srs-qid="${q.id}" data-oi="${oi}" title="${rev ? '' : '左键选答案 · 右键划线排除'}"><b>${'ABCD'[oi]}.</b><span>${esc(opt)}</span>${!rev && elim[oi] ? '<em class="elim-tag">已排除</em>' : ''}</button>`;
                  }).join('')}
                </div>
                ${rev ? `
                  <div class="q-exp" style="margin-bottom:12px">
                    <b>${chosen === undefined ? `💡 正确答案：${'ABCD'[q.ans]}` : (isQOk ? '✅ 重做正确！点「良好/轻松」拉长间隔并同步错题毕业进度' : `❌ 仍然选错（正确答案：${'ABCD'[q.ans]}，建议点「重来」）`)}</b><br>
                    ${esc(q.exp)}
                    ${q.kernel ? `<div class="q-kernel"><b>🔬 120+ 内核原理深挖：</b>${esc(q.kernel)}</div>` : ''}
                  </div>` : ''}
              ` : `
                ${rev ? `<div class="srs-answer">${esc(it.detail || '（已定位到导图节点，可点击下方按钮回看原图或原书）')}</div>` : ''}
              `}
              <div class="srs-btns">
                ${!rev ? `<button class="icon-btn primary" data-rev="${esc(key)}">${q ? '👁️ 实在忘了，直接看解析' : '👁️ 脑中回忆完，显示详情核对'}</button>` : `
                  <button class="icon-btn" style="border-color:var(--err);color:var(--err)" data-grade="${esc(key)}" data-g="again">重来 (${pAgain.interval}天)</button>
                  <button class="icon-btn" style="border-color:var(--warn);color:var(--warn)" data-grade="${esc(key)}" data-g="hard">困难 (${pHard.interval}天)</button>
                  <button class="icon-btn primary" data-grade="${esc(key)}" data-g="good">✅ 良好 (${pGood.interval}天)</button>
                  <button class="icon-btn" style="border-color:var(--ok);color:var(--ok)" data-grade="${esc(key)}" data-g="easy">🚀 轻松 (${pEasy.interval}天)</button>
                `}
                ${ch && (q?.wdPage || it.wdPage) ? `<button class="icon-btn" data-sb="${ch.wdBook}" data-sp="${q?.wdPage || it.wdPage}">📖 王道 P${q?.wdPage || it.wdPage}</button>` : ''}
                ${ch && q?.clPage && ch.classicBook ? `<button class="icon-btn" data-sb="${ch.classicBook}" data-sp="${q.clPage}">📘 经典 P${q.clPage}</button>` : ''}
                <button class="icon-btn" data-srs-feyn="${esc(key)}">🎙️ 费曼急救</button>
                ${ch ? `<button class="icon-btn" data-jump-ch="${ch.id}">跳回章节导图</button>` : ''}
              </div>
            </div>`;
        }).join('') : `<div class="empty">🎉 今日 FSRS 到期复习项已全部清空！可以在导图中把不熟的节点标成「⚠️ 模糊」，或去做题自动入队。</div>`}
      </div>
    </div>`;
    const m = $('srsMount');
    m.querySelectorAll('[data-srs-opt]').forEach(b => {
      b.onclick = () => {
        const k = b.dataset.srsOpt;
        if (srsRevealed[k] || srsAnswers[k] !== undefined) return;
        srsAnswers[k] = parseInt(b.dataset.oi, 10);
        srsRevealed[k] = true;
        renderSrsView(main);
      };
      b.oncontextmenu = e => {
        e.preventDefault();
        const k = b.dataset.srsOpt, qid = b.dataset.srsQid;
        if (srsRevealed[k] || srsAnswers[k] !== undefined || !qid) return;
        toggleEliminateOpt(qid, parseInt(b.dataset.oi, 10));
        renderSrsView(main);
      };
    });
    m.querySelectorAll('[data-rev]').forEach(b => b.onclick = () => { srsRevealed[b.dataset.rev] = true; renderSrsView(main); });
    m.querySelectorAll('[data-grade]').forEach(b => b.onclick = () => {
      const k = b.dataset.grade, g = b.dataset.g, it = state.srs[k];
      if (!it) return;
      const next = fsrsCompute(it, g);
      it.d = next.d;
      it.s = next.s;
      it.lapses = next.lapses;
      it.reps = next.reps;
      it.interval = next.interval;
      it.lastReview = todayStr();
      it.due = addDays(next.interval);
      if (it.qId && mistakes.items[it.qId] && !mistakes.items[it.qId].resolved) {
        const q = Q_MAP[it.qId];
        const passed = (g === 'good' || g === 'easy') && (srsAnswers[k] === undefined || (q && srsAnswers[k] === q.ans));
        if (passed) {
          mistakes.items[it.qId].redoStreak = (mistakes.items[it.qId].redoStreak || 0) + 1;
          if (mistakes.items[it.qId].redoStreak >= 3) {
            mistakes.items[it.qId].resolved = true;
            showToast('🎓 连续 3 次复习通过，该错题已自动毕业移出未消灭！');
          }
        } else if (g === 'again') {
          mistakes.items[it.qId].redoStreak = 0;
        }
      }
      delete srsRevealed[k];
      delete srsAnswers[k];
      persist();
      renderSidebar();
      renderSrsView(main);
    });
    m.querySelectorAll('[data-srs-feyn]').forEach(b => b.onclick = () => {
      const it = state.srs[b.dataset.srsFeyn];
      if (!it) return;
      const ch = CH_MAP[it.chId];
      const q = it.qId ? Q_MAP[it.qId] : null;
      copyFeynmanRescue({
        title: q ? `[${q.sec}] ${q.stem.slice(0, 64)}` : it.label,
        sub: ch ? `${ch.subShort} ${ch.title}` : it.chId,
        wdPage: q?.wdPage || it.wdPage,
        clPage: q?.clPage,
        anchor: q ? `正确答案：${'ABCD'[q.ans]}. ${q.options[q.ans]}。${q.exp}` : (it.detail || ''),
      });
    });
    m.querySelectorAll('[data-sb]').forEach(b => b.onclick = () => loadBookPage(b.dataset.sb, { printed: parseInt(b.dataset.sp, 10) }));
    m.querySelectorAll('[data-jump-ch]').forEach(b => b.onclick = () => openChapter(b.dataset.jumpCh, 'tree'));
  }

  /* ==================== View: Mistake Book (4 Error Categories) ==================== */
  let misFilter = 'all';
  let misRedoOpen = {};   // qId -> bool
  let misRedoAns = {};    // qId -> chosen option index
  function renderMistakesView(main) {
    const allM = Object.values(mistakes.items || {});
    const activeM = allM.filter(m => !m.resolved);
    const counts = Object.fromEntries(ERR_TYPES.map(et => [et, activeM.filter(m => m.errType === et).length]));
    const shown = misFilter === 'resolved' ? allM.filter(m => m.resolved)
      : misFilter === 'all' ? activeM
      : activeM.filter(m => m.errType === misFilter);

    main.innerHTML = `
      <div class="ch-header">
        <div class="ch-header-top">
          <span class="tag-chip tag-err">408 错题本</span>
          <h1>📕 错题回炉与四类错因分布（未消灭 ${activeM.length} 题）</h1>
        </div>
        <div class="sec-bar" style="margin-top:10px">
          <button class="filter-pill ${misFilter === 'all' ? 'on' : ''}" data-mf="all">未消灭 (${activeM.length})</button>
          ${ERR_TYPES.map(et => `<button class="filter-pill ${misFilter === et ? 'on' : ''}" data-mf="${et}">${et} (${counts[et]})</button>`).join('')}
          <button class="filter-pill ${misFilter === 'resolved' ? 'on' : ''}" data-mf="resolved">✅ 已消灭 (${allM.length - activeM.length})</button>
        </div>
        ${activeM.length ? (() => {
          const colors = ['#2563eb', '#ea580c', '#7c3aed', '#0d9488'];
          const topErr = [...ERR_TYPES].sort((a, b) => counts[b] - counts[a])[0];
          return `
            <div class="err-bar-wrap">
              <div class="err-bar-title">📊 四类定型错因占比诊断 · 当前头号失分源：<b style="color:var(--err)">${esc(topErr)}</b>（${Math.round(counts[topErr] / activeM.length * 100)}%）</div>
              <div class="err-bar">
                ${ERR_TYPES.map((et, i) => {
                  const pct = Math.round(counts[et] / activeM.length * 100);
                  return pct > 0 ? `<div class="err-seg" style="width:${pct}%;background:${colors[i]}" title="${et}：${counts[et]} 题 (${pct}%)"></div>` : '';
                }).join('')}
              </div>
              <div class="err-legend">
                ${ERR_TYPES.map((et, i) => `<span><i style="background:${colors[i]}"></i>${et} <b>${counts[et]}</b> (${Math.round(counts[et] / activeM.length * 100)}%)</span>`).join('')}
              </div>
            </div>`;
        })() : ''}
      </div>
      <div id="misMount">
        ${shown.length ? shown.map(m => {
          const q = Q_MAP[m.qId]; if (!q) return '';
          const ch = CH_MAP[m.chId];
          const inRedo = !!misRedoOpen[m.qId];
          const chosen = misRedoAns[m.qId];
          const redoDone = chosen !== undefined;
          const redoOk = redoDone && chosen === q.ans;
          const streak = m.redoStreak || 0;
          const chi = m.chi || { assume: '', cue: '', rule: '' };
          const dots = [0, 1, 2].map(i => `<i class="grad-dot ${i < streak ? 'on' : ''}"></i>`).join('');
          const elim = eliminatedOpts[m.qId] || {};
          return `
            <div class="q-card">
              <div class="q-head">
                <span class="tag-chip tag-${ch?.sub || 'co'}">${esc(ch ? ch.subShort + ' ' + ch.title : m.chId)}</span>
                ${diffTagHtml(q.diff)}
                <span class="tag-chip tag-err">${esc(m.errType)}</span>
                ${!m.resolved ? `<span class="grad-pill" title="间隔原位重做连续通过 3 次自动毕业移出未消灭">🎓 毕业 ${dots} (${streak}/3)</span>` : ''}
                <span>错 ${m.wrongCount} 次 · 最近 ${esc(m.lastWrong)}</span>
                <span style="flex:1"></span>
                <button class="pz-btn" data-bk="${ch?.wdBook || 'wd_co'}" data-pg="${q.wdPage}">📖 王道 P${q.wdPage}</button>
                ${q.clPage && ch?.classicBook ? `<button class="pz-btn" data-bk="${ch.classicBook}" data-pg="${q.clPage}">📘 经典 P${q.clPage}</button>` : ''}
                <button class="pz-btn" data-mis-feyn="${m.qId}" title="一键复制费曼急救提示词发给手机 Gemini">🎙️ 费曼急救</button>
                ${!m.resolved ? `<button class="pz-btn ${inRedo ? 'on' : ''}" data-redo-btn="${m.qId}">${inRedo ? '收起重做' : '🔄 原位重做'}</button>` : ''}
                <button class="pz-btn" data-toggle-res="${m.qId}">${m.resolved ? '移回未消灭' : '✅ 立刻消灭'}</button>
              </div>
              <div class="q-stem" style="white-space:pre-wrap">${fmtCode(q.stem)}</div>
              ${inRedo ? `
                <div class="mis-redo-box">
                  <div class="q-opts">
                    ${q.options.map((o, i) => {
                      let cls = '';
                      if (redoDone) {
                        if (i === q.ans) cls = 'correct';
                        else if (i === chosen) cls = 'wrong';
                      } else if (elim[i]) cls = 'eliminated';
                      return `<button class="q-opt ${cls}" data-mis-opt="${m.qId}" data-oi="${i}" title="${redoDone ? '' : '左键选答案 · 右键划线排除'}"><b>${'ABCD'[i]}.</b><span>${esc(o)}</span>${!redoDone && elim[i] ? '<em class="elim-tag">已排除</em>' : ''}</button>`;
                    }).join('')}
                  </div>
                  ${redoDone ? `
                    <div class="q-exp" style="margin-top:8px">
                      <b>${redoOk ? `✅ 原位重做通过！毕业进度已推进至 ${Math.min(3, streak)}/3` : `❌ 仍然选错（正确答案：${'ABCD'[q.ans]}，连对计数已归零）`}</b>
                      ${!redoOk ? `<button class="pz-btn" style="margin-left:10px" data-redo-again="${m.qId}">🔄 再试一次</button>` : `<button class="icon-btn primary" style="margin-left:10px;padding:3px 10px" data-toggle-res="${m.qId}">🎉 提前直接消灭</button>`}
                      <br>${esc(q.exp)}
                      ${q.kernel ? `<div class="q-kernel"><b>🔬 120+ 内核原理深挖：</b>${esc(q.kernel)}</div>` : ''}
                    </div>` : `<div style="font-size:12px;color:var(--muted);margin-top:6px">闭卷重选答案（右键可划线排除）：连续通过 3 次自动毕业！</div>`}
                </div>
              ` : `
                <div style="font-size:13px;margin-bottom:8px">${q.options.map((o, i) => `<div style="padding:2px 0;${i === q.ans ? 'color:var(--ok);font-weight:700' : ''}">${'ABCD'[i]}. ${esc(o)}</div>`).join('')}</div>
                <div class="q-exp"><b>解析：</b>${esc(q.exp)}${q.kernel ? `<div class="q-kernel"><b>🔬 120+ 内核原理深挖：</b>${esc(q.kernel)}</div>` : ''}</div>
              `}
              <div class="chi-box">
                <div class="chi-title">🧠 Chi 自我解释三问修复（比抄题有效 3 倍 · 自动带入费曼急救）：</div>
                <div class="chi-grid">
                  <input data-chi-q="${m.qId}" data-chi-k="assume" value="${esc(chi.assume || m.userNote || '')}" placeholder="① 我刚才误用了什么前提/惯性思维？">
                  <input data-chi-q="${m.qId}" data-chi-k="cue" value="${esc(chi.cue || '')}" placeholder="② 题干哪个字眼/条件戳破了它？">
                  <input data-chi-q="${m.qId}" data-chi-k="rule" value="${esc(chi.rule || '')}" placeholder="③ 正确规则是什么（换边界怎么变）？">
                </div>
              </div>
            </div>`;
        }).join('') : `<div class="empty">当前筛选下没有错题。去「🎯 今日学习台」或各章「📝 本章自测」做题，错题会自动归档到这里。</div>`}
      </div>
    `;
    main.querySelectorAll('[data-mf]').forEach(b => b.onclick = () => { misFilter = b.dataset.mf; renderMistakesView(main); });
    main.querySelectorAll('[data-bk]').forEach(b => b.onclick = () => loadBookPage(b.dataset.bk, { printed: parseInt(b.dataset.pg, 10) }));
    main.querySelectorAll('[data-mis-feyn]').forEach(b => b.onclick = () => {
      const q = Q_MAP[b.dataset.misFeyn];
      const m = mistakes.items[b.dataset.misFeyn];
      if (!q) return;
      const ch = CH_MAP[q.ch];
      const chi = m?.chi || {};
      const chiStr = [chi.assume && `误用前提：${chi.assume}`, chi.cue && `题干破绽：${chi.cue}`, chi.rule && `正确规则：${chi.rule}`].filter(Boolean).join('；');
      copyFeynmanRescue({
        title: `[错题回炉 · ${q.sec}] ${q.stem.slice(0, 64)}`,
        sub: ch ? `${ch.subShort} ${ch.title}` : q.ch,
        wdPage: q.wdPage,
        clPage: q.clPage,
        anchor: `正确答案：${'ABCD'[q.ans]}. ${q.options[q.ans]}。${q.exp}`,
        note: `定型错因：${m?.errType || q.defaultErr}${chiStr ? '；' + chiStr : (m?.userNote ? '；原思路：' + m.userNote : '')}`,
      });
    });
    main.querySelectorAll('[data-redo-btn]').forEach(b => b.onclick = () => {
      const qid = b.dataset.redoBtn;
      misRedoOpen[qid] = !misRedoOpen[qid];
      if (misRedoOpen[qid]) delete misRedoAns[qid];
      renderMistakesView(main);
    });
    main.querySelectorAll('[data-redo-again]').forEach(b => b.onclick = () => {
      const qid = b.dataset.redoAgain;
      delete misRedoAns[qid];
      renderMistakesView(main);
    });
    main.querySelectorAll('[data-mis-opt]').forEach(b => {
      b.onclick = () => {
        const qid = b.dataset.misOpt;
        if (misRedoAns[qid] !== undefined) return;
        const oi = parseInt(b.dataset.oi, 10);
        misRedoAns[qid] = oi;
        const q = Q_MAP[qid];
        const it = mistakes.items[qid];
        if (q && it) {
          if (oi === q.ans) {
            it.redoStreak = (it.redoStreak || 0) + 1;
            if (it.redoStreak >= 3) {
              it.resolved = true;
              delete misRedoOpen[qid];
              delete misRedoAns[qid];
              showToast('🎓 连续重做通过 3 次，此错题已自动毕业！');
            }
            persist();
            renderSidebar();
          } else {
            recordMistake(q, it.errType || q.defaultErr);
            persist();
            renderSidebar();
          }
        }
        renderMistakesView(main);
      };
      b.oncontextmenu = e => {
        e.preventDefault();
        const qid = b.dataset.misOpt;
        if (misRedoAns[qid] !== undefined) return;
        toggleEliminateOpt(qid, parseInt(b.dataset.oi, 10));
        renderMistakesView(main);
      };
    });
    main.querySelectorAll('[data-toggle-res]').forEach(b => b.onclick = () => {
      const qid = b.dataset.toggleRes;
      const it = mistakes.items[qid];
      if (it) {
        it.resolved = !it.resolved;
        if (!it.resolved) it.redoStreak = 0;
        delete misRedoOpen[qid];
        delete misRedoAns[qid];
        persist(); renderSidebar(); renderMistakesView(main);
      }
    });
    main.querySelectorAll('[data-chi-q]').forEach(inp => inp.addEventListener('input', e => {
      const qid = inp.dataset.chiQ, k = inp.dataset.chiK;
      const it = mistakes.items[qid];
      if (it) {
        if (!it.chi) it.chi = { assume: '', cue: '', rule: '' };
        it.chi[k] = e.target.value;
        if (k === 'assume') it.userNote = e.target.value;
        persist();
      }
    }));
  }

  /* ==================== View: 🎙️ Feynman Concept Archive (Live Sync from 408/概念档案.md) ==================== */
  let feynFilter = 'all';
  function isReviewDue(revStr, dateStr) {
    if (!revStr || revStr === '—' || revStr === '-') return false;
    const today = todayStr(); // YYYY-MM-DD
    const mmdd = /^\d{2}-\d{2}$/.test(revStr) ? `${(dateStr || today).slice(0, 4)}-${revStr}` : revStr;
    return /^\d{4}-\d{2}-\d{2}$/.test(mmdd) && mmdd <= today;
  }

  function renderFeynmanArchiveView(main) {
    const recs = FEYNMAN_ARCHIVE.records || [];
    const targets = FEYNMAN_ARCHIVE.targets || [];
    const cCnt = recs.filter(r => r.level === 'C').length;
    const bCnt = recs.filter(r => r.level === 'B').length;
    const aCnt = recs.filter(r => r.level === 'A').length;
    const dueCnt = recs.filter(r => (r.level === 'B' || r.level === 'C') && isReviewDue(r.review, r.date)).length;

    const shown = recs.filter(r => {
      if (feynFilter === 'all') return true;
      if (feynFilter === 'due') return (r.level === 'B' || r.level === 'C') && isReviewDue(r.review, r.date);
      return r.level === feynFilter;
    });

    main.innerHTML = `<div class="daily-shell">
      <div class="ch-header">
        <div class="ch-header-top">
          <span class="tag-chip tag-os">费曼双轨实时同步</span>
          <h1>🎙️ 408 费曼概念档案（直读 <code>408\概念档案.md</code>）</h1>
          <button class="icon-btn" id="btnFeynRefresh">🔄 刷新档案</button>
        </div>
        <div style="font-size:12.8px;color:var(--text2);margin-top:5px">
          周日用手机端 Gemini（<code>kaoyan-feynman-reviewer</code>）语音通关后，回流归档的 A / B / C 档会自动同步显示在这里；平时卡壳也可直接点任意卡片或下方高频靶向概念，一键复制急救提示词去手机开讲。
        </div>
        <div class="sec-bar" style="margin-top:10px">
          <button class="filter-pill ${feynFilter === 'all' ? 'on' : ''}" data-ff="all">全部 (${recs.length})</button>
          <button class="filter-pill ${feynFilter === 'C' ? 'on' : ''}" data-ff="C">🔴 C 档急抢救 (${cCnt})</button>
          <button class="filter-pill ${feynFilter === 'B' ? 'on' : ''}" data-ff="B">🟠 B 档待巩固 (${bCnt})</button>
          <button class="filter-pill ${feynFilter === 'A' ? 'on' : ''}" data-ff="A">🟢 A 档已通关 (${aCnt})</button>
          <button class="filter-pill ${feynFilter === 'due' ? 'on' : ''}" data-ff="due">⏰ 已到期复查 (${dueCnt})</button>
        </div>
      </div>

      ${shown.length ? shown.map((r, idx) => {
        const due = (r.level === 'B' || r.level === 'C') && isReviewDue(r.review, r.date);
        const lvlCls = r.level === 'C' ? 'tag-err' : r.level === 'B' ? 'tag-hot' : 'tag-ok';
        return `
          <div class="feyn-card feyn-lvl-${r.level}">
            <div class="rev-head">
              <span class="tag-chip tag-co">${esc(r.sub)}</span>
              <span class="tag-chip ${lvlCls}">${esc(r.level)} 档</span>
              <b class="rev-title">${esc(r.concept)}</b>
              <span style="flex:1"></span>
              <span class="tag-chip">${esc(r.date || '')}</span>
              ${r.review && r.review !== '—' ? `<span class="tag-chip ${due ? 'tag-err' : ''}">${due ? '⏰ 到期 ' : '复查 '}${esc(r.review)}</span>` : ''}
              <button class="pz-btn" data-fa-rescue="${idx}">🎙️ 二轮语音通关</button>
            </div>
            <div class="feyn-grid">
              <div><b>🗣️ 我的解释：</b>${esc(r.explain)}</div>
              <div><b style="color:var(--warn)">🚧 暴露卡点：</b>${esc(r.stuck)}</div>
              <div><b style="color:var(--ok)">💡 反例 / 纠偏：</b>${esc(r.counter)}</div>
            </div>
          </div>`;
      }).join('') : `
        <div class="tool-card" style="text-align:center;padding:28px 20px">
          <div style="font-size:15px;font-weight:700;margin-bottom:6px">${recs.length ? '当前筛选下没有匹配的概念卡片' : '还没有周日费曼复盘归档记录'}</div>
          <div style="font-size:13px;color:var(--text2)">周日在总控对话说「出本周费曼交接包」去手机 Gemini 语音通关，喊「收工出卡」回流后，你的 C / B / A 档概念会自动出现在这里。</div>
        </div>`}

      ${targets.length ? `
        <div class="tool-card" style="margin-top:16px">
          <h2>🎯 408 高频易混费曼靶向清单（点任意概念一键复制语音开讲提示词）</h2>
          <p class="tool-desc">源自 <code>408\概念档案.md</code> —— 选择题与综合题最容易光背字面就栽的核心概念，平时想顺手练 3 分钟费曼直接点。</p>
          ${targets.map(g => `
            <div style="margin-bottom:12px">
              <div style="font-weight:700;font-size:13.5px;margin-bottom:6px">${esc(g.sub)}</div>
              <div style="display:flex;gap:7px;flex-wrap:wrap">
                ${g.items.map(it => `<button class="feyn-chip" data-ft-sub="${esc(g.sub)}" data-ft-item="${esc(it)}">🎙️ ${fmtCode(it)}</button>`).join('')}
              </div>
            </div>`).join('')}
        </div>` : ''}
    </div>`;

    main.querySelectorAll('[data-ff]').forEach(b => b.onclick = () => { feynFilter = b.dataset.ff; renderFeynmanArchiveView(main); });
    $('btnFeynRefresh').onclick = async () => {
      const resp = await fetch('/api/feynman/archive', { cache: 'no-store' });
      FEYNMAN_ARCHIVE = await resp.json();
      renderSidebar();
      renderFeynmanArchiveView(main);
      showToast('🔄 已同步最新 408 概念档案');
    };
    main.querySelectorAll('[data-fa-rescue]').forEach(b => b.onclick = () => {
      const r = shown[parseInt(b.dataset.faRescue, 10)];
      if (!r) return;
      copyFeynmanRescue({ title: r.concept, sub: r.sub, anchor: r.counter, note: `上次掌握度 ${r.level} 档；上次卡点：${r.stuck}` });
    });
    main.querySelectorAll('[data-ft-item]').forEach(b => b.onclick = () => {
      copyFeynmanRescue({ title: b.dataset.ftItem, sub: b.dataset.ftSub, note: '高频易混概念主动提取自测，请用反例或边界条件追问我' });
    });
  }

  /* ==================== View: 🔀 Interleaved Cross-Chapter Mixed Quiz ==================== */
  let mixDiffMode = 'r1'; // 'r1' (基础+进阶) | 'basic' | 'all'
  let mixCount = 5;
  let mixIds = [];
  let mixAnswers = {};

  function getLearnedChapters() {
    if (Array.isArray(state.learnedChapters) && state.learnedChapters.length) {
      return state.learnedChapters.filter(id => CH_MAP[id]);
    }
    return ['co-1', 'co-2', 'os-1'].filter(id => CH_MAP[id]);
  }

  function generateMixQuestions() {
    const chs = getLearnedChapters();
    const allowDiff = d => mixDiffMode === 'basic' ? d === '基础夯实'
      : mixDiffMode === 'r1' ? (d === '基础夯实' || d === '进阶陷阱')
      : true;
    const buckets = chs.map(cid =>
      QUESTIONS.filter(q => q.ch === cid && allowDiff(q.diff)).sort(() => Math.random() - 0.5)
    ).filter(b => b.length > 0);
    const picked = [];
    let guard = 0;
    while (picked.length < mixCount && buckets.length && guard < 200) {
      guard++;
      for (let i = buckets.length - 1; i >= 0; i--) {
        if (!buckets[i].length) { buckets.splice(i, 1); continue; }
        picked.push(buckets[i].pop());
        if (picked.length >= mixCount) break;
      }
    }
    mixIds = picked.map(q => q.id);
    mixAnswers = {};
    lastQuizActionTs = Date.now();
    startQuestionTimers(mixIds);
  }

  function renderMixView(main) {
    const learned = getLearnedChapters();
    if (!mixIds.length) generateMixQuestions();
    const list = mixIds.map(id => Q_MAP[id]).filter(Boolean);
    const answeredCnt = list.filter(q => mixAnswers[q.id] !== undefined).length;
    const okCnt = list.filter(q => mixAnswers[q.id] === q.ans).length;

    main.innerHTML = `<div class="daily-shell">
      <div class="ch-header">
        <div class="ch-header-top">
          <span class="tag-chip tag-co">认知科学 · Interleaving 交错练习</span>
          <h1>🔀 已学范围跨章交错混刷（不超纲 · 抗遗忘快测）</h1>
        </div>
        <div style="font-size:12.8px;color:var(--text2);margin-top:4px">
          勾选你已学过的章节，系统跨章轮替抽题打破“同小节肌肉记忆假象”；一轮默认只抽「基础夯实 + 进阶陷阱」（不混入 120+ 偏难题），支持纯键盘流（<code>J/K</code> 切题 · <code>A–D / 1–4</code> 选答案 · <code>右键 / Shift+A–D</code> 划线排除）。
        </div>

        <div class="mix-config">
          <div class="mix-row">
            <span class="mix-lbl">已学章节：</span>
            <div class="mix-chs">
              ${ALL_CHAPTERS.map(ch => `
                <button class="filter-pill ${learned.includes(ch.id) ? 'on' : ''}" data-mix-ch="${ch.id}">${esc(ch.subShort)} ${esc(ch.title)}</button>`).join('')}
            </div>
          </div>
          <div class="mix-row">
            <span class="mix-lbl">难度范围：</span>
            <button class="filter-pill ${mixDiffMode === 'basic' ? 'on' : ''}" data-mix-diff="basic">仅基础夯实</button>
            <button class="filter-pill ${mixDiffMode === 'r1' ? 'on' : ''}" data-mix-diff="r1">一轮推荐（基础+进阶）</button>
            <button class="filter-pill ${mixDiffMode === 'all' ? 'on' : ''}" data-mix-diff="all">全难度（含 120+ 内核）</button>
            <span class="mix-lbl" style="margin-left:8px">题量：</span>
            ${[5, 10, 15].map(n => `<button class="filter-pill ${mixCount === n ? 'on' : ''}" data-mix-n="${n}">${n} 题</button>`).join('')}
            <span style="flex:1"></span>
            <button class="icon-btn primary" id="btnMixDraw">🔀 重新交错抽题</button>
          </div>
        </div>
      </div>

      ${answeredCnt > 0 ? `
        <div class="quiz-bar">
          <b>本轮交错得分：${okCnt} / ${answeredCnt}（${Math.round(okCnt / Math.max(1, answeredCnt) * 100)}%）</b>
          <span style="font-size:12.5px;color:var(--text2)">做对但心虚的题别忘了点「🤔 这题是蒙的」，自动送进 FSRS 队列防假熟。</span>
        </div>` : ''}

      <div id="mixMount">
        ${list.length ? list.map((q, idx) => {
          const ch = CH_MAP[q.ch];
          return renderQuestionCard(q, idx, mixAnswers[q.id] !== undefined, ch?.wdBook || 'wd_co', ch?.classicBook || 'classic_co', true, { chosen: mixAnswers[q.id] });
        }).join('') : `<div class="empty">当前勾选的章节与难度筛选下暂无题目，请多勾选几个章节或放宽难度。</div>`}
      </div>
    </div>`;

    main.querySelectorAll('[data-mix-ch]').forEach(b => b.onclick = () => {
      const id = b.dataset.mixCh;
      const cur = new Set(getLearnedChapters());
      if (cur.has(id) && cur.size > 1) cur.delete(id);
      else cur.add(id);
      state.learnedChapters = Array.from(cur);
      persist();
      generateMixQuestions();
      renderMixView(main);
    });
    main.querySelectorAll('[data-mix-diff]').forEach(b => b.onclick = () => {
      mixDiffMode = b.dataset.mixDiff; generateMixQuestions(); renderMixView(main);
    });
    main.querySelectorAll('[data-mix-n]').forEach(b => b.onclick = () => {
      mixCount = parseInt(b.dataset.mixN, 10); generateMixQuestions(); renderMixView(main);
    });
    $('btnMixDraw').onclick = () => { generateMixQuestions(); renderMixView(main); };

    const mMount = $('mixMount');
    mMount.querySelectorAll('.q-opt').forEach(btn => {
      btn.onclick = () => {
        const qid = btn.dataset.qid;
        if (mixAnswers[qid] !== undefined) return;
        const oi = parseInt(btn.dataset.oi, 10);
        mixAnswers[qid] = oi;
        const q = Q_MAP[qid];
        if (q) {
          recordTelemetry(q, oi === q.ans);
          if (oi !== q.ans) { recordMistake(q, q.defaultErr); renderSidebar(); }
          persist();
        }
        renderMixView(main);
      };
      btn.oncontextmenu = e => {
        e.preventDefault();
        const qid = btn.dataset.qid;
        if (mixAnswers[qid] !== undefined) return;
        toggleEliminateOpt(qid, parseInt(btn.dataset.oi, 10));
        renderMixView(main);
      };
    });
    mMount.querySelectorAll('[data-open-book]').forEach(btn => {
      btn.onclick = () => loadBookPage(btn.dataset.openBook, { printed: parseInt(btn.dataset.openPage, 10) });
    });
    mMount.querySelectorAll('[data-set-err]').forEach(btn => {
      btn.onclick = () => {
        const qid = btn.dataset.qid, et = btn.dataset.setErr;
        if (!mistakes.items[qid]) recordMistake(Q_MAP[qid], et);
        else mistakes.items[qid].errType = et;
        persist(); renderMixView(main);
      };
    });
    mMount.querySelectorAll('[data-guess-q]').forEach(btn => {
      btn.onclick = () => { toggleGuess(Q_MAP[btn.dataset.guessQ]); renderMixView(main); };
    });
    mMount.querySelectorAll('[data-q-feynman]').forEach(btn => {
      btn.onclick = () => {
        const q = Q_MAP[btn.dataset.qFeynman];
        if (!q) return;
        const ch = CH_MAP[q.ch];
        copyFeynmanRescue({
          title: `[${q.sec}] ${q.stem.slice(0, 64)}`,
          sub: ch ? `${ch.subShort} ${ch.title}` : q.ch,
          wdPage: q.wdPage, clPage: q.clPage,
          anchor: `正确答案：${'ABCD'[q.ans]}. ${q.options[q.ans]}。${q.exp}`,
          note: state.guessedQuestions?.[q.id] ? '交错混刷中蒙对/不确定' : '',
        });
      };
    });
  }

  /* ==================== View: Exam Frequency, Paired Concepts, Cross-Subject Pipelines, Debt Lists ==================== */
  const CROSS_PIPELINES = [
    {
      title: '主线 1 · 访存一条龙（计组 + OS 压轴之王）',
      desc: '408 综合大题头号常客：一条 C 数组读写指令穿过虚拟内存、TLB、页表、缺页中断与 Cache 的全链路。',
      steps: [
        { sub: 'CO', label: '① 指令/逻辑地址', tip: 'CPU 给出虚拟地址 VA（页号 + 页内偏移）', book: 'wd_co', page: 120 },
        { sub: 'OS', label: '② 查快表 TLB', tip: '命中直接得物理页框号；未命中查内存页表', book: 'wd_os', page: 185 },
        { sub: 'OS', label: '③ 查页表 / 缺页中断', tip: '有效位=0 触发缺页异常（内中断），调页面置换换入主存', book: 'wd_os', page: 205 },
        { sub: 'CO', label: '④ 拼物理地址 PA', tip: '页框号 + 页内偏移 → 拆成 Cache 标记 / 组号 / 块内偏移', book: 'wd_co', page: 105 },
        { sub: 'CO', label: '⑤ 查 Cache 与写策略', tip: '命中返回 CPU；未命中访主存并按 LRU 替换（写回看脏位）', book: 'wd_co', page: 112 },
      ],
    },
    {
      title: '主线 2 · 中断 / 系统调用 / I/O 控制流（计组 + OS 核心骨架）',
      desc: '区分硬件隐指令与 OS 内核代码分工，串联系统调用陷入、内核栈、DMA 周期窃取与磁盘完成中断。',
      steps: [
        { sub: 'OS', label: '① 用户态调用 read()', tip: '库函数封装陷入指令（trap），切核心态唯一合法入口', book: 'wd_os', page: 19 },
        { sub: 'CO', label: '② 硬件中断隐指令', tip: 'CPU 硬件自动：关中断 → 保存 PC/PSW → 切核心态装 ISR 地址', book: 'wd_co', page: 306 },
        { sub: 'OS', label: '③ 内核栈 & 进程阻塞', tip: 'OS 保存通用寄存器，发 I/O 命令后将进程置阻塞态让出 CPU', book: 'wd_os', page: 56 },
        { sub: 'CO', label: '④ DMA 周期窃取', tip: 'DMA 控制器直接在外设与主存间成块搬运，每块结束仅发 1 次中断', book: 'wd_co', page: 315 },
        { sub: 'OS', label: '⑤ I/O 完成中断唤醒', tip: '外中断通知 OS 数据就绪，唤醒阻塞进程进入就绪队列', book: 'wd_os', page: 298 },
      ],
    },
    {
      title: '主线 3 · 数据结构 × OS 文件索引 × 计网路由桥接',
      desc: '打通数据结构底层算法在 OS 文件系统与计网协议里的工程落地（冲 120+ 跨科视野）。',
      steps: [
        { sub: 'CO', label: '① 磁盘块与局部性', tip: '磁道/扇区寻道代价高 → 需要减少随机 I/O 次数', book: 'wd_os', page: 256 },
        { sub: 'OS', label: '② inode 混合索引 / B+树', tip: '直接+多级间接索引算最大文件；B+ 树矮胖减少磁盘访存', book: 'wd_os', page: 238 },
        { sub: 'OS', label: '③ 高速缓存 & 打开文件表', tip: '系统打开文件表共享读写指针，i_nlink 与 i_count 分工', book: 'wd_os', page: 232 },
        { sub: 'CO', label: '④ 图最短路 → 路由协议', tip: 'Dijkstra 对应 OSPF 链路状态；Bellman-Ford 对应 RIP 距离向量', book: 'wd_co', page: 1 },
      ],
    },
  ];

  function renderRefView(main) {
    main.innerHTML = `
      <div class="ch-header">
        <div class="ch-header-top">
          <span class="tag-chip tag-os">跨科主线 · 考频 · 易混 · 挂账</span>
          <h1>📊 跨科一条龙 · 考频速览 · 成对辨析 · 主动挂账</h1>
        </div>
      </div>

      <div class="tool-card">
        <h2>🗺️ 408 跨科一条龙全景主线（点击任意节点直接右侧翻开教材原页）</h2>
        <p class="tool-desc">近年 408 综合大题最爱沿这 3 条端到端链路出题——一轮先建立全景感，二刷/强化逐节点打穿。</p>
        ${CROSS_PIPELINES.map(pl => `
          <div class="pipe-card">
            <div class="pipe-title">${esc(pl.title)}</div>
            <div class="pipe-desc">${esc(pl.desc)}</div>
            <div class="pipe-flow">
              ${pl.steps.map((st, i) => `
                ${i > 0 ? '<span class="pipe-arrow">→</span>' : ''}
                <button class="pipe-node" data-rb="${st.book}" data-rp="${st.page}" title="点击右侧翻开王道 P${st.page}">
                  <div class="pipe-node-top"><span class="tag-chip ${st.sub === 'OS' ? 'tag-os' : 'tag-co'}">${st.sub}</span><b>${esc(st.label)}</b></div>
                  <div class="pipe-node-tip">${esc(st.tip)}</div>
                  <div class="pipe-node-pg">📖 王道 P${st.page}</div>
                </button>`).join('')}
            </div>
          </div>`).join('')}
      </div>

      <div class="tool-card">
        <h2>⚔️ 成对易混概念速查表（专治「成对概念混淆」）</h2>
        <div class="form-grid">
          <div class="field" style="flex:1;min-width:200px"><input id="pcFilter" placeholder="输入关键词过滤（如：中断、内核、字长、OF、SRAM、写回）..."></div>
        </div>
        <div id="pcTableMount"></div>
      </div>

      <div class="tool-card">
        <h2>📈 408 操作系统 & 计组 考频权重与王道书页总表</h2>
        <table class="data-table">
          <thead><tr><th>科目 / 章节</th><th>考情权重</th><th>王道 2027 重点小节（点击直接分屏翻书）</th></tr></thead>
          <tbody>
            ${ALL_CHAPTERS.map(ch => `
              <tr>
                <td><b>${esc(ch.subShort)} ${esc(ch.title)}</b>${ch.priority ? ' <span class="tag-chip tag-hot">重点</span>' : ''}</td>
                <td style="color:var(--amber);font-weight:600;white-space:nowrap">${esc(ch.freq)}</td>
                <td>${ch.sections.map(s => `<button class="bd-chip" style="margin:2px" data-rb="${ch.wdBook}" data-rp="${s.wd}">${s.code} ${esc(s.title)} (P${s.wd} · ${esc(s.tag)})</button>`).join('')}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>

      <div class="tool-card">
        <h2>📌 本地主动挂账清单（实时读取工作区 Markdown）</h2>
        <p class="tool-desc">按 <code>AGENTS.md</code> 规则：每章最多挂 3 条账，本轮背完最小必会集后不回头死磕，二刷第一天先清账。</p>
        ${BOOT.debts.length ? BOOT.debts.map(d => `
          <div style="margin-bottom:12px">
            <div style="font-weight:700;margin-bottom:6px">📄 ${esc(d.path)}</div>
            <pre class="debt-pre">${esc(d.content)}</pre>
          </div>`).join('') : '<div class="empty">当前未检测到欠账清单文件。</div>'}
      </div>
    `;

    function renderPC(q = '') {
      q = q.trim().toLowerCase();
      const rows = BOOT.pairedConcepts.filter(p => !q || (p.sub + p.a + p.b + p.diff + p.trap).toLowerCase().includes(q));
      $('pcTableMount').innerHTML = `
        <table class="data-table">
          <thead><tr><th style="width:68px">科目</th><th style="width:210px">易混对</th><th>核心区别</th><th>高频踩坑点</th></tr></thead>
          <tbody>${rows.map(p => `
            <tr>
              <td><span class="tag-chip ${p.sub === 'OS' ? 'tag-os' : 'tag-co'}">${esc(p.sub)}</span></td>
              <td><b>${esc(p.a)}</b><br><span style="color:var(--muted)">vs</span> <b>${esc(p.b)}</b></td>
              <td>${esc(p.diff)}</td>
              <td style="color:var(--warn)">${esc(p.trap)}</td>
            </tr>`).join('')}
          </tbody>
        </table>`;
    }
    renderPC();
    $('pcFilter').addEventListener('input', e => renderPC(e.target.value));
    main.querySelectorAll('[data-rb]').forEach(b => b.onclick = () => loadBookPage(b.dataset.rb, { printed: parseInt(b.dataset.rp, 10) }));
  }

  /* ==================== Fullscreen Lightbox ==================== */
  let lbItems = [], lbIdx = 0, lbOnClose = null;
  const lbPZ = createPanZoom($('lbStage'), $('lbImg'), s => { $('lbZoomPct').textContent = Math.round(s * 100) + '%'; });

  function showLb(i) {
    if (!lbItems.length) return;
    lbIdx = Math.max(0, Math.min(lbItems.length - 1, i));
    const it = lbItems[lbIdx];
    $('lbTitle').textContent = it.title || '';
    $('lbCnt').textContent = lbItems.length > 1 ? `${lbIdx + 1} / ${lbItems.length}` : '';
    $('lbProg').style.width = ((lbIdx + 1) / lbItems.length * 100) + '%';
    $('lbPrev').style.display = lbItems.length > 1 ? '' : 'none';
    $('lbNext').style.display = lbItems.length > 1 ? '' : 'none';
    if (it.slideId) {
      $('lbMarkFuzzy').style.display = ''; $('lbMarkDone').style.display = '';
      const st = state.slideStatus[it.slideId] || 'none';
      $('lbMarkFuzzy').classList.toggle('warn', st === 'fuzzy');
      $('lbMarkDone').classList.toggle('ok', st === 'done');
    } else {
      $('lbMarkFuzzy').style.display = 'none'; $('lbMarkDone').style.display = 'none';
    }
    const img = $('lbImg');
    img.onload = () => lbPZ.smartFit();
    img.src = it.rawUrl ? it.src : mediaUrl(it.src);
    if (img.complete && img.naturalWidth) lbPZ.smartFit();
  }
  function openLightbox(items, startIdx = 0, onClose = null) {
    lbItems = items; lbOnClose = onClose;
    $('lb').classList.add('show');
    showLb(startIdx);
  }
  function closeLightbox() {
    $('lb').classList.remove('show');
    if (lbOnClose) { const fn = lbOnClose; lbOnClose = null; fn(); }
  }
  function markLbSlide(target) {
    const it = lbItems[lbIdx]; if (!it?.slideId) return;
    state.slideStatus[it.slideId] = state.slideStatus[it.slideId] === target ? 'none' : target;
    persist(); showLb(lbIdx);
  }

  /* ==================== Global Search (highlights, callouts, notes, tables, ↑↓ Enter) ==================== */
  let searchHits = [], searchSel = 0;
  function buildSearchIndex() {
    SEARCH_INDEX = [];
    ALL_CHAPTERS.forEach(ch => {
      if (ch.tree) {
        (function walk(node, path, idxPath) {
          const cur = path ? path + ' › ' + node.t : node.t;
          const key = ch.id + ':' + idxPath;
          NODE_META[key] = { chId: ch.id, title: node.t, crumb: cur, table: node.table || null };
          let extra = node.n || '';
          if (node.table) extra += ' ' + node.table.headers.join(' ') + ' ' + node.table.rows.map(r => r.join(' ')).join(' ');
          SEARCH_INDEX.push({ kind: 'node', chId: ch.id, ch, badge: ch.subShort, text: node.t, path: cur, key, low: (node.t + ' ' + extra).toLowerCase() });
          (node.c || []).forEach((k, i) => walk(k, cur, idxPath + '.' + i));
        })(ch.tree, '', '0');
      }
      ch.slides.forEach((sl, i) => {
        SEARCH_INDEX.push({ kind: 'slide', chId: ch.id, ch, badge: '考点图', text: (sl.pg ? sl.pg + ' ' : '') + sl.t, path: ch.subName + ' › ' + ch.title, slideIdx: i, low: (sl.pg + ' ' + sl.t).toLowerCase() });
      });
      if (ch.callout && ch.callout.items) {
        ch.callout.items.forEach(it => {
          SEARCH_INDEX.push({ kind: 'callout', chId: ch.id, ch, badge: '防错卡', text: it, path: ch.subName + ' › ' + ch.title + ' › 必背防错卡', low: it.toLowerCase() });
        });
      }
    });
    QUESTIONS.forEach(q => {
      SEARCH_INDEX.push({ kind: 'quiz', chId: q.ch, ch: CH_MAP[q.ch], badge: '题库', text: q.stem, path: `${CH_MAP[q.ch]?.subShort || ''} ${q.sec} · 王道 P${q.wdPage}`, low: (q.stem + ' ' + q.exp + ' ' + (q.kernel || '')).toLowerCase() });
    });
    BOOT.pairedConcepts.forEach(p => {
      SEARCH_INDEX.push({ kind: 'ref', badge: '易混对', text: `${p.a} vs ${p.b}`, path: p.diff, low: (p.a + p.b + p.diff + p.trap).toLowerCase() });
    });
  }

  function openSearch() {
    $('searchModal').classList.add('show');
    $('searchInput').value = '';
    renderSearch('');
    setTimeout(() => $('searchInput').focus(), 20);
  }
  function activateSearchHit(h) {
    if (!h) return;
    $('searchModal').classList.remove('show');
    if (h.kind === 'node') openChapter(h.chId, 'tree', { hlKey: h.key });
    else if (h.kind === 'slide') openChapter(h.chId, 'slides', { openSlideIdx: h.slideIdx });
    else if (h.kind === 'quiz') openChapter(h.chId, 'quiz');
    else if (h.kind === 'callout' || h.kind === 'note') openChapter(h.chId, 'mindmap');
    else openView('ref');
  }
  function renderSearch(rawQ) {
    const q = rawQ.trim().toLowerCase();
    const box = $('searchResults');
    searchSel = 0;
    if (!q) { searchHits = []; box.innerHTML = `<div class="empty">支持跨全站搜索（导图节点 / 对比表 / 考点图 / 200 题库 / 防错卡 / 易混对 / 个人笔记）；↑ ↓ 选择，Enter 跳转</div>`; return; }
    const noteHits = Object.entries(state.chapterNotes || {}).filter(([, v]) => v && v.toLowerCase().includes(q)).map(([chId, v]) => ({
      kind: 'note', chId, ch: CH_MAP[chId], badge: '笔记', text: v, path: `${CH_MAP[chId]?.subName || ''} › ${CH_MAP[chId]?.title || ''} › 我的笔记`
    }));
    searchHits = [...noteHits, ...SEARCH_INDEX.filter(it => it.low.includes(q))].slice(0, 60);
    if (!searchHits.length) { box.innerHTML = `<div class="empty">未找到「${esc(rawQ)}」</div>`; return; }
    box.innerHTML = searchHits.map((h, i) => `
      <div class="s-item ${i === searchSel ? 'sel' : ''}" data-hi="${i}">
        ${h.kind === 'node' && h.ch ? subChipHtml(h.ch)
          : `<span class="tag-chip ${h.kind === 'quiz' ? 'tag-err' : h.kind === 'slide' || h.kind === 'callout' ? 'tag-hot' : h.kind === 'note' ? 'tag-ok' : 'tag-co'}">${esc(h.badge)}</span>`}
        <div style="min-width:0;flex:1"><div class="s-title">${highlightHtml(h.text, rawQ.trim())}</div><div class="s-path">${esc(h.path)}</div></div>
      </div>`).join('');
    box.querySelectorAll('[data-hi]').forEach(el => el.onclick = () => activateSearchHit(searchHits[parseInt(el.dataset.hi, 10)]));
  }

  /* ==================== Event Bindings & Bootstrap ==================== */
  function bindGlobalEvents() {
    $('btnHome').onclick = () => openView('daily');
    $('btnSrsTop').onclick = () => openView('srs');
    $('btnMenu').onclick = () => $('sidebar').classList.toggle('open');
    $('btnTheme').onclick = () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyTheme(); persist(); };
    $('btnToggleBook').onclick = () => {
      if (bookState.open) setBookOpen(false);
      else if (bookState.lastData) setBookOpen(true);
      else {
        const ch = currentView.type === 'chapter' ? CH_MAP[currentView.chId] : CH_MAP['os-1'];
        updateBookChipsForChapter(ch.id);
        loadBookPage(ch.wdBook, { printed: ch.sections[0]?.wd || 1 });
      }
    };
    $('bdClose').onclick = () => setBookOpen(false);
    $('bdBookSel').onchange = e => loadBookPage(e.target.value, { printed: 1 });
    $('bdPrev').onclick = () => loadBookPage(bookState.book, { physical: Math.max(1, bookState.physical - 1) });
    $('bdNext').onclick = () => loadBookPage(bookState.book, { physical: Math.min(bookState.total, bookState.physical + 1) });
    $('bdGo').onclick = () => loadBookPage(bookState.book, { printed: parseInt($('bdPageInput').value, 10) || 1 });
    $('bdPageInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('bdGo').click(); });
    $('bdSearchBtn').onclick = () => searchBookText($('bdBookSel').value, $('bdSearchInput').value);
    $('bdSearchInput').addEventListener('keydown', e => { if (e.key === 'Enter') $('bdSearchBtn').click(); });
    $('bdTextToggle').onclick = () => {
      bookState.textMode = !bookState.textMode;
      $('bdTextToggle').textContent = bookState.textMode ? '原图' : '纯文本';
      renderBookBody();
    };
    $('bdFullBtn').onclick = () => {
      if (bookState.lastData) openLightbox([{ src: bookState.lastData.imgUrl, rawUrl: true, title: `${bookState.lastData.bookName} · 书 P${bookState.lastData.printed}` }], 0);
    };

    $('btnSearch').onclick = openSearch;
    $('searchClose').onclick = () => $('searchModal').classList.remove('show');
    $('searchModal').onclick = e => { if (e.target === $('searchModal')) $('searchModal').classList.remove('show'); };
    $('searchInput').addEventListener('input', e => renderSearch(e.target.value));
    $('searchInput').addEventListener('keydown', e => {
      if (!searchHits.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault(); searchSel = (searchSel + 1) % searchHits.length;
        $('searchResults').querySelectorAll('.s-item').forEach((el, i) => el.classList.toggle('sel', i === searchSel));
        $('searchResults').querySelector('.s-item.sel')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault(); searchSel = (searchSel - 1 + searchHits.length) % searchHits.length;
        $('searchResults').querySelectorAll('.s-item').forEach((el, i) => el.classList.toggle('sel', i === searchSel));
        $('searchResults').querySelector('.s-item.sel')?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault(); activateSearchHit(searchHits[searchSel]);
      }
    });

    // JSON Export + Import backup (persisted to disk)
    $('btnExportJson').onclick = () => {
      const blob = new Blob([JSON.stringify({ state, mistakes }, null, 2)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '408工作站完整进度备份.json'; a.click(); URL.revokeObjectURL(a.href);
    };
    $('btnImport').onclick = () => $('fileImport').click();
    $('fileImport').onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const obj = JSON.parse(r.result);
          const srcState = obj.state && typeof obj.state === 'object' ? obj.state : obj;
          const srcMis = obj.mistakes && typeof obj.mistakes === 'object' ? obj.mistakes : null;
          if (!srcState || (!srcState.chapterStatus && !srcState.nodeStatus && !srcState.slideStatus)) {
            alert('无效备份文件：未找到进度字段。'); return;
          }
          const merge = confirm('点击「确定」合并导入；点击「取消」覆盖当前进度。');
          if (merge) {
            state.chapterStatus = Object.assign({}, state.chapterStatus, srcState.chapterStatus || {});
            state.chapterNotes = Object.assign({}, state.chapterNotes, srcState.chapterNotes || {});
            state.slideStatus = Object.assign({}, state.slideStatus, srcState.slideStatus || {});
            state.nodeStatus = Object.assign({}, state.nodeStatus, srcState.nodeStatus || {});
            state.reviewMeta = Object.assign({}, state.reviewMeta, srcState.reviewMeta || {});
            state.srs = Object.assign({}, state.srs, srcState.srs || {});
            if (Array.isArray(srcState.priorityIds)) state.priorityIds = Array.from(new Set([...getPriorityIds(), ...srcState.priorityIds]));
            if (srcMis && srcMis.items) mistakes.items = Object.assign({}, mistakes.items, srcMis.items);
          } else {
            state = Object.assign({ theme: 'light', chapterStatus: {}, chapterNotes: {}, slideStatus: {}, nodeStatus: {}, reviewMeta: {}, priorityIds: ALL_CHAPTERS.filter(c => c.priority).map(c => c.id), lastView: { type: 'home' }, srs: {}, quizHistory: [] }, srcState);
            if (srcMis && srcMis.items) mistakes = srcMis;
          }
          applyTheme(); persist(); openView('home');
          alert('导入成功并已同步落盘！');
        } catch (err) { alert('JSON 解析失败：' + err.message); }
        e.target.value = '';
      };
      r.readAsText(f, 'utf-8');
    };

    $('btnExportFeynman').onclick = async () => {
      const resp = await fetch('/api/export/feynman', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const d = await resp.json();
      $('exportTextarea').value = d.markdown || '';
      $('exportModal').classList.add('show');
    };
    $('exportClose').onclick = () => $('exportModal').classList.remove('show');
    $('exportModal').onclick = e => { if (e.target === $('exportModal')) $('exportModal').classList.remove('show'); };
    $('btnCopyExport').onclick = async () => {
      try { await navigator.clipboard.writeText($('exportTextarea').value); $('btnCopyExport').textContent = '✅ 已复制！'; setTimeout(() => $('btnCopyExport').textContent = '复制全部 Markdown', 1600); }
      catch (e) { $('exportTextarea').select(); document.execCommand('copy'); }
    };

    $('lbClose').onclick = closeLightbox;
    $('lbPrev').onclick = () => showLb(lbIdx - 1);
    $('lbNext').onclick = () => showLb(lbIdx + 1);
    $('lbZoomIn').onclick = lbPZ.zoomIn; $('lbZoomOut').onclick = lbPZ.zoomOut;
    $('lbFit').onclick = lbPZ.fit; $('lbOne').onclick = lbPZ.oneToOne;
    $('lbMarkFuzzy').onclick = () => markLbSlide('fuzzy');
    $('lbMarkDone').onclick = () => markLbSlide('done');

    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && !$('lb').classList.contains('show')) {
        e.preventDefault(); openSearch(); return;
      }
      if ($('searchModal').classList.contains('show')) { if (e.key === 'Escape') $('searchModal').classList.remove('show'); return; }
      if ($('exportModal').classList.contains('show')) { if (e.key === 'Escape') $('exportModal').classList.remove('show'); return; }
      if ($('lb').classList.contains('show')) {
        if (e.key === 'Escape') closeLightbox();
        else if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); showLb(lbIdx + 1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); showLb(lbIdx - 1); }
        else if (e.key === '+' || e.key === '=') lbPZ.zoomIn();
        else if (e.key === '-') lbPZ.zoomOut();
        else if (e.key === '0') lbPZ.fit();
        else if (e.key === '1') markLbSlide('done');
        else if (e.key === '2') markLbSlide('fuzzy');
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

      if (currentView.type === 'daily' && window.Daily408?.handleKey) {
        window.Daily408.handleKey(e);
        return;
      }

      // Keyboard quiz flow in chapter quiz tab, 120+ kernel view & cross-chapter mix view
      const inQuiz = currentView.type === 'kernel' || currentView.type === 'mix' || (currentView.type === 'chapter' && currentView.tab === 'quiz');
      if (inQuiz) {
        const cards = Array.from($('main').querySelectorAll('.q-card'));
        if (!cards.length) return;
        const k = e.key.toLowerCase();
        let cur = cards.findIndex(c => c.classList.contains('kb-focus'));
        if (cur === -1) {
          cur = cards.findIndex(c => !c.querySelector('.q-opt.selected, .q-opt.correct, .q-opt.wrong'));
          if (cur === -1) cur = 0;
        }
        const setCard = idx => {
          const clamped = Math.max(0, Math.min(idx, cards.length - 1));
          cards.forEach(c => c.classList.remove('kb-focus'));
          cards[clamped].classList.add('kb-focus');
          cards[clamped].scrollIntoView({ behavior: 'smooth', block: 'center' });
          return clamped;
        };
        if (k === 'j' || k === 'n') { e.preventDefault(); setCard(cur + 1); return; }
        if (k === 'k' || k === 'p') { e.preventDefault(); setCard(cur - 1); return; }
        if (k === 'x') {
          const targetIdx = setCard(cur);
          const qid = cards[targetIdx]?.dataset.cardQid;
          if (qid) { e.preventDefault(); clearEliminateOpts(qid); cards[targetIdx].querySelectorAll('.q-opt.eliminated').forEach(x => x.classList.remove('eliminated')); }
          return;
        }
        const oi = ({ a: 0, b: 1, c: 2, d: 3, '1': 0, '2': 1, '3': 2, '4': 3 })[k];
        if (oi !== undefined) {
          const targetIdx = setCard(cur);
          const btn = cards[targetIdx]?.querySelector(`.q-opt[data-oi="${oi}"]`);
          if (btn) {
            e.preventDefault();
            if (e.shiftKey) btn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
            else btn.click();
          }
        }
      }
    });
  }

  async function init() {
    bindGlobalEvents();
    const [bsResp, stResp, qResp, faResp] = await Promise.all([
      fetch('/api/bootstrap'), fetch('/api/state'), fetch('/api/questions'), fetch('/api/feynman/archive')
    ]);
    BOOT = await bsResp.json();
    const stData = await stResp.json();
    const qData = await qResp.json();
    try { FEYNMAN_ARCHIVE = await faResp.json(); } catch (e) { FEYNMAN_ARCHIVE = { exists: false, records: [], targets: [] }; }

    state = Object.assign(state, stData.state || {});
    mistakes = Object.assign(mistakes, stData.mistakes || { items: {} });
    ALL_CHAPTERS = BOOT.subjects.flatMap(s => s.chapters);
    CH_MAP = Object.fromEntries(ALL_CHAPTERS.map(c => [c.id, c]));
    QUESTIONS = qData.questions || [];
    Q_MAP = Object.fromEntries(QUESTIONS.map(q => [q.id, q]));

    // Populate book selector
    $('bdBookSel').innerHTML = Object.values(BOOT.books).map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');

    applyTheme();
    buildSearchIndex();
    updateTopBadges();
    if (window.Daily408) {
      await window.Daily408.init({
        esc, todayStr, ERR_TYPES, diffTagHtml, renderQuestionCard, recordMistake,
        upsertSrs, persist, renderSidebar, loadBookPage, openChapter, openView,
        copyFeynmanRescue, toggleGuess, toggleEliminateOpt, clearEliminateOpts,
        recordTelemetry, startQuestionTimers, fmtSec,
        refreshFeynmanArchive: async () => {
          try { const r = await fetch('/api/feynman/archive', { cache: 'no-store' }); FEYNMAN_ARCHIVE = await r.json(); } catch (e) {}
        },
        getState: () => state,
        getMistakes: () => mistakes,
        getQMap: () => Q_MAP,
        getChMap: () => CH_MAP,
        getDueSrs,
        getQuizAnswers: () => quizAnswers,
      });
      openView('daily');
    } else {
      openView('home');
    }
  }

  init().catch(err => {
    $('main').innerHTML = `<div class="empty" style="color:var(--err)">工作站初始化失败：${esc(err.message)}</div>`;
  });
})();
