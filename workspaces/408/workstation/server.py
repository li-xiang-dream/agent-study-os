# -*- coding: utf-8 -*-
r"""Local 408 Study Workstation Server (100% offline, zero external deps beyond pymupdf/Pillow).

Features:
- Serves static frontend at http://127.0.0.1:18408/
- Serves workspace media (mindmaps, thumbnails, Xmind assets, lecture slides)
- On-demand HD textbook page rendering (Wangdao 2027 + Classic textbooks) with disk cache
- Full-text search across Wangdao & Classic textbooks
- Persistent local JSON storage under ./_review_data/ (state.json, mistakes.json)
- One-click Feynman / weekly review Markdown export
"""
import datetime
import json
import mimetypes
import os
import sys
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pymupdf

WS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(WS_DIR)
STATIC_DIR = os.path.join(WS_DIR, "static")
DATA_DIR = os.path.join(ROOT, "_review_data")
BOOK_CACHE_DIR = os.path.join(ROOT, ".cache", "book_pages")

if WS_DIR not in sys.path:
    sys.path.insert(0, WS_DIR)

from catalog import BOOKS, SUPP_DIR, BookIndex, build_bootstrap_payload
from question_bank import QUESTIONS

os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(BOOK_CACHE_DIR, exist_ok=True)

STATE_FILE = os.path.join(DATA_DIR, "state.json")
MISTAKES_FILE = os.path.join(DATA_DIR, "mistakes.json")
DAILY_FILE = os.path.join(DATA_DIR, "daily_plan.json")
CONCEPT_ARCHIVE_FILE = os.path.join(ROOT, "概念档案.md")

BOOK_INDEX = BookIndex()
PDF_LOCKS = {k: threading.Lock() for k in BOOKS}
PDF_DOCS = {}
BOOTSTRAP_CACHE = None
BOOTSTRAP_LOCK = threading.Lock()
STATE_LOCK = threading.Lock()


def get_bootstrap():
    global BOOTSTRAP_CACHE
    with BOOTSTRAP_LOCK:
        if BOOTSTRAP_CACHE is None:
            BOOTSTRAP_CACHE = build_bootstrap_payload()
        return BOOTSTRAP_CACHE


def get_pdf(book_id):
    doc = PDF_DOCS.get(book_id)
    if doc is None:
        doc = pymupdf.open(BOOKS[book_id]["pdf"])
        PDF_DOCS[book_id] = doc
    return doc


def read_json(path, default):
    if not os.path.isfile(path):
        return default
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def write_json_atomic(path, obj):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


DEFAULT_STATE = {
    "theme": "light",
    "chapterStatus": {},
    "chapterNotes": {},
    "slideStatus": {},
    "nodeStatus": {},
    "srs": {},       # key -> {type:'node'|'q', chId, label, due:'YYYY-MM-DD', interval:int, reps:int}
    "quizHistory": [],  # [{ts, chId, total, correct, rate}]
}

DEFAULT_MISTAKES = {
    "items": {},     # qId -> {qId, chId, sec, wrongCount, lastWrong, errType, userNote, resolved:bool}
}

DEFAULT_DAILY = {
    "version": 1,
    "date": "",
    "title": "暂无今日学习任务",
    "focus": "每天晚上把今日学习进度发给 AI，AI 会自动把今晚必查概念与指定题单写入本页。",
    "aiNote": "在聊天框里告诉我你今天学到了哪一节、卡在哪里，我就把今晚的傻瓜式任务包直接配好推到这里。",
    "estMinutes": 25,
    "reviews": [],
    "questionIds": [],
    "questionAnswers": {},
    "extraTasks": [],
    "userNote": "",
    "completedAt": None,
    "history": [],
}


