---
name: feynman-sync
description: >-
  Two-way workflow between local Agent and mobile/web Gemini for 考研 11408
  Feynman review: (1) summarize the user's weekly study from daily check-in logs
  and subject progress files, extract 408 textbook definition anchors from local
  王道 / classic textbooks, and output a ready-to-paste「周日全周学习总结 &
  费曼交接包」supporting both Q&A grilling (Mode A) and user-led free teaching
  (Mode B); (2) archive and deduplicate pasted「费曼复盘卡」and「本周一轮秒过（A档）」
  summaries into local 高数 and 408 concept archives. Use whenever the user asks
  for a weekly study summary / Feynman review list or pastes Feynman review cards.
---

# Feynman Two-Way Sync (`feynman-sync`)

Low-token bridge between your local Agent (daily check-in logs, progress files,
local 408 textbook corpus, concept archives) and mobile/web Gemini
(`kaoyan-feynman-reviewer`, high-turn voice Feynman review).

> **Setup note**: Replace `<WORKSPACE>` below with the absolute path to your
> local study workspace root before enabling this skill.

## Canonical Vault Paths

- **全局总控（总纲 / 宏观进度 / 每日打卡）**：
  - 总纲与背景：`<WORKSPACE>/考研规划/考研目标与计划.md`
  - 全科大致进度总表：`<WORKSPACE>/考研规划/全科学习进度总表.md`
  - 每日汇报 / 打卡台账：`<WORKSPACE>/考研规划/03-每日打卡与督促台账.md`
- **高数**：
  - Progress & errors: `<WORKSPACE>/高数/作业/每日六题/状态与进度.md`、`<WORKSPACE>/高数/作业/每日六题/错题本.md`
  - Concept archive: `<WORKSPACE>/高数/概念档案.md`
    - Columns: `| 概念 | 日期 | 我的解释 | 卡点 | 反例 | 掌握度 | 复查 |`
- **408**：
  - Progress & errors: `<WORKSPACE>/408/状态与进度.md`
  - Concept archive: `<WORKSPACE>/408/概念档案.md`
    - Columns: `| 分科 | 概念 | 日期 | 我的解释 | 卡点 | 反例 / 纠偏 | 掌握度 | 复查 |`
    - Valid `分科`: `计组` / `OS` / `数据结构` / `计网`
  - Subject deferred debts (read matching active subject):
    `<WORKSPACE>/408/<科目>/复习/第XX章-欠账清单.md`
  - **408 本地复习工作站实测数据**（`<WORKSPACE>/408/_review_data/`）：
    - `daily_plan.json`（每日学习台概念抽查的 `fuzzy` 项、当周打卡 `history`）
    - `state.json`（导图标橙 `nodeStatus == "fuzzy"` 与 `srs` 到期项）
    - `mistakes.json`（按四类错因归档的未消灭错题 `resolved == false`）
- **408 本地教科书 OCR 文本库**（`<WORKSPACE>/教材/工具/页文本/`）：
  - 计组：王道《计算机组成原理》+ 袁春风《计算机组成与系统结构》
  - OS：王道《操作系统》+ 汤小丹《操作系统》
  - 数据结构：王道《数据结构》+ 严蔚敏《数据结构（C语言版）》
  - 计网：王道《计算机网络》+ 谢希仁《计算机网络》

---

## Mode 1: Generate「周日全周学习总结 & 费曼交接包」(Before Gemini Session)

Trigger: user asks for weekly study summary / Sunday Feynman pack (e.g.
"总结本周学习并出费曼清单", "出周日全周复盘包", "出本周费曼考题清单").

1. **Gather this week's actual study footprint**:
   - Read `<WORKSPACE>/考研规划/全科学习进度总表.md` and
     `<WORKSPACE>/考研规划/03-每日打卡与督促台账.md` (Section III daily
     check-in log for the past 7 days: 数学执行 / 408 执行 / 卡点备注).
   - Read `<WORKSPACE>/高数/作业/每日六题/状态与进度.md`, `<WORKSPACE>/高数/概念档案.md`,
     `<WORKSPACE>/408/状态与进度.md`, `<WORKSPACE>/408/概念档案.md`.
   - Read the active 408 subject's current chapter `欠账清单.md` if present.
   - Read `<WORKSPACE>/408/_review_data/{daily_plan.json, state.json, mistakes.json}`
     (if present): pull this week's `fuzzy` nodes/reviews and unresolved mistakes
     into Section III/IV as priority Feynman grilling targets (still excluding
     deferred `欠账清单` items).
   - If daily check-in entries for the current week are sparse/incomplete, note
     what is recorded and ask 1 short confirmation only if truly blank; otherwise
     proceed directly from recorded state + any chapters the user stated.

