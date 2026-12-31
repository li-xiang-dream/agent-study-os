/* 408 Local Review Workstation — Foolproof Daily Study Console */
(function () {
  let ctx = null;
  let plan = null;
  let revealed = {};
  let scratch = {};
  let showPreview = false;
  let saveTimer = null;
  let kbIdx = 0;
  let lastMain = null;

  function parseYmd(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    return m ? new Date(+m[1], +m[2] - 1, +m[3]) : new Date();
  }
  function fmtYmd(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  function renderStreakHtml(allDone) {
    const anchor = parseYmd(plan.date || ctx.todayStr());
    const anchorStr = fmtYmd(anchor);
    const doneSet = new Set((plan.history || []).map(h => h.date).filter(Boolean));
    if (allDone) doneSet.add(anchorStr);

    // 7-day dot matrix ending at anchor
    const dots = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - i);
      const ds = fmtYmd(d);
      const isToday = i === 0;
      const isDone = doneSet.has(ds);
      const cls = isDone ? 'done' : (isToday ? 'today' : 'idle');
      const tip = `${ds.slice(5)} · ${isDone ? '已清零 ✅' : (isToday ? '进行中 🎯' : '未打卡/休息')}`;
      dots.push(`<span class="streak-dot ${cls}" title="${tip}"></span>`);
    }

    // Consecutive streak ending at anchor (or anchor-1 if today not finished yet)
    let streak = 0;
    const startOffset = doneSet.has(anchorStr) ? 0 : 1;
    for (let i = startOffset; i < 60; i++) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - i);
      if (doneSet.has(fmtYmd(d))) streak++;
      else break;
    }
    const label = streak > 0 ? `🔥 连续清零 ${streak} 天` : (allDone ? '🔥 连续清零 1 天' : '🎯 今晚开启连击');
    return `
      <div class="streak-pill" title="最近 7 天学习台清零记录（鼠标悬停圆点看日期）">
        <span class="streak-lbl">${label}</span>
        <span class="streak-dots">${dots.join('')}</span>
      </div>`;
  }

  function normPlan(raw) {
    const p = Object.assign({
      version: 1,
      date: '',
      title: '暂无今日学习任务',
      focus: '把今日学习进度发给 AI，AI 会自动把今晚必查概念与指定题单写入本页。',
      aiNote: '',
      estMinutes: 25,
      reviews: [],
      questionIds: [],
      questionAnswers: {},
      extraTasks: [],
      userNote: '',
      completedAt: null,
      history: [],
    }, raw || {});
    if (!Array.isArray(p.reviews)) p.reviews = [];
    if (!Array.isArray(p.questionIds)) p.questionIds = [];
    if (!p.questionAnswers || typeof p.questionAnswers !== 'object') p.questionAnswers = {};
    if (!Array.isArray(p.extraTasks)) p.extraTasks = [];
    if (!Array.isArray(p.history)) p.history = [];
    return p;
  }

  function syncAnswersToApp() {
    if (!ctx || !plan) return;
    const qa = ctx.getQuizAnswers();
    Object.entries(plan.questionAnswers || {}).forEach(([qid, ans]) => {
      qa[qid] = ans;
    });
  }

  function persistDaily(immediate = false) {
    if (!plan) return;
    const badge = document.getElementById('saveBadge');
    if (badge) { badge.textContent = '● 保存中...'; badge.classList.add('saving'); }
    clearTimeout(saveTimer);
    const run = async () => {
      try {
        await fetch('/api/daily', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ plan }),
        });
        if (badge) { badge.textContent = '● 已落盘'; badge.classList.remove('saving'); }
      } catch (e) {
        if (badge) badge.textContent = '⚠ 保存失败';
      }
    };
    if (immediate) run();
    else saveTimer = setTimeout(run, 220);
  }

  async function fetchDaily() {
    const resp = await fetch('/api/daily', { cache: 'no-store' });
    const data = await resp.json();
    plan = normPlan(data.plan);
    syncAnswersToApp();
    return plan;
  }

  function getStats() {
    if (!plan) return { total: 0, done: 0, remaining: 0, revDone: 0, revFuzzy: 0, qDone: 0, qRight: 0, extDone: 0 };
    const qMap = ctx ? ctx.getQMap() : {};
    const validQIds = plan.questionIds.filter(id => qMap[id]);
    const revDone = plan.reviews.filter(r => r.status === 'done' || r.status === 'fuzzy').length;
    const revFuzzy = plan.reviews.filter(r => r.status === 'fuzzy').length;
    const qDone = validQIds.filter(id => plan.questionAnswers[id] !== undefined).length;
    const qRight = validQIds.filter(id => plan.questionAnswers[id] === qMap[id].ans).length;
    const extDone = plan.extraTasks.filter(t => t.done).length;
    const total = plan.reviews.length + validQIds.length + plan.extraTasks.length;
    const done = revDone + qDone + extDone;
    return { total, done, remaining: Math.max(0, total - done), revDone, revFuzzy, qTotal: validQIds.length, qDone, qRight, extDone };
  }

  function buildReportMarkdown() {
    const qMap = ctx.getQMap();
    const mistakes = ctx.getMistakes();
    const st = getStats();
    const dStr = plan.date || ctx.todayStr();
    const mmdd = dStr.length >= 10 ? dStr.slice(5, 10) : dStr;
    const validQs = plan.questionIds.map(id => qMap[id]).filter(Boolean);
    const rate = st.qDone ? Math.round(st.qRight / st.qDone * 100) : 0;
    const okRevs = plan.reviews.filter(r => r.status === 'done');
    const fzRevs = plan.reviews.filter(r => r.status === 'fuzzy');
    const pdRevs = plan.reviews.filter(r => !r.status || r.status === 'pending');

    const lines = [
      `打卡 ${mmdd} 蓝 | 英语： | 数学： | 408：工作台完成 ${st.done}/${st.total}（概念秒过${okRevs.length}/模糊${fzRevs.length}，题单${st.qRight}/${st.qDone}） | 备注：${(plan.userNote || '').trim() || '顺'}`,
      ``,
      `### 📋 408 工作台明细（${dStr} · ${plan.title}）`,
      `- **Step 1 概念抽查**：秒过 ${okRevs.length} / 模糊 ${fzRevs.length}${pdRevs.length ? ` / 未做 ${pdRevs.length}` : ''}`,
    ];

    if (fzRevs.length) {
      lines.push(`  - ⚠️ 模糊点（已入艾宾浩斯）：${fzRevs.map(r => `[${r.chId}] ${r.title}${r.fuzzyNote ? `（卡点：${r.fuzzyNote}）` : ''}`).join('；')}`);
    }

    lines.push(`- **Step 2 指定题单**：已做 ${st.qDone}/${validQs.length}，正确 ${st.qRight} 题（正确率 ${rate}%）`);
    const wrongQs = validQs.filter(q => plan.questionAnswers[q.id] !== undefined && plan.questionAnswers[q.id] !== q.ans);
    const guessedQs = validQs.filter(q => plan.questionAnswers[q.id] === q.ans && ctx.getState().guessedQuestions?.[q.id]);
    if (wrongQs.length) {
      wrongQs.forEach(q => {
        const m = mistakes.items[q.id];
        const et = m?.errType || q.defaultErr || '未归类';
        const chosen = 'ABCD'[plan.questionAnswers[q.id]];
        const right = 'ABCD'[q.ans];
        lines.push(`  - ❌ \`${q.id}\`（${q.ch} ${q.sec} · 选 ${chosen}/答 ${right} · 错因：${et}）：${q.stem.slice(0, 46)}...`);
      });
    } else if (st.qDone > 0) {
      lines.push(`  - 🎯 今晚已做题全对！`);
    }
    if (guessedQs.length) {
      lines.push(`  - 🤔 蒙对/不确定（已入 FSRS 队列）：${guessedQs.map(q => `\`${q.id}\`(${q.ch} ${q.sec})`).join('、')}`);
    }
    const tele = ctx.getState().qTelemetry || {};
    const slowOk = validQs.filter(q => plan.questionAnswers[q.id] === q.ans && tele[q.id]?.quad === 'slow-ok');
    const fastErr = validQs.filter(q => plan.questionAnswers[q.id] !== undefined && plan.questionAnswers[q.id] !== q.ans && tele[q.id]?.quad === 'fast-err');
    if (slowOk.length) {
      lines.push(`  - 🐢 慢但对（需提速防考场超时）：${slowOk.map(q => `\`${q.id}\`(${ctx.fmtSec(tele[q.id].sec)})`).join('、')}`);
    }
    if (fastErr.length) {
      lines.push(`  - ⚡ 快且错（审题冲动坑）：${fastErr.map(q => `\`${q.id}\`(${ctx.fmtSec(tele[q.id].sec)})`).join('、')}`);
    }

    if (plan.extraTasks.length) {
      const doneT = plan.extraTasks.filter(t => t.done).length;
      lines.push(`- **Step 3 附加动作**：完成 ${doneT}/${plan.extraTasks.length}`);
    }

    return lines.join('\n');
  }

  function render(main) {
    lastMain = main;
    if (!plan) {
      main.innerHTML = `<div class="empty">正在加载今日学习台...</div>`;
      return;
    }
    const esc = ctx.esc;
    const chMap = ctx.getChMap();
    const qMap = ctx.getQMap();
    const dueSrs = ctx.getDueSrs();
    const st = getStats();
    const pct = st.total ? Math.round(st.done / st.total * 100) : 0;
    const allDone = st.total > 0 && st.done === st.total;
    const validQs = plan.questionIds.map(id => qMap[id]).filter(Boolean);
    const totalKbItems = plan.reviews.length + validQs.length;
    if (totalKbItems > 0) kbIdx = Math.max(0, Math.min(kbIdx, totalKbItems - 1));
    else kbIdx = 0;

    function renderRevAnswerHtml(raw) {
      const text = String(raw || '');
      const marker = '📘 经典教材拓展';
      const idx = text.indexOf(marker);
      if (idx === -1) {
        return `<div class="rev-ans"><b>💡 王道考纲标准答案：</b><div style="margin-top:5px;white-space:pre-wrap">${esc(text)}</div></div>`;
      }
      const mainPart = text.slice(0, idx).trim();
      const extPart = text.slice(idx).trim();
      const colonIdx = extPart.indexOf('：');
      const extHead = colonIdx > 0 ? extPart.slice(0, colonIdx + 1) : marker + '：';
      const extBody = colonIdx > 0 ? extPart.slice(colonIdx + 1).trim() : extPart.slice(marker.length).trim();
      return `
        <div class="rev-ans">
          <b>💡 王道考纲标准答案：</b>
          <div style="margin-top:5px;white-space:pre-wrap">${esc(mainPart)}</div>
          <div class="rev-ext"><b>${esc(extHead)}</b> ${esc(extBody)}</div>
        </div>`;
    }

    main.innerHTML = `<div class="daily-shell">
      <div class="daily-hero ${allDone ? 'all-done' : ''}">
        <div class="daily-hero-top">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <span class="tag-chip tag-co">🎯 傻瓜式学习台</span>
            <span class="tag-chip tag-ok">${esc(plan.date || ctx.todayStr())}</span>
            <span class="tag-chip tag-hot">⏱ 预计 ${plan.estMinutes || 25} 分钟</span>
            ${renderStreakHtml(allDone)}
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">
            <button class="icon-btn" id="btnDailyRefresh" title="AI 更新完今日任务后点此立刻同步，无需重启工作台">🔄 刷新今日任务</button>
            <button class="icon-btn" id="btnDailyGoHome">🏠 全章总览</button>
          </div>
        </div>
        <h1>${esc(plan.title)}</h1>
        ${plan.focus ? `<div class="daily-focus">${esc(plan.focus)}</div>` : ''}
        ${plan.aiNote ? `<div class="daily-ai-note"><b>🤖 AI 今晚安排：</b>${esc(plan.aiNote)}</div>` : ''}
        <div class="daily-prog-wrap">
          <div class="daily-prog-meta">
            <b>今晚总进度：${st.done} / ${st.total} 项（${pct}%）</b>
            <span>概念 ${st.revDone}/${plan.reviews.length} · 刷题 ${st.qDone}/${validQs.length}${st.qDone ? `（对 ${st.qRight}）` : ''} · 附加 ${st.extDone}/${plan.extraTasks.length}</span>
          </div>
          <div class="daily-prog-bar"><i style="width:${pct}%"></i></div>
        </div>
        ${allDone ? `<div class="daily-done-banner">🎉 今晚任务全部清零！点下方「📋 复制今晚战报」贴回聊天框，就能安心收工休息！</div>` : ''}
        <div class="kb-hint-bar">
          <span>⌨️ 纯键盘流：</span>
          <kbd>J</kbd>/<kbd>N</kbd> 下一项 · <kbd>K</kbd>/<kbd>P</kbd> 上一项 · <kbd>Space</kbd> 展开概念 · <kbd>1</kbd>/<kbd>2</kbd> 秒过/模糊 · <kbd>A–D</kbd> 选答案 · <kbd>右键 / Shift+A–D</kbd> 划线排除（<kbd>X</kbd> 清除）
        </div>
      </div>

      <!-- STEP 1 -->
      <section class="daily-step">
        <div class="daily-step-head">
          <span class="step-badge">STEP 1</span>
          <h2>今晚必查概念（先想再看 · 主动提取）</h2>
          <span class="step-meta">已完成 ${st.revDone} / ${plan.reviews.length}${st.revFuzzy ? `（含 ${st.revFuzzy} 模糊）` : ''}</span>
        </div>
        ${plan.reviews.length ? plan.reviews.map((r, idx) => {
          const ch = chMap[r.chId];
          const isOpen = !!revealed[r.id] || r.status === 'done' || r.status === 'fuzzy';
          const statusCls = r.status === 'done' ? 'rev-done' : r.status === 'fuzzy' ? 'rev-fuzzy' : '';
          return `
            <div class="rev-card ${statusCls} ${kbIdx === idx ? 'kb-focus' : ''}" data-kb-idx="${idx}">
              <div class="rev-head">
                <span class="tag-chip tag-co">概念 ${idx + 1}</span>
                ${r.tag ? `<span class="tag-chip tag-hot">${esc(r.tag)}</span>` : ''}
                ${ch ? `<span class="tag-chip tag-${ch.sub}">${esc(ch.subShort + ' ' + ch.title)}</span>` : ''}
                <b class="rev-title">${esc(r.title)}</b>
                <span style="flex:1"></span>
                ${r.status === 'done' ? '<span class="tag-chip tag-ok">✅ 已秒过</span>' : r.status === 'fuzzy' ? '<span class="tag-chip tag-err">⚠️ 已入复习队列</span>' : '<span class="tag-chip">待抽查</span>'}
              </div>
              <div class="rev-prompt"><b>❓ 自测提问：</b>${esc(r.prompt)}</div>
              <textarea class="rev-scratch" data-scratch="${esc(r.id)}" rows="2" placeholder="（可选白板）凭记忆敲下公式或关键词；也可以心里默念完直接点展开核对...">${esc(scratch[r.id] || '')}</textarea>
              <div class="rev-actions">
                <button class="icon-btn ${isOpen ? 'on' : 'primary'}" data-rev-toggle="${esc(r.id)}">${isOpen ? '🙈 收起答案' : '👀 展开核对答案'}</button>
                ${r.wdBook && r.wdPage ? `<button class="pz-btn" data-d-book="${esc(r.wdBook)}" data-d-page="${r.wdPage}">📖 王道 P${r.wdPage}</button>` : ''}
                ${r.clBook && r.clPage ? `<button class="pz-btn" data-d-book="${esc(r.clBook)}" data-d-page="${r.clPage}">📘 经典 P${r.clPage}</button>` : ''}
                ${ch ? `<button class="pz-btn" data-d-ch="${esc(ch.id)}">🗺 查该章导图</button>` : ''}
                <button class="pz-btn" data-d-feynman="${idx}" title="复制单点费曼急救提示词，直接发给手机 Gemini 语音开讲">🎙️ 费曼急救</button>
                <span style="flex:1"></span>
                <button class="icon-btn ${r.status === 'done' ? 'rev-btn-ok' : ''}" data-rev-mark="${esc(r.id)}" data-val="done">✅ 秒过</button>
                <button class="icon-btn ${r.status === 'fuzzy' ? 'rev-btn-fz' : ''}" data-rev-mark="${esc(r.id)}" data-val="fuzzy">⚠️ 模糊（入复习队列）</button>
              </div>
              ${r.status === 'fuzzy' ? `
                <div class="fuzzy-note-row">
                  <span>🧪 1 句卡点 / 反例（汇入周日费曼）：</span>
                  <input data-rev-fnote="${esc(r.id)}" value="${esc(r.fuzzyNote || '')}" placeholder="例：为什么多核下关中断失效？或我老把哪两个条件搞混...">
                </div>` : ''}
              ${isOpen ? renderRevAnswerHtml(r.answer) : ''}
            </div>`;
        }).join('') : `<div class="empty">今日暂无指定必查概念。</div>`}
        ${dueSrs.length ? `
          <div class="daily-srs-strip">
            <span>📅 艾宾浩斯队列另有 <b>${dueSrs.length}</b> 项今日到期复查</span>
            <button class="icon-btn" id="btnDailyOpenSrs">去清理到期队列 →</button>
          </div>` : ''}
      </section>

      <!-- STEP 2 -->
      <section class="daily-step">
        <div class="daily-step-head">
          <span class="step-badge">STEP 2</span>
          <h2>今晚指定题单（⚡ 逐题即时核对）</h2>
          <span class="step-meta">已答 ${st.qDone}/${validQs.length}${st.qDone ? ` · 正确 ${st.qRight} 题（${Math.round(st.qRight / st.qDone * 100)}%）` : ''}</span>
          <span style="flex:1"></span>
          ${st.qDone > 0 ? `<button class="icon-btn" id="btnDailyResetQ">清空本题单重做</button>` : ''}
        </div>
        <div id="dailyQuizMount">
          ${validQs.length ? validQs.map((q, idx) => {
            const ch = chMap[q.ch];
            const answered = plan.questionAnswers[q.id] !== undefined;
            return ctx.renderQuestionCard(q, idx, answered, ch?.wdBook || 'wd_co', ch?.classicBook || 'classic_co', true, { chosen: plan.questionAnswers[q.id] });
          }).join('') : `<div class="empty">今日暂无指定刷题任务。</div>`}
        </div>
      </section>

      <!-- STEP 3 -->
      <section class="daily-step">
        <div class="daily-step-head">
          <span class="step-badge">STEP 3</span>
          <h2>收工 & 一键回传战报（联动明晚任务）</h2>
        </div>
        ${plan.extraTasks.length ? `
          <div class="daily-extra-list">
            ${plan.extraTasks.map(t => `
              <label class="daily-extra-item ${t.done ? 'done' : ''}">
                <input type="checkbox" data-ext-id="${esc(t.id)}" ${t.done ? 'checked' : ''}>
                <span>${esc(t.text)}</span>
              </label>`).join('')}
          </div>` : ''}
        <div class="daily-note-box">
          <label for="dailyUserNote"><b>💬 顺带向 AI 汇报今日学习进度 / 卡点（可选，会自动写入战报）：</b></label>
          <textarea id="dailyUserNote" rows="3" placeholder="例如：今天把计组 2.2 习题补完到 35/35，开始看 2.3 浮点；IEEE 754 规格化/非规格化那块有点晕...">${esc(plan.userNote || '')}</textarea>
        </div>
        <div class="daily-report-bar">
          <button class="icon-btn primary daily-copy-btn" id="btnDailyCopyReport">📋 一键复制今晚战报（发给 AI 排明晚任务）</button>
          <button class="icon-btn" id="btnDailyPreview">${showPreview ? '隐藏战报预览' : '👀 预览战报文本'}</button>
          <span class="daily-copy-msg" id="dailyCopyMsg"></span>
        </div>
        ${showPreview ? `<textarea class="export-ta" style="min-height:210px;margin-top:10px" readonly>${esc(buildReportMarkdown())}</textarea>` : ''}
      </section>

      ${plan.history.length ? `
        <section class="daily-step">
          <div class="daily-step-head">
            <span class="step-badge" style="background:var(--surface2);color:var(--text2)">历史</span>
            <h2>最近打卡归档（共 ${plan.history.length} 天）</h2>
          </div>
          <div class="daily-hist-list">
            ${plan.history.slice(-7).reverse().map(h => `
              <div class="daily-hist-item">
                <b>${esc(h.date)}</b>
                <span>${esc(h.title || '')}</span>
                <span class="tag-chip tag-ok">${esc(h.summary || '已完成')}</span>
              </div>`).join('')}
          </div>
        </section>` : ''}
    </div>`;

    // Bind Header actions
    document.getElementById('btnDailyRefresh').onclick = async () => {
      const btn = document.getElementById('btnDailyRefresh');
      btn.textContent = '🔄 同步中...';
      await Promise.all([fetchDaily(), ctx.refreshFeynmanArchive ? ctx.refreshFeynmanArchive() : Promise.resolve()]);
      ctx.renderSidebar();
      render(main);
    };
    document.getElementById('btnDailyGoHome').onclick = () => ctx.openView('home');
    const srsBtn = document.getElementById('btnDailyOpenSrs');
    if (srsBtn) srsBtn.onclick = () => ctx.openView('srs');

    // Bind Step 1 actions
    main.querySelectorAll('[data-scratch]').forEach(ta => {
      ta.addEventListener('input', e => { scratch[ta.dataset.scratch] = e.target.value; });
    });
    main.querySelectorAll('[data-rev-toggle]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.revToggle;
        revealed[id] = !revealed[id];
        render(main);
      };
    });
    main.querySelectorAll('[data-d-book]').forEach(b => {
      b.onclick = () => ctx.loadBookPage(b.dataset.dBook, { printed: parseInt(b.dataset.dPage, 10) });
    });
    main.querySelectorAll('[data-d-ch]').forEach(b => {
      b.onclick = () => ctx.openChapter(b.dataset.dCh, 'mindmap');
    });
    main.querySelectorAll('[data-d-feynman]').forEach(b => {
      b.onclick = () => {
        const r = plan.reviews[parseInt(b.dataset.dFeynman, 10)];
        if (!r) return;
        const ch = chMap[r.chId];
        ctx.copyFeynmanRescue({
          title: r.title,
          sub: ch ? `${ch.subShort} ${ch.title}` : r.chId,
          wdPage: r.wdPage,
          clPage: r.clPage,
          anchor: String(r.answer || '').split('📘 经典教材拓展')[0].trim(),
          note: r.fuzzyNote || scratch[r.id] || '',
        });
      };
    });
    main.querySelectorAll('[data-rev-fnote]').forEach(inp => {
      inp.addEventListener('input', e => {
        const item = plan.reviews.find(r => r.id === inp.dataset.revFnote);
        if (item) { item.fuzzyNote = e.target.value; persistDaily(); }
      });
    });
    main.querySelectorAll('[data-rev-mark]').forEach(b => {
      b.onclick = () => {
        const id = b.dataset.revMark, val = b.dataset.val;
        const item = plan.reviews.find(r => r.id === id);
        if (!item) return;
        item.status = item.status === val ? 'pending' : val;
        revealed[id] = true;
        if (item.status === 'fuzzy') {
          ctx.upsertSrs('daily:' + item.id, {
            type: 'node',
            chId: item.chId || 'co-1',
            wdPage: item.wdPage || null,
            label: `[每日抽查模糊] ${item.title}`,
            detail: `${item.prompt}\n\n标准答案：${item.answer}`,
          }, true);
          ctx.persist();
        }
        persistDaily();
        ctx.renderSidebar();
        render(main);
      };
    });

    // Tag question cards for keyboard focus & click-to-focus
    const qMount = document.getElementById('dailyQuizMount');
    const revLen = plan.reviews.length;
    qMount.querySelectorAll('.q-card').forEach((card, i) => {
      const gIdx = revLen + i;
      card.dataset.kbIdx = String(gIdx);
      if (kbIdx === gIdx) card.classList.add('kb-focus');
    });
    main.querySelectorAll('[data-kb-idx]').forEach(el => {
      el.addEventListener('mousedown', () => {
        const nextIdx = parseInt(el.dataset.kbIdx, 10);
        if (!Number.isNaN(nextIdx) && nextIdx !== kbIdx) {
          kbIdx = nextIdx;
          main.querySelectorAll('.kb-focus').forEach(x => x.classList.remove('kb-focus'));
          el.classList.add('kb-focus');
        }
      });
    });

    // Bind Step 2 quiz actions (instant check + S1 strike-through + S2 silent telemetry!)
    ctx.startQuestionTimers(plan.questionIds);
    qMount.querySelectorAll('.q-opt').forEach(btn => {
      btn.onclick = () => {
        const qid = btn.dataset.qid;
        if (plan.questionAnswers[qid] !== undefined) return;
        const oi = parseInt(btn.dataset.oi, 10);
        plan.questionAnswers[qid] = oi;
        ctx.getQuizAnswers()[qid] = oi;
        const q = qMap[qid];
        if (q) {
          ctx.recordTelemetry(q, oi === q.ans);
          if (oi !== q.ans) ctx.recordMistake(q, q.defaultErr);
          ctx.persist();
        }
        persistDaily();
        ctx.renderSidebar();
        render(main);
      };
      btn.oncontextmenu = e => {
        e.preventDefault();
        const qid = btn.dataset.qid;
        if (plan.questionAnswers[qid] !== undefined) return;
        ctx.toggleEliminateOpt(qid, parseInt(btn.dataset.oi, 10));
        render(main);
      };
    });
    qMount.querySelectorAll('[data-open-book]').forEach(btn => {
      btn.onclick = () => ctx.loadBookPage(btn.dataset.openBook, { printed: parseInt(btn.dataset.openPage, 10) });
    });
    qMount.querySelectorAll('[data-set-err]').forEach(btn => {
      btn.onclick = () => {
        const qid = btn.dataset.qid, et = btn.dataset.setErr;
        const ms = ctx.getMistakes();
        if (!ms.items[qid]) ctx.recordMistake(qMap[qid], et);
        else ms.items[qid].errType = et;
        ctx.persist();
        render(main);
      };
    });
    qMount.querySelectorAll('[data-guess-q]').forEach(btn => {
      btn.onclick = () => {
        ctx.toggleGuess(qMap[btn.dataset.guessQ]);
        render(main);
      };
    });
    qMount.querySelectorAll('[data-q-feynman]').forEach(btn => {
      btn.onclick = () => {
        const q = qMap[btn.dataset.qFeynman];
        if (!q) return;
        const ch = chMap[q.ch];
        const ms = ctx.getMistakes().items[q.id];
        ctx.copyFeynmanRescue({
          title: `[${q.sec}] ${q.stem.slice(0, 64)}`,
          sub: ch ? `${ch.subShort} ${ch.title}` : q.ch,
          wdPage: q.wdPage,
          clPage: q.clPage,
          anchor: `正确答案：${'ABCD'[q.ans]}. ${q.options[q.ans]}。${q.exp}`,
          note: ms?.userNote || (ctx.getState().guessedQuestions?.[q.id] ? '这题是蒙对的，逻辑不稳' : ''),
        });
      };
    });
    const resetQBtn = document.getElementById('btnDailyResetQ');
    if (resetQBtn) {
      resetQBtn.onclick = () => {
        const qa = ctx.getQuizAnswers();
        plan.questionIds.forEach(id => { delete plan.questionAnswers[id]; delete qa[id]; });
        persistDaily();
        ctx.renderSidebar();
        render(main);
      };
    }

    // Bind Step 3 extra tasks & report copy
    main.querySelectorAll('[data-ext-id]').forEach(cb => {
      cb.onchange = () => {
        const t = plan.extraTasks.find(x => x.id === cb.dataset.extId);
        if (t) t.done = cb.checked;
        persistDaily();
        ctx.renderSidebar();
        render(main);
      };
    });
    document.getElementById('dailyUserNote').addEventListener('input', e => {
      plan.userNote = e.target.value;
      persistDaily();
    });
    document.getElementById('btnDailyPreview').onclick = () => {
      showPreview = !showPreview;
      render(main);
    };
    document.getElementById('btnDailyCopyReport').onclick = async () => {
      const md = buildReportMarkdown();
      plan.completedAt = new Date().toISOString();
      persistDaily(true);
      let ok = false;
      try {
        await navigator.clipboard.writeText(md);
        ok = true;
      } catch (e) {
        const ta = document.createElement('textarea');
        ta.value = md;
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      }
      const msg = document.getElementById('dailyCopyMsg');
      if (msg) msg.textContent = ok ? '✅ 战报已复制！直接回聊天框 Ctrl+V 发给 AI 即可。' : '⚠ 复制受限，请点「预览战报文本」手动复制。';
      if (!ok && !showPreview) { showPreview = true; render(main); }
    };
  }

  function focusKbCard(newIdx) {
    if (!lastMain || !plan) return;
    const qMap = ctx.getQMap();
    const total = plan.reviews.length + plan.questionIds.filter(id => qMap[id]).length;
    if (!total) return;
    kbIdx = Math.max(0, Math.min(newIdx, total - 1));
    lastMain.querySelectorAll('.kb-focus').forEach(el => el.classList.remove('kb-focus'));
    const target = lastMain.querySelector(`[data-kb-idx="${kbIdx}"]`);
    if (target) {
      target.classList.add('kb-focus');
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }

  function handleKey(e) {
    if (!plan || !lastMain) return;
    const k = e.key.toLowerCase();
    const qMap = ctx.getQMap();
    const validQs = plan.questionIds.filter(id => qMap[id]);
    const revLen = plan.reviews.length;
    const total = revLen + validQs.length;
    if (!total) return;

    if (k === 'j' || k === 'n') { e.preventDefault(); focusKbCard(kbIdx + 1); return; }
    if (k === 'k' || k === 'p') { e.preventDefault(); focusKbCard(kbIdx - 1); return; }

    if (kbIdx < revLen) {
      const r = plan.reviews[kbIdx];
      if (!r) return;
      if (e.key === ' ') {
        e.preventDefault();
        revealed[r.id] = !revealed[r.id];
        render(lastMain);
        focusKbCard(kbIdx);
        return;
      }
      if (k === '1' || k === '2') {
        e.preventDefault();
        const btn = lastMain.querySelector(`[data-rev-mark="${CSS.escape(r.id)}"][data-val="${k === '1' ? 'done' : 'fuzzy'}"]`);
        if (btn) {
          btn.click();
          if (kbIdx + 1 < total) setTimeout(() => focusKbCard(kbIdx + 1), 60);
        }
      }
    } else {
      if (k === 'x') {
        const card = lastMain.querySelector(`[data-kb-idx="${kbIdx}"]`);
        const qid = card?.dataset.cardQid;
        if (qid) { e.preventDefault(); ctx.clearEliminateOpts(qid); render(lastMain); setTimeout(() => focusKbCard(kbIdx), 30); }
        return;
      }
      const optIdx = ({ a: 0, b: 1, c: 2, d: 3, '1': 0, '2': 1, '3': 2, '4': 3 })[k];
      if (optIdx !== undefined) {
        const card = lastMain.querySelector(`[data-kb-idx="${kbIdx}"]`);
        const optBtn = card?.querySelector(`.q-opt[data-oi="${optIdx}"]`);
        if (optBtn) {
          e.preventDefault();
          if (e.shiftKey) optBtn.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
          else optBtn.click();
          setTimeout(() => focusKbCard(kbIdx), 40);
        }
      }
    }
  }

  window.Daily408 = {
    async init(bridge) {
      ctx = bridge;
      await fetchDaily();
    },
    render,
    refresh: fetchDaily,
    getStats,
    handleKey,
  };
})();