def render_book_page(book_id, printed=None, physical=None, dpi=150):
    if book_id not in BOOKS:
        return None, f"未知教材编号：{book_id}"
    cfg = BOOKS[book_id]
    if not os.path.isfile(cfg["pdf"]):
        return None, f"本地未找到教材 PDF：{cfg['pdf']}"

    # Special case: Wangdao OS supplementary photos for printed pages 238-239
    if book_id == "wd_os" and printed in (238, 239):
        supp_file = os.path.join(SUPP_DIR, f"2027年操作系统-书页{printed}.jpg")
        if os.path.isfile(supp_file):
            return {
                "book": book_id,
                "bookName": cfg["name"],
                "printed": printed,
                "physical": BOOK_INDEX.to_physical(book_id, printed),
                "total": 372,
                "imgUrl": "/api/supp/" + urllib.parse.quote(os.path.basename(supp_file)),
                "text": "（原书缺页补拍高清原图）",
                "isSupp": True,
            }, None

    if physical is None and printed is not None:
        physical = BOOK_INDEX.to_physical(book_id, printed)
    elif physical is None:
        physical = BOOK_INDEX.to_physical(book_id, 1)

    try:
        with PDF_LOCKS[book_id]:
            doc = get_pdf(book_id)
            total = doc.page_count
            physical = max(1, min(total, int(physical)))
            actual_printed = BOOK_INDEX.to_printed(book_id, physical)

            out_dir = os.path.join(BOOK_CACHE_DIR, book_id)
            os.makedirs(out_dir, exist_ok=True)
            fname = f"p{physical:04d}_d{dpi}.png"
            out_path = os.path.join(out_dir, fname)
            if not os.path.isfile(out_path) or os.path.getsize(out_path) < 500:
                page = doc.load_page(physical - 1)
                pix = page.get_pixmap(dpi=dpi)
                tmp_png = out_path + ".tmp.png"
                pix.save(tmp_png)
                os.replace(tmp_png, out_path)

            # Grab text (prefer native PDF text if clean, else OCR P###.txt)
            text = ""
            try:
                native = doc.load_page(physical - 1).get_text().strip()
                if len(native) > 80 and "homeofpdf.com" not in native.lower():
                    text = native
            except Exception:
                pass
            if not text:
                ocr_fp = os.path.join(cfg["text_dir"], f"P{physical:03d}.txt")
                if os.path.isfile(ocr_fp):
                    text = open(ocr_fp, encoding="utf-8", errors="ignore").read().strip()
    except Exception as e:
        return None, f"渲染《{cfg['name']}》失败：{e}"

    return {
        "book": book_id,
        "bookName": cfg["name"],
        "printed": actual_printed,
        "physical": physical,
        "total": total,
        "imgUrl": f"/book_cache/{book_id}/{fname}",
        "text": text[:3500],
        "isSupp": False,
    }, None


def parse_feynman_archive():
    """Parse ./概念档案.md into structured records + high-freq target list."""
    out = {"exists": os.path.isfile(CONCEPT_ARCHIVE_FILE), "path": CONCEPT_ARCHIVE_FILE, "records": [], "targets": []}
    if not out["exists"]:
        return out
    try:
        raw = open(CONCEPT_ARCHIVE_FILE, encoding="utf-8").read()
    except Exception:
        return out

    in_records = False
    in_targets = False
    for line in raw.splitlines():
        s = line.strip()
        if s.startswith("## "):
            in_records = ("记录" in s)
            in_targets = ("高频概念" in s or "优先讨论" in s)
            continue
        if in_records and s.startswith("|") and s.endswith("|"):
            # Split unescaped pipes
            parts = []
            cur = []
            esc_flag = False
            for ch in s[1:-1]:
                if esc_flag:
                    cur.append(ch)
                    esc_flag = False
                elif ch == "\\":
                    esc_flag = True
                elif ch == "|":
                    parts.append("".join(cur).strip())
                    cur = []
                else:
                    cur.append(ch)
            parts.append("".join(cur).strip())
            if len(parts) < 8:
                continue
            if parts[0] == "分科" or all(set(p) <= set("-: ") for p in parts):
                continue
            out["records"].append({
                "sub": parts[0],
                "concept": parts[1],
                "date": parts[2],
                "explain": parts[3],
                "stuck": parts[4],
                "counter": parts[5],
                "level": parts[6].upper()[:1] if parts[6] else "B",
                "review": parts[7],
            })
        elif in_targets and s.startswith("- **"):
            # Format: - **计组**：... or - **数据结构**（备注）：...
            end_bold = s.find("**", 4)
            colon_idx = s.find("：", end_bold + 2) if end_bold > 4 else -1
            if colon_idx == -1 and end_bold > 4:
                colon_idx = s.find(":", end_bold + 2)
            if end_bold > 4 and colon_idx > end_bold:
                sub = s[4:end_bold].strip()
                rest = s[colon_idx + 1:].strip()
                items = [x.strip() for x in rest.replace(";", "；").split("；") if x.strip()]
                out["targets"].append({"sub": sub, "items": items})
    return out


