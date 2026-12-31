# 408 本地离线复习工作站

100% 本地离线运行的 408 轻量复习工作台（Python 标准库 + `pymupdf` + `Pillow`，无重型 Web 框架依赖）。

## 核心功能

1. **🎯 今日学习台（Agent 双向联动）**：读取 `../_review_data/daily_plan.json`，提供 5–10 分钟轻量概念抽查与当日错题回炉，一键复制战报回贴给 Agent 自动刷新下一日任务包。
2. **🗺️ 知识点树 & 掌握度追踪**：内置四科精选知识点结构，支持标记模糊点与自动接入艾宾浩斯 SRS 复查队列。
3. **📖 双教材原页分屏穿透**：若在 `教材/` 放入你自购的扫描版 PDF 并用 `tools/textbook-ocr/` 建库，可直接按书页码高清渲染王道与经典教材原页并全文检索（无 PDF 时仍可正常使用今日学习台、题库与计算验算器）。
4. **🧮 408 高频计算验算器 & 练习题库**：内置计组 & OS 分章节精选练习题库（含错因四分类与内核拓展）及常用计算辅助工具。

## 快速启动

```powershell
# 1. 安装依赖（或直接复用 tools/textbook-ocr/.venv）
pip install pymupdf Pillow

# 2. 复制示例任务包（首次启动）
Copy-Item workspaces/408/_review_data/daily_plan.example.json workspaces/408/_review_data/daily_plan.json

# 3. 启动工作站（默认端口 18408，可用环境变量 PORT_408 覆盖）
python workspaces/408/workstation/launch.py
```

或在 Windows 下直接双击 `workspaces/408/启动408工作台.bat`。

## 可选环境变量

| 环境变量 | 默认值 | 说明 |
|---|---|---|
| `PORT_408` | `18408` | 本地服务端口 |
| `STUDY_408_ROOT` | `workstation/` 的上级目录 | 408 工作区根目录（存放 `_review_data/`、`概念档案.md` 等） |
| `STUDY_TEXTBOOK_ROOT` | `<STUDY_408_ROOT>/../教材` | 教材 PDF 根目录（含 `408/`、`408经典/`） |
| `STUDY_PAGE_TEXT_ROOT` | `<STUDY_TEXTBOOK_ROOT>/工具/页文本`（自动回退到 `tools/textbook-ocr/页文本`） | OCR 页文本与 `_index.jsonl` 目录 |
| `STUDY_VENV_PY` | 自动探测 `.venv` 或当前 `python` | 指定运行工作站的 Python 解释器路径 |
