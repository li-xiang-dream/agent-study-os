# Textbook OCR & L1–L3 Retrieval Toolkit (`tools/textbook-ocr`)

**一句话**：把纯扫描版教材 PDF 变成「可 grep 的页文本库 + 自动拟合偏移的页码索引 + 按页高清渲染的原图」，让 Agent 讲解时只读需要的两三页（2–3k token），而不是整本喂进模型（~80 万 token/本）。

---

## 三层读取架构

```text
L1 检索   search_textbook.py / grep 页文本 → 命中页号          约 0 token
L2 读文本  读 P###.txt，中文定义/叙述可信                        约 0.5~1k
L3 读原图  render_pages.py 渲该页 PNG 视觉核对，公式/代码原样    约 1.5k
```

**分流铁律**：凡涉及**公式、下标、指数、地址划分、代码、图、表**，必须走 L3 原图；OCR 仅用于「找到哪一页」，绝不用于「抄原文」。

---

## 安装与部署

```powershell
cd tools/textbook-ocr
python -m venv .venv
.\.venv\Scripts\pip install -r requirements.txt
```

> **重要避坑**：Windows 环境下 `onnxruntime` 建议锁定 `1.20.1`（部分新版本在部分机器上 `import` 可能直接段错误）。

将你自购的电子版教材放入 `教材/` 目录（或通过环境变量 `STUDY_TEXTBOOK_ROOT` 指定位置）：

```text
教材/
├── 408/          # 王道四科 PDF（扫描件）
├── 408经典/       # 经典教材 PDF（文字版或扫描件）
└── 数学/          # 高数基础篇 / 严选题 PDF
```

---

## 常用命令

```powershell
cd tools/textbook-ocr
$PY = ".\.venv\Scripts\python.exe"

# 1. 串行批处理 OCR（支持中断后续跑，已完成页自动跳过）
& $PY ocr_batch.py --list
& $PY ocr_batch.py
& $PY ocr_batch.py --only 计算机组成

# 2. 低干扰限核后台 OCR（不抢占日常看课/上网）
pwsh -File ocr_throttled.ps1 -Cores 4 -Pdf "..\path\to\book.pdf"

# 3. 文字版 PDF 直接抽取（比 OCR 快且准，但公式仍需 L3 原图）
& $PY extract_pdf_text.py "<pdf绝对路径>" --out ".\页文本"

# 4. 重建页码偏移索引（_index.jsonl，支持分段拟合偏移跳变 + 正文反推）
& $PY build_index.py
& $PY build_index.py --dry

# 5. L1 快捷检索（自动输出书页码、物理页与 L3 渲染命令）
python search_textbook.py "进程调度" --book 操作系统
python search_textbook.py --book 计组 --printed 129
python search_textbook.py --list

# 6. L3 按物理页号渲染高清原页
& $PY render_pages.py "<pdf绝对路径>" 40 --dpi 140
```

---

## 页码映射原理（`_index.jsonl`）

每本书的 `页文本/<书名>/_index.jsonl` 每页一行：

```json
{"page": 143, "printed": 129, "source": "detected", "chars": 1036, "head": "..."}
```

- `page`：PDF 物理页（从 1 起）
- `printed`：书上印的页码（封面/目录等前置页为 `null`）
- `source`：`detected`（与本段偏移一致）/ `inferred`（按偏移回填）/ `suspect`（原识别偏离，已纠正）

`build_index.py` 按「连续 ≥5 页同偏移」自动切段，能够自动处理书本中途插入无编号页或漏扫造成的**偏移跳变**；对页码与正文粘连的文字版 PDF 还会自动启用**正文内容反推**兜底。
