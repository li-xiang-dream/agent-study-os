# Agent Study OS · 通用 AI 辅助学习骨架与规则体系

> **Co-authored with Google Gemini (Antigravity)** · 本项目由作者与 Google Gemini 协作设计、迭代并脱敏整理。
>
> 一套**可迁移到任意学科 / 考试 / 自学领域**的本地 Agent 辅助学习操作系统骨架（仓库内置**考研数学 + 408** 作为完整可运行的参考样例）。
>
> 它用模块化的 `AGENTS.md` 规则、双层进度总控、L1–L3 扫描教材低成本精准查书管线、本地离线复习工作站，以及「电脑端 Agent ↔ 手机端语音 Gemini」费曼双向同步闭环，把大模型从“泛泛聊天助手”改造成**有记忆边界、有教材依据、防代劳、低摩擦**的长期学习教练。

---

## 核心设计理念（可复用到任意学科）

1. **双层进度架构（极速冷启动，拒绝上下文爆炸）**
   - **宏观层**：[全科学习进度总表.template.md](workspaces/考研规划/全科学习进度总表.template.md)（严格 `< 4,000` 字）——任何学科会话开场只读这一份，即可对齐目标、现行红线与全科大致进度。
   - **微观层**：子知识点掌握度、错题队列、欠账清单与概念档案留在各自学科目录（如 `高数/`、`408/`），职责单一不打架。
2. **教材三层读取（L1 → L2 → L3）**
   - 面对动辄数百页的纯扫描 PDF，绝不整本喂给模型（~80 万 token/本），而是通过 `tools/textbook-ocr/` 离线建库，把每次精准查书压到 **2–3k token**：
     - **L1 检索（~0 token）**：`search_textbook.py` grep OCR 文本库并自动按 `_index.jsonl` 换算书页码 ↔ 物理页；
     - **L2 读文本（~0.5–1k token）**：读 `P###.txt`，仅用于中文定义与文字叙述定位；
     - **L3 读原图（~1.5k token）**：凡涉及**公式、代码、地址划分、表格、图**，必须 `render_pages.py` 渲染高清原页视觉核验，严禁照 OCR 抄写。
3. **跨端费曼双轨闭环（`feynman-sync`）**
   - 平日专注主线学习，周日执行 **60 分钟轻量化闭环**：
     - 电脑端 Agent 通过 [skills/feynman-sync/SKILL.md](skills/feynman-sync/SKILL.md) 汇总本周打卡/错题并提取教材口径锚点，吐出一段可直接复制的「周日全周学习总结 & 费曼交接包」；
     - 手机/网页端 Gemini 加载 [prompts/Gemini-费曼语音学习提示词.md](prompts/Gemini-费曼语音学习提示词.md)（支持**模式 A 逐题提问**与**模式 B 用户自由开讲**），语音通关后喊一声「收工出卡」；
     - 把卡片贴回电脑端 Agent，自动去重归档至 `概念档案.md`，并同步写入本地工作站的艾宾浩斯 SRS 复查队列。
4. **反内耗与防代劳机制**
   - **三档弹性执行 + 熔断协议**：蓝档主力 / 绿档保底 / 黄档突发熔断（绝不次日熬夜补债），配合每晚 30 秒极简打卡口令与 AI 督促台账。
   - **每日限时计算巩固（每日六题 V3.2）**：15–20 分钟硬时间盒 + 知识点前置解禁验证 + 近 14 天骨架查重 + 两段式换载体变式纠偏。
   - **主动挂账规则**：一轮遇到“能看懂但推不动”的硬骨头，每章最多挂 3 条账（写清概念、书页、真题与还账时点），带账推进不卡死。
   - **三档渐进防代劳协议**：通识/平时作业答疑默认按「只给方向 → 定位第一个错步 → 终局对比」三档引导，避免 AI 直接代写剥夺思考。

---

## 仓库目录结构

```text
agent-study-os/
├── README.md                                  # 项目总览、方法论与通用迁移指南
├── .gitignore                                 # 严防凭证、PDF、OCR文本库、缓存与个人数据误入库
├── LICENSE                                    # MIT License
├── docs/
│   └── 教材讲解规范.md                         # 三层读取、引用铁律、6步讲概念与5步讲错题协议
├── skills/
│   └── feynman-sync/
│       └── SKILL.md                           # 电脑端 Agent 费曼双向同步 Skill
├── prompts/
│   └── Gemini-费曼语音学习提示词.md             # 手机/网页端 Gemini 语音费曼评审官 Custom Skill
├── workspaces/
│   ├── 考研规划/                               # 全局总控规则、三档弹性课表、每日打卡与督促台账模板
│   ├── 高数/                                   # 数学工作区规则、每日六题 V3.2 规范与空白进度/错题模板
│   ├── 408/                                   # 408 四科合一规则、挂账模板 + 本地离线复习工作站完整源码
│   ├── 408真题/                                # 整卷模考仓库与分科错题互引规范
│   └── 一般提问/                               # 根目录防污染规范 + 三档防代劳渐进提示协议
└── tools/
    └── textbook-ocr/                          # 扫描教材 OCR、页码偏移拟合、L1 检索与 L3 渲染脚本
```