def build_feynman_markdown(state, mistakes, daily=None):
    today = datetime.date.today().isoformat()
    bs = get_bootstrap()
    ch_map = {c["id"]: c for s in bs["subjects"] for c in s["chapters"]}
    q_map = {q["id"]: q for q in QUESTIONS}

    # Fuzzy nodes
    fuzzy_nodes = []
    for k, st in (state.get("nodeStatus") or {}).items():
        if st == "fuzzy":
            srs_entry = (state.get("srs") or {}).get(f"node:{k}")
            label = srs_entry["label"] if srs_entry else k
            ch_id = k.split(":")[0]
            ch_name = ch_map[ch_id]["subShort"] + " " + ch_map[ch_id]["title"] if ch_id in ch_map else ch_id
            fuzzy_nodes.append((ch_name, label))

    # Daily console fuzzy reviews
    daily_fuzzy = []
    for r in ((daily or {}).get("reviews") or []):
        if r.get("status") == "fuzzy":
            daily_fuzzy.append(r)

    # Due SRS items
    due_items = []
    for key, item in (state.get("srs") or {}).items():
        if item.get("due", "9999-99-99") <= today:
            due_items.append(item)

    # Active mistakes grouped by 4 error types
    by_err = {}
    for qid, m in (mistakes.get("items") or {}).items():
        if m.get("resolved"):
            continue
        et = m.get("errType") or "未归类"
        q = q_map.get(qid)
        by_err.setdefault(et, []).append((qid, m, q))

    lines = [
        f"# 408 工作站 · 费曼复盘素材包（{today}）",
        "",
        "> 可直接粘贴给手机端 Gemini（`kaoyan-feynman-reviewer`）做临时语音急救，或交由 Antigravity `feynman-sync` 汇总入周日全周费曼交接包。",
        "",
        "## 一、今日学习台标为模糊的概念",
        "",
    ]
    if daily_fuzzy:
        for r in daily_fuzzy:
            pg = f"王道 P{r['wdPage']}" if r.get("wdPage") else ""
            cl = f" / 经典 P{r['clPage']}" if r.get("clPage") else ""
            lines.append(f"- **[{r.get('chId','')}] {r.get('title','')}**（{pg}{cl}）")
            if r.get("fuzzyNote"):
                lines.append(f"  - 🧪 我的卡点/反例：{r['fuzzyNote']}")
            if r.get("answer"):
                lines.append(f"  - 教材锚点：{r['answer'].splitlines()[0]}")
    else:
        lines.append("- （今日学习台暂无模糊概念）")

    guessed_ids = [qid for qid, flag in (state.get("guessedQuestions") or {}).items() if flag and qid in q_map]
    if guessed_ids:
        lines += ["", "## 一（补）、蒙对 / 不确定题目（高危伪掌握）", ""]
        for qid in guessed_ids:
            q = q_map[qid]
            lines.append(f"- `{qid}`（{q['ch']} {q.get('sec','')} · 王道 P{q.get('wdPage','-')}）：{q['stem'][:72]}...")

    lines += ["", "## 二、导图标橙模糊知识点", ""]
    if fuzzy_nodes:
        for ch_name, label in sorted(fuzzy_nodes):
            lines.append(f"- **[{ch_name}]** {label}")
    else:
        lines.append("- （暂无标记为模糊的导图节点）")

    lines += ["", "## 三、未消灭错题（按 408 四类定型错因归类）", ""]
    if by_err:
        for et, arr in by_err.items():
            lines.append(f"### {et}（{len(arr)} 题）")
            for qid, m, q in arr:
                if q:
                    cl_part = f" / 经典 P{q['clPage']}" if q.get("clPage") else ""
                    lines.append(f"- `{qid}`（错 {m.get('wrongCount',1)} 次 · 王道 P{q.get('wdPage','-')}{cl_part}）：{q['stem'][:72]}...")
                    if m.get("userNote"):
                        lines.append(f"  - 我的复盘：{m['userNote']}")
                    chi = m.get("chi") or {}
                    if any(chi.values()):
                        chi_parts = [f"{k}:{v}" for k, v in [("误用前提", chi.get("assume")), ("题干破绽", chi.get("cue")), ("正确规则", chi.get("rule"))] if v]
                        lines.append(f"  - 🧠 Chi 修复：{' ｜ '.join(chi_parts)}")
            lines.append("")
    else:
        lines.append("- （暂无未消灭错题）")

    lines += ["", f"## 四、艾宾浩斯今日到期复习（共 {len(due_items)} 项）", ""]
    for it in due_items[:30]:
        lines.append(f"- [{it.get('chId','')}] {it.get('label','')}（到期：{it.get('due')}）")
    if not due_items:
        lines.append("- 今日复习队列已清空。")

    md = "\n".join(lines) + "\n"
    out_fp = os.path.join(DATA_DIR, "feynman_export.md")
    with open(out_fp, "w", encoding="utf-8") as f:
        f.write(md)
    return md, out_fp