2. **Extract 408 textbook anchors (408 MUST check textbooks; 高数 does NOT)**:
   - **408**：For every 408 chapter/section studied this week, use L1/L2 lookup on
     `<WORKSPACE>/教材/工具/页文本/<对应王道书名>/` (and cross-check the paired
     classic textbook when 王道 skips underlying principles or definitions differ).
     - Follow the 3-layer rule: if an anchor involves exact bit-widths, address
       bit splits, state tables, or formulas where OCR might misread symbols,
       verify via L3 `render_pages.py` on the PDF before quoting.
     - Distill each 408 knowledge point into **1–2 crisp lines of 王道
       教科书口径锚点** (exact definition, key distinction/pair, exam trap, and
       书页码 from `_index.jsonl` `printed` field). Never dump long textbook paragraphs.
   - **高数**：Definitions/theorems are standard and universal — do NOT waste
     tokens quoting textbook pages. Summarize only the chapters/sub-topics
     studied this week, recent error patterns from `状态与进度.md`, and locked
     unlearned tools.

3. **Output a single copy-pasteable code block「周日全周学习总结 & 费曼交接包」**:
   - Cover **all core concepts learned this week** (typically 6–12 items across
     高数 and 408, plus due `B`/`C` review items).
   - Support both Gemini Mode A (AI asks 1 by 1) and Mode B (no questions; user
     teaches every item in order and asks Gemini to review after each one):
     ```text
     【周日全周学习总结 & 费曼交接包 · YYYY-MM-DD】
     请激活 kaoyan-feynman-reviewer。默认按我接下来指定的模式进行（模式 A=你逐题提问；模式 B=无需提问，我按清单顺序逐个开讲、每讲完一个回问你评审）。

     === 一、本周学习总结 ===
     - 高数本周进度：<从打卡与状态汇总>
     - 408 本周进度：<从打卡与状态汇总>

     === 二、高数本周全部核心知识点（定义通用） ===
     1. <章节-概念>（重点核查：<边界/反例/本周错因>）
     ...

     === 三、408 本周全部核心知识点 + 教科书口径锚点（王道为主） ===
     4. <分科 章节-概念>
        - 教材锚点（王道 Pxx）：<核心定义 / 成对区分 / 时序要点 / 考纲坑点>
        - 经典教材补注（如有差异则写，无则省）：<袁春风/汤小丹/严蔚敏/谢希仁口径对比>
     ...

     === 四、到期复查旧概念（来自概念档案 B/C 档，无则省略） ===
     - <科目-概念>（上次卡点：<一句话>）

     === 五、禁考边界 ===
     - 高数未学禁用：<如：泰勒公式、积分等>
     - 408 挂账跳过：<从对应章节欠账清单列出>
     ```
   - Keep text outside the code block ≤ 3 lines so the user can copy immediately.

---

## Mode 2: Archive「费曼复盘卡」(After Gemini Session)

Trigger: user pastes one or more `【费曼复盘卡】` blocks (and optionally a
`【本周一轮秒过（A档）】` line) or asks to sync/archive Feynman review results.

1. **Parse all pasted cards & fast-pass line**:
   - Extract: `日期`, `科目`, `章节与概念`, `我的核心复述`, `暴露卡点`,
     `反例或纠偏`, `掌握度` (`A`/`B`/`C`), `后续动作`.
   - Parse `【本周一轮秒过（A档）】` if present:
     - Do **not** add new rows for trivial 1-shot passes with zero gaps.
     - **Smart upgrade**: if a fast-passed concept already exists in
       `概念档案.md` as `B` or `C`, upgrade that row to `A`, refresh `日期`,
       and set `复查` to `—` (or `+14天`).
   - Normalize `日期` to `YYYY-MM-DD` (default local today) and resolve relative
     intervals to `MM-DD` (defaults: `C` → `+3 天`, `B` → `+7 天`, `A` → `+14 天` or `—`).

2. **Upsert into target archive(s)**:
   - Read **only** the `概念档案.md` file(s) touched by this batch.
   - **Deduplicate**: update the existing row if the concept is already present.
   - **Preserve tags**: keep `[口径]` and `[挂账二刷]` prefixes in `卡点` / `反例 / 纠偏`.
   - **Formatting iron rules**:
     - Single line per table row; escape literal `|` as `\|`.
     - Math formulas strictly use single-line inline `$...$` — never `$$...$$`.
     - Keep cells concise (≤ 60 Chinese chars); distill analogies into strict takeaways.

3. **Lightweight linkage & ultra-concise confirmation (≤ 6 lines)**:
   - Never overwrite `<WORKSPACE>/考研规划/考研目标与计划.md` or modify progress metrics unasked.
   - **408 工作站双向同步**：若本批归档含 408 的 `B`/`C` 档概念，顺手写入 `<WORKSPACE>/408/_review_data/state.json` 的 `srs` 队列（键 `feynman:<分科>:<概念>`，`due` 对齐档案里的复查日期，`detail` 填「卡点 + 反例/纠偏」），使工作站艾宾浩斯队列与后续 `daily_plan.json` 自动接管复查；若某概念已升级为 `A` 档，则从 `srs` 移出对应 `feynman:` 条目。
   - Confirm written/updated rows (plus any `B/C → A` upgrades & workstation SRS sync) with clickable links.
   - Flag only `C` / `[口径]` / `[挂账二刷]` items with a 1-line next-step reminder.