---

## 如何迁移到任意学科 / 考试（通用改造指南）

本骨架的底层抽象与具体考试科目完全解耦。无论你备考**法考、CPA、公考、GRE/雅思、语言学习还是大学专业课**，只需按以下 4 步套用即可：

| 骨架组件 | 考研参考样例 | 迁移到任意学科的做法 |
|---|---|---|
| **1. 全局总控层** | `workspaces/考研规划/` | 保留「静态总纲 + `<4,000` 字跨会话宏观总表 + 三档弹性日课表 + 每日 3 行打卡台账」，把科目列改成你的科目即可 |
| **2. 教材精准查书** | `tools/textbook-ocr/` + `docs/教材讲解规范.md` | 把你自备的任何扫描版教材/讲义 PDF 放进本地目录跑 OCR 与 `build_index.py`，即可获得 L1–L3 低 token 精准引用能力 |
| **3. 学科专练工作区** | `高数/`（计算巩固）· `408/`（原理+挂账+工作站） | 需要高频肌肉记忆的科目（如数学、会计分录、物理计算）套用「每日六题」的时间盒 + 前置解禁 + 换载体变式机制；概念密集型科目套用「主动挂账 + 概念档案」 |
| **4. 周日费曼闭环** | `skills/feynman-sync/` + `prompts/Gemini-费曼语音学习提示词.md` | 修改 Skill 中的本地路径和 Gemini 提示词里的个人画像，把 408 教材锚点替换为你学科的权威教材/法条/考纲口径 |

---

## 快速上手（5 分钟搭建自己的学习骨架）

### 1. 克隆并初始化个人工作区

```bash
git clone <your-repo-url> my-study-workspace
cd my-study-workspace
```

将 `workspaces/` 下各目录里的 `*.template.md` 复制一份并去掉 `.template` 后缀，填入你自己的目标、教材版本与当前进度（如 `考研目标与计划.md`、`全科学习进度总表.md`、`状态与进度.md` 等）。

> **提示**：各工作区的 `AGENTS.md` 适配 Antigravity / Cursor / Claude Code / Codex 等读取目录级规则文件的 Agent 工具。使用前请将文档中的 `<WORKSPACE>` 替换为你本机的实际工作区根目录路径。

### 2. 配置跨端费曼同步（可选）

- **电脑端 Agent**：将 `skills/feynman-sync/` 复制到你的 Agent 全局技能目录（例如 `~/.gemini/config/skills/feynman-sync/`），并按你本机路径修改 `SKILL.md` 中的工作区路径。
- **手机/网页端 Gemini**：打开 Gemini 的「自定义 → Skill / Gem」，按 [prompts/Gemini-费曼语音学习提示词.md](prompts/Gemini-费曼语音学习提示词.md) 填入名称、说明与指令（先把里面的 `[占位符]` 改成你的学习背景）。

### 3. 部署扫描教材 L1–L3 检索工具链（可选）

详见 [tools/textbook-ocr/README.md](tools/textbook-ocr/README.md)：

```powershell
cd tools/textbook-ocr
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
# 放入你的自购扫描版教材 PDF 后运行批处理 OCR 与页码索引拟合
.\.venv\Scripts\python.exe ocr_batch.py
.\.venv\Scripts\python.exe build_index.py
```

### 4. 启动 408 本地离线复习工作站（可选）

详见 [workspaces/408/workstation/README.md](workspaces/408/workstation/README.md)：

- 安装依赖：`pip install pymupdf Pillow`（或复用 `tools/textbook-ocr/.venv`）
- 复制示例数据：`workspaces/408/_review_data/daily_plan.example.json` → `daily_plan.json`
- 双击 `workspaces/408/启动408工作台.bat` 或运行 `python workspaces/408/workstation/launch.py`，浏览器自动打开 `http://127.0.0.1:18408/`。

---

## 隐私与版权声明

- 本仓库**仅包含纯方法论规则、空白/示例模板、提示词与通用工具代码**，不含任何个人身份信息、真实打卡记录、敏感凭证或第三方版权教材 PDF / OCR 文本。
- 如你在本地基于本骨架记录个人学习进度，请务必检查 `.gitignore`，避免将个人账号凭证、教材电子书或私密笔记提交至公开仓库。

## 联合署名

- 本仓库的规则体系、模板骨架、教材 L1–L3 检索管线与本地复习工作站均由作者与 **Google Gemini（Antigravity）** 协作构建与迭代。

## License

MIT