class WorkstationHandler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        # Quiet logging; print only errors
        if args and str(args[1]).startswith(("4", "5")):
            super().log_message(fmt, *args)

    def send_json(self, obj, code=200):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(raw)

    def send_file(self, abs_path, cache_sec=3600):
        if not os.path.isfile(abs_path):
            self.send_error(404, "Not Found")
            return
        ctype, _ = mimetypes.guess_type(abs_path)
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"
        size = os.path.getsize(abs_path)
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(size))
        self.send_header("Cache-Control", f"public, max-age={cache_sec}" if cache_sec else "no-store")
        self.end_headers()
        with open(abs_path, "rb") as f:
            while True:
                buf = f.read(65536)
                if not buf:
                    break
                self.wfile.write(buf)

    def safe_join(self, base, rel_url_path):
        rel = urllib.parse.unquote(rel_url_path).lstrip("/\\")
        base_norm = os.path.normpath(os.path.abspath(base))
        full = os.path.normpath(os.path.abspath(os.path.join(base_norm, rel)))
        try:
            if os.path.commonpath([base_norm, full]) != base_norm:
                return None
        except ValueError:
            return None
        return full

    def do_GET(self):
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/" or path == "/index.html":
            return self.send_file(os.path.join(STATIC_DIR, "index.html"), cache_sec=0)

        if path.startswith("/static/"):
            fp = self.safe_join(STATIC_DIR, path[len("/static/"):])
            return self.send_file(fp, cache_sec=0) if fp else self.send_error(403)

        if path.startswith("/media/"):
            fp = self.safe_join(ROOT, path[len("/media/"):])
            return self.send_file(fp, cache_sec=86400) if fp else self.send_error(403)

        if path.startswith("/book_cache/"):
            fp = self.safe_join(BOOK_CACHE_DIR, path[len("/book_cache/"):])
            return self.send_file(fp, cache_sec=86400) if fp else self.send_error(403)

        if path.startswith("/api/supp/"):
            fp = self.safe_join(SUPP_DIR, path[len("/api/supp/"):])
            return self.send_file(fp, cache_sec=86400) if fp else self.send_error(403)

        if path == "/api/health":
            return self.send_json({"ok": True, "root": ROOT, "questions": len(QUESTIONS)})

        if path == "/api/bootstrap":
            return self.send_json(get_bootstrap())

        if path == "/api/state":
            with STATE_LOCK:
                st = read_json(STATE_FILE, DEFAULT_STATE)
                ms = read_json(MISTAKES_FILE, DEFAULT_MISTAKES)
            return self.send_json({"state": st, "mistakes": ms})

        if path == "/api/daily":
            with STATE_LOCK:
                plan = read_json(DAILY_FILE, DEFAULT_DAILY)
            return self.send_json({"plan": plan})

        if path == "/api/feynman/archive":
            return self.send_json(parse_feynman_archive())

        if path == "/api/questions":
            ch = (qs.get("ch") or [""])[0]
            items = [q for q in QUESTIONS if not ch or q["ch"] == ch]
            return self.send_json({"questions": items, "total": len(items)})

        if path == "/api/book/page":
            book = (qs.get("book") or ["wd_os"])[0]
            pr = qs.get("printed", [None])[0]
            ph = qs.get("physical", [None])[0]
            dpi = int((qs.get("dpi") or ["150"])[0])
            dpi = max(90, min(220, dpi))
            pr_int = int(pr) if pr is not None and str(pr).isdigit() else None
            ph_int = int(ph) if ph is not None and str(ph).isdigit() else None
            res, err = render_book_page(book, printed=pr_int, physical=ph_int, dpi=dpi)
            if err:
                return self.send_json({"error": err}, 400)
            return self.send_json(res)

        if path == "/api/book/search":
            book = (qs.get("book") or ["wd_os"])[0]
            q = (qs.get("q") or [""])[0]
            hits = BOOK_INDEX.search(book, q, limit=30)
            return self.send_json({"hits": hits})

        self.send_error(404, "Not Found")

    def do_POST(self):
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path
        length = int(self.headers.get("Content-Length") or "0")
        raw = self.rfile.read(length) if length > 0 else b"{}"
        try:
            body = json.loads(raw.decode("utf-8"))
        except Exception:
            return self.send_json({"error": "invalid json"}, 400)

        if path == "/api/state":
            with STATE_LOCK:
                if "state" in body and isinstance(body["state"], dict):
                    write_json_atomic(STATE_FILE, body["state"])
                if "mistakes" in body and isinstance(body["mistakes"], dict):
                    write_json_atomic(MISTAKES_FILE, body["mistakes"])
            return self.send_json({"ok": True})

        if path == "/api/daily":
            with STATE_LOCK:
                if "plan" in body and isinstance(body["plan"], dict):
                    write_json_atomic(DAILY_FILE, body["plan"])
            return self.send_json({"ok": True})

        if path == "/api/export/feynman":
            with STATE_LOCK:
                st = read_json(STATE_FILE, DEFAULT_STATE)
                ms = read_json(MISTAKES_FILE, DEFAULT_MISTAKES)
                dl = read_json(DAILY_FILE, DEFAULT_DAILY)
            md, out_fp = build_feynman_markdown(st, ms, dl)
            return self.send_json({"ok": True, "markdown": md, "path": out_fp})

        self.send_error(404, "Not Found")


class WorkstationServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def main():
    port = int(os.environ.get("PORT_408", "18408"))
    print(f"408 Local Review Workstation starting on http://127.0.0.1:{port} ...", flush=True)
    # Warm bootstrap in background
    threading.Thread(target=get_bootstrap, daemon=True).start()
    srv = WorkstationServer(("127.0.0.1", port), WorkstationHandler)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
