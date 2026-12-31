# -*- coding: utf-8 -*-
"""Build the unified offline 408 Mind-Map & Knowledge Review workbench:
  ./408思维导图复习.html + ./408思维导图数据.js
Also provides clean, typo-fixed, table-structured Xmind data shared by workstation/catalog.py.
"""
import json
import os
import re
import sys
import zipfile

from PIL import Image

Image.MAX_IMAGE_PIXELS = None

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, SCRIPT_DIR)
from curated_trees import CHAPTER_CALLOUTS, CURATED_TREES

ROOT = os.environ.get("STUDY_408_ROOT") or os.path.dirname(SCRIPT_DIR)

# Extensible subject definitions (no hardcoded 2-subject assumptions; ready for DS & CN)
SUBJECTS = [
    {
        "id": "os",
        "name": "操作系统",
        "short": "OS",
        "icon": "🖥️",
        "accent": "#0f766e",
        "softBg": "rgba(15,118,110,.12)",
        "dir": "操作系统",
        "chapters": [
            (1, "第1章 概述", True),
            (2, "第2章 进程与线程", True),
            (3, "第3章 内存管理", False),
            (4, "第4章 文件管理", False),
            (5, "第5章 输入输出管理", False),
        ],
    },
    {
        "id": "co",
        "name": "计算机组成原理",
        "short": "计组",
        "icon": "⚙️",
        "accent": "#2563eb",
        "softBg": "rgba(37,99,235,.12)",
        "dir": "计组",
        "chapters": [
            (1, "第1章 计算机系统概述", True),
            (2, "第2章 数据的表示和运算", True),
            (3, "第3章 存储系统", True),
            (4, "第4章 指令系统", False),
            (5, "第5章 中央处理器", False),
            (6, "第6章 总线", False),
            (7, "第7章 输入输出系统", False),
        ],
    },
]

# Source-level Xmind text corrections (fixes typos, math error, and symbol collision)
TEXT_REPLACEMENTS = [
    ("98%×(20ns+100ns)+2%×(20ns+200ns)=120ns", "98%×(20ns+100ns)+2%×(20ns+200ns)=122ns"),
    ("从磁盘读出或写入数据经过的时间：Tr = b / rN", "从磁盘读出或写入数据经过的时间：Tt = b / rN"),
    ("进程的组赛和唤醒", "进程的阻塞和唤醒"),
    ("整形信号量", "整型信号量"),
    ("记录形信号量", "记录型信号量"),
    ("文件牡蛎", "文件目录"),
    ("双隐态", "双稳态"),
    ("可擦除可编程只读存储器RPROM", "可擦除可编程只读存储器EPROM"),
    ("字位同事扩展法", "字位同时扩展法"),
    ("译码器禅师片选信号", "译码器产生片选信号"),
]

# Noise / watermark / legend nodes stripped from Xmind trees
NOISE_PATTERNS = (
    "红色边框为一级知识点",
    "橙色边框为二级知识点",
    "分享笔记的好人儿",
)

# Known flattened Xmind matrix/comparison table node titles -> structured table extraction
TABLE_NODE_TITLES = {
    "SRAM与DRAM",
    "汇编格式",
    "CISC和RISC",
    "硬布线和微程序控制器",
    "两种架构",
    "硬件多线程的基本概念",
    "DMA方式和中断方式的区别",
}

# Cross-subject overlapping knowledge links (OS <-> CO, extensible to DS/CN)
CROSS_REFS = [
    ("os-1", "中断与异常", {"chId": "co-7", "q": "中断", "label": "联动 计组第7章·程序中断"}),
    ("os-1", "1.3 操作系统的运行环境", {"chId": "co-5", "q": "异常", "label": "联动 计组第5章·异常与中断"}),
    ("os-3", "虚拟内存", {"chId": "co-3", "q": "虚拟存储器", "label": "联动 计组第3章·虚拟存储器"}),
    ("os-3", "具有快表的地址变换机构", {"chId": "co-3", "q": "TLB", "label": "联动 计组第3章·Cache与TLB"}),
    ("os-4", "磁盘", {"chId": "co-3", "q": "磁盘存储器", "label": "联动 计组第3章·外存储器"}),
    ("os-5", "I/O控制方式", {"chId": "co-7", "q": "DMA", "label": "联动 计组第7章·I/O与DMA"}),
    ("co-3", "虚拟存储器", {"chId": "os-3", "q": "虚拟内存", "label": "联动 OS第3章·虚拟内存管理"}),
    ("co-3", "外存储器", {"chId": "os-5", "q": "磁盘", "label": "联动 OS第5章·磁盘与SSD"}),
    ("co-7", "DMA方式和中断方式的区别", {"chId": "os-5", "q": "DMA", "label": "联动 OS第5章·I/O控制方式"}),
]


def clean_text(text):
    if not text:
        return ""
    s = re.sub(r"\r\n?", "\n", text.strip())
    for old, new in TEXT_REPLACEMENTS:
        if old in s:
            s = s.replace(old, new)
    return s


def is_noise_node(title):
    return any(p in title for p in NOISE_PATTERNS)


def rel_url(abs_path):
    return os.path.relpath(abs_path, ROOT).replace("\\", "/")


def make_thumb(src_png, thumb_jpg, max_w=1400):
    os.makedirs(os.path.dirname(thumb_jpg), exist_ok=True)
    with Image.open(src_png) as im:
        w, h = im.size
        if not os.path.exists(thumb_jpg) or os.path.getmtime(thumb_jpg) < os.path.getmtime(src_png):
            rgb = Image.new("RGB", im.size, (255, 255, 255))
            if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
                im_rgba = im.convert("RGBA")
                rgb.paste(im_rgba, mask=im_rgba.split()[-1])
            else:
                rgb = im.convert("RGB")
            if w > max_w or h > max_w * 2:
                scale = min(max_w / w, (max_w * 2) / h)
                nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
                rgb = rgb.resize((nw, nh), Image.LANCZOS)
            rgb.save(thumb_jpg, "JPEG", quality=84, optimize=True)
        return w, h


def _flatten_chain(node):
    """Unroll a linear chain of Xmind table row cells: node -> c[0] -> c[0]..."""
    cells = [node["t"]]
    cur = node
    while cur.get("c") and len(cur["c"]) == 1:
        cur = cur["c"][0]
        cells.append(cur["t"])
    # If the tail had multiple sub-points, join them cleanly into last cell
    if cur.get("c") and len(cur["c"]) > 1:
        cells.append("\n".join(x["t"] for x in cur["c"]))
    return cells


def _try_convert_table(node):
    """Convert flattened Xmind comparison table into {headers: [...], rows: [[...]]}."""
    title = node.get("t", "")
    kids = node.get("c") or []
    if title not in TABLE_NODE_TITLES or len(kids) < 2:
        return None
    chains = [_flatten_chain(k) for k in kids]
    # Normalize header row & column count
    col_cnt = max(len(r) for r in chains)
    headers = chains[0][:]
    if headers and headers[0] in ("（分支）", ""):
        headers[0] = "对比项"
    while len(headers) < col_cnt:
        headers.append("")
    rows = []
    for r in chains[1:]:
        rr = r[:]
        while len(rr) < col_cnt:
            rr.append("—")
        rows.append(rr)
    return {"headers": headers, "rows": rows}


def _attach_cross_refs(ch_id, node):
    t = node.get("t", "")
    for ref_ch, kw, ref_obj in CROSS_REFS:
        if ref_ch == ch_id and kw in t and "ref" not in node:
            node["ref"] = ref_obj
            break
    for k in node.get("c") or []:
        _attach_cross_refs(ch_id, k)


def parse_xmind(xmind_path, assets_dir, ch_id):
    """Parse Xmind content.json into clean tree {t, i?, n?, table?, ref?, c?}."""
    os.makedirs(assets_dir, exist_ok=True)
    with zipfile.ZipFile(xmind_path) as z:
        names = set(z.namelist())
        if "content.json" not in names:
            return None
        sheets = json.loads(z.read("content.json").decode("utf-8"))
        if not sheets:
            return None
        root_topic = sheets[0].get("rootTopic")
        if not root_topic:
            return None

        def extract_img(src):
            rel = src.replace("xap:", "").lstrip("/")
            if rel not in names:
                return None
            base = os.path.basename(rel)
            out_path = os.path.join(assets_dir, base)
            if not os.path.exists(out_path):
                with open(out_path, "wb") as f:
                    f.write(z.read(rel))
            return rel_url(out_path)

        def convert(topic):
            title = clean_text(topic.get("title") or "")
            if is_noise_node(title):
                return None

            img_info = topic.get("image") or {}
            img_rel = extract_img(img_info["src"]) if img_info.get("src") else None

            notes_txt = ""
            notes_obj = topic.get("notes") or {}
            if isinstance(notes_obj, dict):
                plain = notes_obj.get("plain") or {}
                if isinstance(plain, dict) and plain.get("content"):
                    notes_txt = clean_text(plain["content"])

            kids = []
            ch_obj = topic.get("children") or {}
            for bucket in ("attached", "detached", "summary"):
                for k in ch_obj.get(bucket) or []:
                    kn = convert(k)
                    if kn:
                        kids.append(kn)

            if not title and not img_rel and not kids:
                return None
            if not title and img_rel:
                title = "[配图]"
            elif not title:
                title = "（分支）"

            node = {"t": title}
            if img_rel:
                node["i"] = img_rel
            if notes_txt:
                node["n"] = notes_txt
            if kids:
                node["c"] = kids

            tbl = _try_convert_table(node)
            if tbl:
                node["table"] = tbl
                node.pop("c", None)
            return node

        tree = convert(root_topic)
        if tree:
            _attach_cross_refs(ch_id, tree)
        return tree


def count_nodes(node):
    if not node:
        return 0
    return 1 + sum(count_nodes(c) for c in node.get("c") or [])


def find_chapter_file(folder, ch_num, ext):
    if not os.path.isdir(folder):
        return None
    prefix = f"{ch_num:02d}-"
    for f in sorted(os.listdir(folder)):
        if f.startswith(prefix) and f.lower().endswith(ext):
            return os.path.join(folder, f)
    return None


def collect_data():
    out_subjects = []
    for sub in SUBJECTS:
        sub_root = os.path.join(ROOT, sub["dir"], "复习")
        mm_png_dir = os.path.join(sub_root, "思维导图", "PNG")
        mm_xmind_dir = os.path.join(sub_root, "思维导图", "Xmind")
        mm_thumb_dir = os.path.join(sub_root, "思维导图", "_thumbs")
        mm_assets_root = os.path.join(sub_root, "思维导图", "_xmind_assets")
        slides_root = os.path.join(sub_root, "知识回顾图")

        chapters_data = []
        for ch_num, ch_title, is_priority in sub["chapters"]:
            ch_id = f"{sub['id']}-{ch_num}"
            png_path = find_chapter_file(mm_png_dir, ch_num, ".png")
            mindmap_info = None
            if png_path:
                thumb_name = os.path.splitext(os.path.basename(png_path))[0] + ".jpg"
                thumb_path = os.path.join(mm_thumb_dir, thumb_name)
                w, h = make_thumb(png_path, thumb_path)
                mindmap_info = {
                    "src": rel_url(png_path),
                    "thumb": rel_url(thumb_path),
                    "w": w,
                    "h": h,
                    "mb": round(os.path.getsize(png_path) / (1024 * 1024), 1),
                    "name": os.path.basename(png_path),
                }

            xmind_path = find_chapter_file(mm_xmind_dir, ch_num, ".xmind")
            tree = None
            tree_source = None
            if xmind_path:
                assets_dir = os.path.join(mm_assets_root, f"ch{ch_num:02d}")
                tree = parse_xmind(xmind_path, assets_dir, ch_id)
                tree_source = "xmind"
            if not tree and (sub["id"], ch_num) in CURATED_TREES:
                tree = json.loads(json.dumps(CURATED_TREES[(sub["id"], ch_num)], ensure_ascii=False))
                _attach_cross_refs(ch_id, tree)
                tree_source = "curated"

            slides = []
            if os.path.isdir(slides_root):
                for d in sorted(os.listdir(slides_root)):
                    dp = os.path.join(slides_root, d)
                    if os.path.isdir(dp) and re.match(rf"^第{ch_num}章\b", d):
                        for f in sorted(os.listdir(dp)):
                            if not f.lower().endswith(".png"):
                                continue
                            m = re.match(r"^P(\d+)\s+(.*)\.png$", f, re.I)
                            pg, title = (m.group(1), m.group(2)) if m else ("", f[:-4])
                            fp = os.path.join(dp, f)
                            slides.append({
                                "id": f"{ch_id}-P{pg or len(slides)+1}",
                                "p": rel_url(fp),
                                "pg": f"P{pg}" if pg else "",
                                "t": title.replace("_", " "),
                            })
                        break

            callout = CHAPTER_CALLOUTS.get((sub["id"], ch_num))

            chapters_data.append({
                "id": ch_id,
                "sub": sub["id"],
                "subName": sub["name"],
                "subShort": sub["short"],
                "subIcon": sub["icon"],
                "subAccent": sub["accent"],
                "subSoftBg": sub["softBg"],
                "num": ch_num,
                "title": ch_title,
                "priority": is_priority,
                "mindmap": mindmap_info,
                "tree": tree,
                "treeSource": tree_source,
                "nodeCount": count_nodes(tree),
                "slides": slides,
                "callout": callout,
            })

        out_subjects.append({
            "id": sub["id"],
            "name": sub["name"],
            "short": sub["short"],
            "icon": sub["icon"],
            "accent": sub["accent"],
            "softBg": sub["softBg"],
            "chapters": chapters_data,
        })
    return out_subjects


STATIC_HTML = r"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>408 思维导图复习工作台（离线单页版）</title>
<style>
:root{
  --bg:#f4f6f9; --surface:#ffffff; --surface2:#f8fafc; --border:#e2e8f0; --border2:#cbd5e1;
  --text:#0f172a; --text2:#475569; --muted:#94a3b8;
  --primary:#2563eb; --primary-soft:#eff6ff;
  --amber:#d97706; --amber-soft:#fffbeb; --amber-border:#fde68a;
  --ok:#16a34a; --ok-soft:#f0fdf4; --warn:#ea580c; --warn-soft:#fff7ed;
  --err:#dc2626; --err-soft:#fef2f2;
  --shadow:0 1px 3px rgba(15,23,42,.06),0 1px 2px rgba(15,23,42,.04);
  --shadow-lg:0 12px 32px rgba(15,23,42,.12);
}
[data-theme="dark"]{
  --bg:#0b1120; --surface:#111827; --surface2:#1e293b; --border:#1f2937; --border2:#334155;
  --text:#f1f5f9; --text2:#cbd5e1; --muted:#64748b;
  --primary:#60a5fa; --primary-soft:rgba(37,99,235,.16);
  --amber:#fbbf24; --amber-soft:rgba(217,119,6,.14); --amber-border:rgba(251,191,36,.35);
  --ok:#4ade80; --ok-soft:rgba(22,163,74,.16); --warn:#fb923c; --warn-soft:rgba(234,88,12,.16);
  --err:#f87171; --err-soft:rgba(220,38,38,.16);
  --shadow:0 1px 3px rgba(0,0,0,.35); --shadow-lg:0 16px 40px rgba(0,0,0,.55);
}
*{box-sizing:border-box}
html,body{height:100%;margin:0;font-family:"Microsoft YaHei","PingFang SC",system-ui,sans-serif;background:var(--bg);color:var(--text);line-height:1.55}
button,input,select,textarea{font:inherit;color:inherit}
mark{background:var(--amber-border);color:var(--text);border-radius:3px;padding:0 2px}

.topbar{position:sticky;top:0;z-index:40;height:56px;background:var(--surface);border-bottom:1px solid var(--border);
  display:flex;align-items:center;gap:10px;padding:0 16px;box-shadow:var(--shadow)}
.brand{display:flex;align-items:center;gap:8px;font-weight:700;font-size:15.5px;white-space:nowrap;cursor:pointer}
.brand .logo{width:28px;height:28px;border-radius:7px;background:linear-gradient(135deg,#0f766e,#2563eb);color:#fff;display:grid;place-items:center;font-size:12.5px;font-weight:800}
.search-trigger{flex:1;min-width:120px;max-width:380px;display:flex;align-items:center;gap:8px;padding:6px 11px;border-radius:8px;
  border:1px solid var(--border);background:var(--surface2);color:var(--muted);cursor:pointer;font-size:12.5px;overflow:hidden}
.search-trigger > span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}
.search-trigger:hover{border-color:var(--primary);color:var(--text2)}
.search-trigger kbd{flex-shrink:0;font-size:11px;padding:1px 6px;border-radius:5px;border:1px solid var(--border2);background:var(--surface);color:var(--text2)}
.top-spacer{flex:1}
.stat-pill{display:flex;align-items:center;gap:8px;padding:5px 11px;border-radius:999px;background:var(--amber-soft);
  border:1px solid var(--amber-border);font-size:12px;color:var(--amber);font-weight:600;white-space:nowrap;cursor:pointer}
.stat-pill .bar{width:52px;height:6px;border-radius:99px;background:rgba(217,119,6,.2);overflow:hidden}
.stat-pill .bar i{display:block;height:100%;background:var(--amber);width:0;transition:width .25s}
.icon-btn{padding:6px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface);cursor:pointer;font-size:12.5px;display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.icon-btn:hover{border-color:var(--primary);background:var(--primary-soft)}
.icon-btn.primary{background:var(--primary);color:#fff;border-color:var(--primary)}
.icon-btn.on{background:var(--amber-soft);border-color:var(--amber-border);color:var(--amber);font-weight:700}

.layout{display:flex;min-height:calc(100vh - 56px)}
.sidebar{width:274px;flex-shrink:0;background:var(--surface);border-right:1px solid var(--border);
  padding:12px 10px 28px;overflow-y:auto;position:sticky;top:56px;height:calc(100vh - 56px)}
.side-group{margin-bottom:14px}
.side-label{font-size:11px;font-weight:700;letter-spacing:.04em;color:var(--muted);padding:4px 9px 5px;display:flex;justify-content:space-between}
.nav-item{display:flex;align-items:center;gap:7px;padding:7px 9px;border-radius:8px;cursor:pointer;font-size:13px;color:var(--text2);margin-bottom:2px;border:1px solid transparent}
.nav-item:hover{background:var(--surface2);color:var(--text)}
.nav-item.active{background:var(--primary-soft);color:var(--primary);font-weight:600;border-color:rgba(37,99,235,.22)}
.nav-item .dot{width:8px;height:8px;border-radius:50%;flex-shrink:0;background:var(--border2)}
.nav-item .dot.done{background:var(--ok)}
.nav-item .dot.fuzzy{background:var(--warn)}
.nav-item .name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
.nav-item .meta{font-size:11px;color:var(--muted);flex-shrink:0}
.tag-chip{font-size:10.5px;padding:1px 6px;border-radius:4px;font-weight:700;flex-shrink:0}
.tag-hot{background:var(--amber-soft);color:var(--amber)}
.tag-warn{background:var(--warn-soft);color:var(--warn)}
.tag-ok{background:var(--ok-soft);color:var(--ok)}

.main{flex:1;min-width:0;padding:20px 26px 56px;max-width:1440px;margin:0 auto;width:100%}
.hero{background:linear-gradient(135deg,rgba(15,118,110,.08),rgba(37,99,235,.08));border:1px solid var(--border);
  border-radius:14px;padding:18px 22px;margin-bottom:18px;display:flex;align-items:center;gap:18px;flex-wrap:wrap}
.hero h1{margin:0 0 5px;font-size:20px}
.hero p{margin:0;color:var(--text2);font-size:13px}
.hero-stats{display:flex;gap:10px;margin-left:auto;flex-wrap:wrap}
.kpi{background:var(--surface);border:1px solid var(--border);border-radius:11px;padding:9px 14px;min-width:104px;text-align:center}
.kpi b{display:block;font-size:19px;line-height:1.2}
.kpi span{font-size:11px;color:var(--muted)}
.section-title{font-size:14.5px;font-weight:700;margin:20px 0 11px;display:flex;align-items:center;gap:8px}
.dash-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(310px,1fr));gap:15px}
.ch-card{background:var(--surface);border:1px solid var(--border);border-radius:13px;overflow:hidden;box-shadow:var(--shadow);display:flex;flex-direction:column}
.ch-thumb{height:142px;background:var(--surface2);position:relative;overflow:hidden;cursor:pointer;border-bottom:1px solid var(--border)}
.ch-thumb img{width:100%;height:100%;object-fit:cover;object-position:center top}
.ch-thumb .badges{position:absolute;top:9px;left:9px;display:flex;gap:5px}
.ch-thumb .pill{font-size:10.5px;font-weight:700;padding:2px 7px;border-radius:999px;background:rgba(15,23,42,.74);color:#fff}
.ch-body{padding:12px 14px;flex:1;display:flex;flex-direction:column;gap:7px}
.ch-body h3{margin:0;font-size:15px;display:flex;align-items:center;justify-content:space-between;gap:6px}
.ch-meta{font-size:12px;color:var(--text2);display:flex;gap:10px;flex-wrap:wrap}
.ch-actions{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:auto;padding-top:5px}
.ch-actions button{padding:6px 5px;border-radius:7px;border:1px solid var(--border);background:var(--surface2);cursor:pointer;font-size:11.8px;font-weight:600}
.ch-actions button:hover{border-color:var(--primary);color:var(--primary);background:var(--primary-soft)}

.ch-header{background:var(--surface);border:1px solid var(--border);border-radius:13px;padding:14px 18px;margin-bottom:12px;box-shadow:var(--shadow)}
.ch-header-top{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.ch-header h1{margin:0;font-size:19px;flex:1;min-width:170px}
.status-group{display:inline-flex;border:1px solid var(--border);border-radius:8px;overflow:hidden;background:var(--surface2)}
.status-btn{border:0;background:transparent;padding:5px 10px;font-size:12px;cursor:pointer;color:var(--text2)}
.status-btn.on-none{background:var(--surface);color:var(--text);font-weight:600}
.status-btn.on-fuzzy{background:var(--warn-soft);color:var(--warn);font-weight:700}
.status-btn.on-done{background:var(--ok-soft);color:var(--ok);font-weight:700}
.note-box{margin-top:10px}
.note-head{font-size:12px;color:var(--text2);cursor:pointer;display:flex;align-items:center;gap:6px;user-select:none}
.note-ta{width:100%;margin-top:6px;padding:8px 10px;border-radius:8px;border:1px solid var(--border);background:var(--surface2);font-size:12.8px;resize:vertical;min-height:60px}
.note-ta:focus{outline:none;border-color:var(--primary);background:var(--surface)}

.callout{background:var(--amber-soft);border:1px solid var(--amber-border);border-radius:11px;margin-bottom:12px;overflow:hidden}
.callout-head{padding:10px 14px;display:flex;align-items:center;gap:8px;cursor:pointer;user-select:none}
.callout-head b{font-size:13.5px;color:var(--amber)}
.callout-body{padding:0 14px 11px;font-size:12.8px}
.callout-body ul{margin:0;padding-left:18px;display:grid;gap:4px}
.callout.collapsed .callout-body{display:none}

.tabs{display:flex;gap:7px;margin-bottom:12px;flex-wrap:wrap;align-items:center}
.tab-btn{padding:8px 14px;border-radius:9px;border:1px solid var(--border);background:var(--surface);cursor:pointer;font-size:13px;font-weight:600;color:var(--text2);display:inline-flex;align-items:center;gap:6px}
.tab-btn.active{background:var(--primary);color:#fff;border-color:var(--primary)}
.tab-btn .cnt{font-size:11px;padding:1px 6px;border-radius:999px;background:rgba(128,128,128,.16)}
.tab-btn.active .cnt{background:rgba(255,255,255,.22);color:#fff}

.pz-wrap{background:var(--surface);border:1px solid var(--border);border-radius:13px;overflow:hidden;box-shadow:var(--shadow)}
.pz-toolbar{display:flex;align-items:center;gap:7px;padding:8px 12px;border-bottom:1px solid var(--border);background:var(--surface2);flex-wrap:wrap;font-size:12px}
.pz-btn{padding:4px 9px;border-radius:6px;border:1px solid var(--border);background:var(--surface);cursor:pointer;font-size:12px}
.pz-btn:hover{border-color:var(--primary);color:var(--primary)}
.pz-stage{position:relative;height:70vh;min-height:460px;overflow:hidden;background:#eef2f7;cursor:grab;user-select:none;touch-action:none}
[data-theme="dark"] .pz-stage{background:#0f172a}
.pz-stage.grabbing{cursor:grabbing}
.pz-stage img{position:absolute;top:0;left:0;transform-origin:0 0;max-width:none;background:#fff;box-shadow:0 4px 20px rgba(0,0,0,.12)}
.pz-hint{position:absolute;bottom:10px;left:50%;transform:translateX(-50%);background:rgba(15,23,42,.72);color:#f8fafc;font-size:11.5px;padding:4px 12px;border-radius:999px;pointer-events:none}

.tree-panel{background:var(--surface);border:1px solid var(--border);border-radius:13px;padding:14px 16px;box-shadow:var(--shadow)}
.tree-controls{display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--border)}
.tree-controls input{padding:5px 10px;border-radius:7px;border:1px solid var(--border);background:var(--surface2);font-size:12.5px;min-width:180px}
.cloze-btn{border-color:var(--amber-border);background:var(--amber-soft);color:var(--amber);font-weight:700}
.cloze-btn.on{background:var(--amber);color:#fff;border-color:var(--amber)}
.mm-root-title{font-size:15px;font-weight:700;padding:9px 12px;border-radius:9px;background:var(--surface2);border:1px solid var(--border);margin-bottom:10px;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.mm-list{list-style:none;margin:0;padding:0}
.mm-list .mm-list{margin-left:16px;padding-left:12px;border-left:2px solid var(--border)}
.mm-node{margin:3px 0}
.mm-row{display:flex;align-items:flex-start;gap:7px;padding:4px 7px;border-radius:7px}
.mm-row:hover{background:var(--surface2)}
.mm-row.hl{background:var(--amber-soft);outline:1px solid var(--amber-border)}
.mm-toggle{width:19px;height:19px;border-radius:4px;border:1px solid var(--border2);background:var(--surface);color:var(--text2);display:inline-grid;place-items:center;font-size:11px;cursor:pointer;flex-shrink:0;margin-top:2px;user-select:none}
.mm-toggle.leaf{border-color:transparent;background:transparent;cursor:default;color:var(--muted)}
.mm-dot{width:10px;height:10px;border-radius:50%;border:2px solid var(--border2);background:transparent;cursor:pointer;flex-shrink:0;margin-top:6px}
.mm-dot[data-s="fuzzy"]{border-color:var(--warn);background:var(--warn)}
.mm-dot[data-s="done"]{border-color:var(--ok);background:var(--ok)}
.mm-content{flex:1;min-width:0}
.mm-text{font-size:13.5px;white-space:pre-wrap;word-break:break-word}
.mm-d1 > .mm-row .mm-text{font-size:14.5px;font-weight:700;color:var(--primary)}
.mm-d2 > .mm-row .mm-text{font-size:13.8px;font-weight:600}
.mm-ref-btn{font-size:11px;padding:1px 7px;border-radius:5px;border:1px solid var(--amber-border);background:var(--amber-soft);color:var(--amber);cursor:pointer;margin-left:6px;font-weight:600}
.mm-quick{display:none;gap:4px;margin-left:8px;vertical-align:middle}
.cloze-on .mm-row.is-revealed .mm-quick{display:inline-flex}
.mm-quick button{font-size:11px;padding:1px 6px;border-radius:5px;border:1px solid var(--border);background:var(--surface);cursor:pointer}
.mm-table{width:100%;border-collapse:collapse;margin:8px 0 4px;font-size:12.5px;background:var(--surface)}
.mm-table th,.mm-table td{border:1px solid var(--border);padding:6px 9px;text-align:left;vertical-align:top;white-space:pre-wrap}
.mm-table th{background:var(--surface2);font-weight:700}
.mm-img-thumb{margin-top:5px;max-height:130px;max-width:320px;border-radius:7px;border:1px solid var(--border);cursor:zoom-in;display:block;background:#fff}
.mm-cnt{font-size:11px;color:var(--muted);margin-left:5px}
.mm-node.collapsed > .mm-list{display:none}
.cloze-on .cloze-mask{background:var(--surface2);color:transparent;text-shadow:0 0 9px rgba(100,116,139,.65);border-radius:5px;padding:1px 6px;cursor:pointer;user-select:none;border:1px dashed var(--border2);display:inline-block}
.cloze-on .cloze-mask:hover{border-color:var(--amber)}
.cloze-on .cloze-mask.revealed{color:var(--text);text-shadow:none;background:var(--ok-soft);border-color:rgba(22,163,74,.35)}

.slides-bar{display:flex;align-items:center;gap:7px;margin-bottom:12px;flex-wrap:wrap}
.filter-pill{padding:4px 11px;border-radius:999px;border:1px solid var(--border);background:var(--surface);cursor:pointer;font-size:12px;color:var(--text2)}
.filter-pill.on{background:var(--primary);color:#fff;border-color:var(--primary)}
.slides-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:14px}
.slide-card{background:var(--surface);border:1px solid var(--border);border-radius:11px;overflow:hidden;box-shadow:var(--shadow);display:flex;flex-direction:column}
.slide-card .img-box{aspect-ratio:16/9;background:#0f172a;overflow:hidden;cursor:zoom-in}
.slide-card img{width:100%;height:100%;object-fit:contain;background:#fff;display:block}
.slide-foot{padding:8px 10px;display:flex;align-items:center;gap:7px;font-size:12px}
.slide-foot .pg{font-weight:700;color:var(--muted)}
.slide-foot .title{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mini-tag{border:1px solid var(--border);background:var(--surface2);border-radius:6px;padding:2px 7px;font-size:11px;cursor:pointer;flex-shrink:0}
.mini-tag.done{background:var(--ok-soft);color:var(--ok);border-color:rgba(22,163,74,.35)}
.mini-tag.fuzzy{background:var(--warn-soft);color:var(--warn);border-color:rgba(234,88,12,.35)}

.fuzzy-card{background:var(--surface);border:1px solid var(--border);border-radius:11px;padding:12px 15px;margin-bottom:9px;display:flex;align-items:flex-start;gap:10px;box-shadow:var(--shadow)}

.lb{position:fixed;inset:0;z-index:100;background:#0b0f17;color:#f1f5f9;display:none;flex-direction:column}
.lb.show{display:flex}
.lb-bar{display:flex;align-items:center;gap:8px;padding:9px 14px;background:#111827;border-bottom:1px solid #1f2937;font-size:12.5px;flex-wrap:wrap}
.lb-title{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:45vw}
.lb-btn{padding:4px 9px;border-radius:6px;border:1px solid #334155;background:#1e293b;color:#e2e8f0;cursor:pointer;font-size:12px}
.lb-btn:hover{border-color:#60a5fa;color:#fff}
.lb-btn.ok{background:rgba(22,163,74,.24);border-color:#22c55e;color:#86efac}
.lb-btn.warn{background:rgba(234,88,12,.24);border-color:#f97316;color:#fdba74}
.lb-stage{flex:1;position:relative;overflow:hidden;cursor:grab;user-select:none;touch-action:none}
.lb-stage.grabbing{cursor:grabbing}
.lb-stage img{position:absolute;top:0;left:0;transform-origin:0 0;max-width:none;background:#fff;box-shadow:0 8px 36px rgba(0,0,0,.6)}
.lb-nav{position:absolute;top:50%;transform:translateY(-50%);width:46px;height:74px;border:0;border-radius:9px;background:rgba(15,23,42,.55);color:#fff;font-size:32px;cursor:pointer;z-index:5;display:grid;place-items:center}
.lb-nav.prev{left:12px}.lb-nav.next{right:12px}
.lb-prog{height:3px;background:#1f2937}
.lb-prog i{display:block;height:100%;background:#3b82f6;width:0}
.lb-hint{position:absolute;bottom:10px;left:50%;transform:translateX(-50%);background:rgba(0,0,0,.68);color:#cbd5e1;font-size:11.5px;padding:4px 13px;border-radius:999px;pointer-events:none;white-space:nowrap}

.modal-bg{position:fixed;inset:0;z-index:90;background:rgba(15,23,42,.55);backdrop-filter:blur(3px);display:none;align-items:flex-start;justify-content:center;padding-top:8vh}
.modal-bg.show{display:flex}
.modal{width:min(740px,93vw);max-height:78vh;background:var(--surface);border:1px solid var(--border);border-radius:14px;box-shadow:var(--shadow-lg);display:flex;flex-direction:column;overflow:hidden}
.modal-head{padding:11px 15px;border-bottom:1px solid var(--border);display:flex;align-items:center;gap:9px}
.modal-head input{flex:1;border:0;background:transparent;font-size:14.5px;outline:none}
.modal-body{overflow-y:auto;padding:8px 10px 14px}
.s-item{padding:8px 11px;border-radius:8px;cursor:pointer;display:flex;align-items:center;gap:9px;border:1px solid transparent}
.s-item:hover,.s-item.sel{background:var(--primary-soft);border-color:rgba(37,99,235,.3)}
.s-path{font-size:11.5px;color:var(--muted)}
.s-title{font-size:13px;font-weight:600}
.empty{padding:36px 16px;text-align:center;color:var(--muted);font-size:13.5px}
</style>
</head>
<body>

<header class="topbar">
  <div class="brand" id="btnHome" title="回到重点抢救总览">
    <span class="logo">408</span>
    <span>思维导图复习工作台</span>
  </div>
  <div class="search-trigger" id="btnSearch">
    <span>🔍 全局搜索知识点 / 考点图 / 速览卡 / 我的笔记...</span>
    <kbd>Ctrl K</kbd>
  </div>
  <div class="top-spacer"></div>
  <div class="stat-pill" id="priorityPill" title="点击进入重点抢救总览">
    <span>🎯 重点章节</span>
    <span class="bar"><i id="priorityBar"></i></span>
    <span id="priorityPct">0/0</span>
  </div>
  <button class="icon-btn" id="btnImport" title="从 JSON 文件导入/恢复复习进度">📂 导入</button>
  <input type="file" id="fileImport" accept=".json,application/json" style="display:none">
  <button class="icon-btn" id="btnExport" title="导出本地复习进度备份 JSON">💾 备份</button>
  <button class="icon-btn" id="btnTheme" title="切换浅色/深色模式">🌙</button>
</header>

<div class="layout">
  <aside class="sidebar" id="sidebar"></aside>
  <main class="main" id="main"></main>
</div>

<div class="lb" id="lb">
  <div class="lb-bar">
    <span class="lb-title" id="lbTitle"></span>
    <span style="color:#94a3b8" id="lbCnt"></span>
    <span style="flex:1"></span>
    <button class="lb-btn" id="lbZoomOut">－</button>
    <span id="lbZoomPct" style="min-width:44px;text-align:center">100%</span>
    <button class="lb-btn" id="lbZoomIn">＋</button>
    <button class="lb-btn" id="lbFit">适应</button>
    <button class="lb-btn" id="lbOne">100%</button>
    <button class="lb-btn" id="lbMarkFuzzy" style="display:none">⚠️ 模糊 (2)</button>
    <button class="lb-btn" id="lbMarkDone" style="display:none">✅ 已会 (1)</button>
    <button class="lb-btn" id="lbClose">✕ 关闭 (Esc)</button>
  </div>
  <div class="lb-prog"><i id="lbProg"></i></div>
  <div class="lb-stage" id="lbStage">
    <button class="lb-nav prev" id="lbPrev">‹</button>
    <img id="lbImg" alt="" draggable="false">
    <button class="lb-nav next" id="lbNext">›</button>
    <div class="lb-hint">滚轮缩放 · 拖拽平移 · 双击复位 · ← → / 空格 翻页 · +/-/0 缩放 · 1 已会 · 2 模糊 · Esc 退出</div>
  </div>
</div>

<div class="modal-bg" id="searchModal">
  <div class="modal">
    <div class="modal-head">
      <span>🔍</span>
      <input id="searchInput" placeholder="搜索导图节点、对比表、王道考点图、速览卡与章节笔记（↑↓ 选择，Enter 跳转）...">
      <button class="icon-btn" id="searchClose">Esc</button>
    </div>
    <div class="modal-body" id="searchResults"></div>
  </div>
</div>

<script src="408思维导图数据.js"></script>
<script>
const SUBJECTS = window.SUBJECTS || [];
const ALL_CHAPTERS = SUBJECTS.flatMap(s => s.chapters);
const CHAPTER_MAP = Object.fromEntries(ALL_CHAPTERS.map(c => [c.id, c]));
const DEFAULT_PRIORITY_IDS = ALL_CHAPTERS.filter(c => c.priority).map(c => c.id);

const STORE_KEY = 'kaoyan408_review_v2';
let state = {
  theme: 'light',
  chapterStatus: {},
  chapterNotes: {},
  slideStatus: {},
  nodeStatus: {},
  reviewMeta: {},   // id -> {updatedAt: timestamp, count: number}
  priorityIds: null,
  lastView: { type: 'home' }
};
try {
  const saved = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
  if (saved && typeof saved === 'object') state = Object.assign(state, saved);
} catch(e){}
if (!Array.isArray(state.priorityIds)) state.priorityIds = [...DEFAULT_PRIORITY_IDS];

function getPriorityIds(){ return state.priorityIds.filter(id => CHAPTER_MAP[id]); }
function isPriority(chId){ return getPriorityIds().includes(chId); }
function saveState(){
  try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch(e){}
  updatePriorityStat();
}
function touchMeta(id){
  if (!state.reviewMeta) state.reviewMeta = {};
  const prev = state.reviewMeta[id] || { count: 0 };
  state.reviewMeta[id] = { updatedAt: Date.now(), count: prev.count + 1 };
}
function daysAgoBadge(id){
  const m = state.reviewMeta && state.reviewMeta[id];
  if (!m || !m.updatedAt) return '';
  const days = Math.floor((Date.now() - m.updatedAt) / 86400000);
  const txt = days === 0 ? '今天复习过' : `${days} 天前复习`;
  const overdue = days > 7;
  return `<span class="tag-chip ${overdue ? 'tag-warn' : 'tag-ok'}" title="累计标记 ${m.count} 次">${overdue ? '⏰ ' : ''}${txt}</span>`;
}

function encPath(p){ return p.split('/').map(encodeURIComponent).join('/'); }
function escHtml(s){ return String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m])); }
function highlightHtml(text, q){
  const safe = escHtml(text);
  if (!q) return safe;
  const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig');
  return safe.replace(re, m => `<mark>${m}</mark>`);
}
function subChipHtml(ch){
  return `<span class="tag-chip" style="background:${ch.subSoftBg};color:${ch.subAccent}">${escHtml(ch.subShort)}</span>`;
}

function applyTheme(){
  document.documentElement.setAttribute('data-theme', state.theme === 'dark' ? 'dark' : 'light');
  document.getElementById('btnTheme').textContent = state.theme === 'dark' ? '☀️' : '🌙';
}
applyTheme();
document.getElementById('btnTheme').onclick = () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; applyTheme(); saveState(); };

// Node lookup map + dynamic search index
const NODE_META = {}; // key -> {chId, title, crumb, table?}
function buildBaseIndex(){
  const arr = [];
  ALL_CHAPTERS.forEach(ch => {
    if (ch.tree) {
      (function walk(node, path, idxPath){
        const cur = path ? path + ' › ' + node.t : node.t;
        const key = ch.id + ':' + idxPath;
        NODE_META[key] = { chId: ch.id, title: node.t, crumb: cur, table: node.table || null };
        let extra = node.n || '';
        if (node.table) extra += ' ' + node.table.headers.join(' ') + ' ' + node.table.rows.map(r => r.join(' ')).join(' ');
        arr.push({ kind: 'node', chId: ch.id, ch, text: node.t, path: cur, key, lower: (node.t + ' ' + extra).toLowerCase() });
        (node.c || []).forEach((k, i) => walk(k, cur, idxPath + '.' + i));
      })(ch.tree, '', '0');
    }
    ch.slides.forEach((sl, idx) => {
      arr.push({ kind: 'slide', chId: ch.id, ch, text: (sl.pg ? sl.pg + ' ' : '') + sl.t, path: ch.subName + ' › ' + ch.title + ' › 王道考点图', slideIdx: idx, lower: (sl.pg + ' ' + sl.t).toLowerCase() });
    });
    if (ch.callout && ch.callout.items) {
      ch.callout.items.forEach(it => {
        arr.push({ kind: 'callout', chId: ch.id, ch, text: it, path: ch.subName + ' › ' + ch.title + ' › 必背防错卡', lower: it.toLowerCase() });
      });
    }
  });
  return arr;
}
const BASE_SEARCH_INDEX = buildBaseIndex();

let currentView = { type: 'home' };
let clozeOn = false, onlyFuzzyNodes = false, hideInlineImgs = false;

function getChStatus(id){ return state.chapterStatus[id] || 'none'; }
function getSlideStatus(id){ return state.slideStatus[id] || 'none'; }
function getNodeStatus(k){ return state.nodeStatus[k] || 'none'; }
function getFuzzyNodeKeys(){ return Object.keys(state.nodeStatus || {}).filter(k => state.nodeStatus[k] === 'fuzzy' && NODE_META[k]); }
function getFuzzySlides(){
  const out = [];
  ALL_CHAPTERS.forEach(ch => ch.slides.forEach((s, idx) => { if (getSlideStatus(s.id) === 'fuzzy') out.push({ ch, s, idx }); }));
  return out;
}

function updatePriorityStat(){
  const pids = getPriorityIds();
  const done = pids.filter(id => getChStatus(id) === 'done').length;
  const pct = pids.length ? Math.round(done / pids.length * 100) : 0;
  document.getElementById('priorityBar').style.width = pct + '%';
  document.getElementById('priorityPct').textContent = done + '/' + pids.length;
}

function renderSidebar(){
  const sb = document.getElementById('sidebar');
  const pids = getPriorityIds();
  const fuzzyTotal = getFuzzyNodeKeys().length + getFuzzySlides().length;
  let html = `
    <div class="side-group">
      <div class="side-label"><span>🎯 重点抢救</span><span>${pids.length} 章</span></div>
      <div class="nav-item ${currentView.type==='home'?'active':''}" data-nav="home">
        <span>🏠</span><span class="name">重点抢救总览</span><span class="tag-chip tag-hot">首页</span>
      </div>
      <div class="nav-item ${currentView.type==='fuzzy'?'active':''}" data-nav="fuzzy">
        <span>⚠️</span><span class="name">模糊点集中消灭</span><span class="tag-chip ${fuzzyTotal?'tag-warn':'tag-ok'}">${fuzzyTotal}</span>
      </div>`;
  pids.forEach(id => {
    const ch = CHAPTER_MAP[id]; if (!ch) return;
    const active = currentView.type === 'chapter' && currentView.chId === ch.id;
    html += `<div class="nav-item ${active?'active':''}" data-ch="${ch.id}">
      <span class="dot ${getChStatus(ch.id)}"></span>${subChipHtml(ch)}<span class="name">${escHtml(ch.title)}</span>
    </div>`;
  });
  html += `</div>`;

  SUBJECTS.forEach(sub => {
    const doneCnt = sub.chapters.filter(c => getChStatus(c.id) === 'done').length;
    html += `<div class="side-group">
      <div class="side-label"><span>${escHtml(sub.icon || '📘')} ${escHtml(sub.name)}</span><span>${doneCnt}/${sub.chapters.length}</span></div>`;
    sub.chapters.forEach(ch => {
      const active = currentView.type === 'chapter' && currentView.chId === ch.id;
      html += `<div class="nav-item ${active?'active':''}" data-ch="${ch.id}">
        <span class="dot ${getChStatus(ch.id)}"></span><span class="name">${escHtml(ch.title)}</span><span class="meta">${ch.slides.length}图</span>
      </div>`;
    });
    html += `</div>`;
  });
  sb.innerHTML = html;
  sb.querySelectorAll('[data-nav="home"]').forEach(el => el.onclick = openHome);
  sb.querySelectorAll('[data-nav="fuzzy"]').forEach(el => el.onclick = openFuzzyView);
  sb.querySelectorAll('[data-ch]').forEach(el => el.onclick = () => openChapter(el.dataset.ch, 'mindmap'));
}

function openHome(){
  currentView = { type: 'home' };
  renderSidebar();
  const pids = getPriorityIds();
  const pChs = pids.map(id => CHAPTER_MAP[id]).filter(Boolean);
  const restChs = ALL_CHAPTERS.filter(c => !pids.includes(c.id));
  const totalSlides = ALL_CHAPTERS.reduce((a, c) => a + c.slides.length, 0);
  const totalNodes = ALL_CHAPTERS.reduce((a, c) => a + c.nodeCount, 0);
  const pDone = pids.filter(id => getChStatus(id) === 'done').length;
  const fuzzyTotal = getFuzzyNodeKeys().length + getFuzzySlides().length;
  const lastCh = state.lastView && state.lastView.type === 'chapter' ? CHAPTER_MAP[state.lastView.chId] : null;

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="hero">
      <div>
        <h1>🎯 408 思维导图复习工作台</h1>
        <p>整合 <b>${ALL_CHAPTERS.length} 章高清整章导图</b> + <b>${totalNodes} 节点交互挖空大纲（含对比表格）</b> + <b>${totalSlides} 张王道逐讲考点图</b>。数据独立存放于 <code>408思维导图数据.js</code>，随时可扩展全四科。</p>
        ${lastCh ? `<div style="margin-top:10px"><button class="icon-btn primary" id="btnResumeLast">▶ 继续上次复习：${escHtml(lastCh.subShort + ' · ' + lastCh.title)}</button></div>` : ''}
      </div>
      <div class="hero-stats">
        <div class="kpi"><b style="color:var(--amber)">${pDone} / ${pids.length}</b><span>重点章已掌握</span></div>
        <div class="kpi" style="cursor:pointer" id="kpiFuzzy"><b style="color:var(--warn)">${fuzzyTotal}</b><span>待消灭模糊点</span></div>
        <div class="kpi"><b>${totalNodes}</b><span>导图知识节点</span></div>
        <div class="kpi"><b>${totalSlides}</b><span>逐讲考点图</span></div>
      </div>
    </div>
    <div class="section-title">🔥 当前重点抢救（${pChs.length} 章 · 可在任意章节页头用「⭐ 设为重点」动态调整）</div>
    <div class="dash-grid">${pChs.length ? pChs.map(renderDashCard).join('') : '<div class="empty">暂未设置重点章节，进入任意章节点击「⭐ 设为重点」即可置顶。</div>'}</div>
    <div class="section-title">📚 其余已整理章节（${restChs.length} 章）</div>
    <div class="dash-grid">${restChs.map(renderDashCard).join('')}</div>
  `;
  if (lastCh) document.getElementById('btnResumeLast').onclick = () => openChapter(lastCh.id, state.lastView.tab || 'mindmap');
  document.getElementById('kpiFuzzy').onclick = openFuzzyView;
  main.querySelectorAll('[data-open]').forEach(el => el.onclick = () => openChapter(el.dataset.open, el.dataset.tab || 'mindmap'));
  window.scrollTo({ top: 0 });
}

function renderDashCard(ch){
  const st = getChStatus(ch.id);
  const stText = st === 'done' ? '✅ 已掌握' : st === 'fuzzy' ? '⚠️ 模糊' : '○ 待复习';
  const thumb = ch.mindmap ? encPath(ch.mindmap.thumb) : '';
  const doneSlides = ch.slides.filter(s => getSlideStatus(s.id) === 'done').length;
  return `
    <div class="ch-card">
      <div class="ch-thumb" data-open="${ch.id}" data-tab="mindmap">
        ${thumb ? `<img loading="lazy" src="${thumb}" alt="${escHtml(ch.title)}">` : ''}
        <div class="badges">
          <span class="pill" style="background:${ch.subAccent}">${escHtml(ch.subName)}</span>
          ${isPriority(ch.id) ? '<span class="pill" style="background:var(--amber)">⭐ 重点</span>' : ''}
        </div>
      </div>
      <div class="ch-body">
        <h3><span>${escHtml(ch.title)}</span><span class="mini-tag ${st}">${stText}</span></h3>
        <div class="ch-meta"><span>🧠 ${ch.nodeCount} 节点</span><span>🗂️ ${doneSlides}/${ch.slides.length} 讲</span>${daysAgoBadge(ch.id)}</div>
        <div class="ch-actions">
          <button data-open="${ch.id}" data-tab="mindmap">🗺️ 高清导图</button>
          <button data-open="${ch.id}" data-tab="tree">🧠 挖空背诵</button>
          <button data-open="${ch.id}" data-tab="slides">🗂️ 逐讲考点</button>
        </div>
      </div>
    </div>`;
}

// P2-1: Global Fuzzy Elimination View
let fuzzySubFilter = 'all';
function openFuzzyView(){
  currentView = { type: 'fuzzy' };
  renderSidebar();
  const allNodes = getFuzzyNodeKeys().map(k => ({ key: k, ...NODE_META[k], ch: CHAPTER_MAP[NODE_META[k].chId] }));
  const allSlides = getFuzzySlides();
  const fNodes = allNodes.filter(n => fuzzySubFilter === 'all' || n.ch.sub === fuzzySubFilter);
  const fSlides = allSlides.filter(x => fuzzySubFilter === 'all' || x.ch.sub === fuzzySubFilter);

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="ch-header">
      <div class="ch-header-top">
        <span class="tag-chip tag-warn">全局集中消灭</span>
        <h1>⚠️ 模糊点集中消灭（${allNodes.length} 个导图节点 · ${allSlides.length} 张考点图）</h1>
      </div>
      <div class="slides-bar" style="margin:10px 0 0">
        <button class="filter-pill ${fuzzySubFilter==='all'?'on':''}" data-fs="all">全部科目</button>
        ${SUBJECTS.map(s => `<button class="filter-pill ${fuzzySubFilter===s.id?'on':''}" data-fs="${s.id}">${escHtml(s.icon)} ${escHtml(s.name)}</button>`).join('')}
        <span style="flex:1"></span>
        ${fSlides.length ? `<button class="icon-btn primary" id="btnReviewFuzzySlides">📖 翻页连刷全部模糊考点图 (${fSlides.length})</button>` : ''}
      </div>
    </div>
    <div class="section-title">🧠 模糊大纲节点（${fNodes.length}）</div>
    ${fNodes.length ? fNodes.map(n => `
      <div class="fuzzy-card">
        <div style="flex:1;min-width:0">
          <div style="font-size:12px;color:var(--muted);margin-bottom:3px">${subChipHtml(n.ch)} ${escHtml(n.crumb)}</div>
          <div style="font-weight:600;font-size:14px">${escHtml(n.title)}</div>
        </div>
        <button class="icon-btn" data-jump-node="${escHtml(n.key)}" data-jch="${n.chId}">定位导图</button>
        <button class="icon-btn primary" data-clear-node="${escHtml(n.key)}">✅ 已会</button>
      </div>`).join('') : '<div class="empty">当前筛选下没有模糊的大纲节点！</div>'}
    <div class="section-title">🗂️ 模糊王道考点图（${fSlides.length}）</div>
    ${fSlides.length ? `<div class="slides-grid">${fSlides.map((x, idx) => `
      <div class="slide-card">
        <div class="img-box" data-fsi="${idx}"><img loading="lazy" src="${encPath(x.s.p)}" alt="${escHtml(x.s.t)}"></div>
        <div class="slide-foot">
          ${subChipHtml(x.ch)}<span class="title">${escHtml(x.s.pg + ' ' + x.s.t)}</span>
          <button class="mini-tag done" data-clear-slide="${escHtml(x.s.id)}">✅ 已会</button>
        </div>
      </div>`).join('')}</div>` : '<div class="empty">当前筛选下没有模糊的王道考点图！</div>'}
  `;
  main.querySelectorAll('[data-fs]').forEach(b => b.onclick = () => { fuzzySubFilter = b.dataset.fs; openFuzzyView(); });
  main.querySelectorAll('[data-jump-node]').forEach(b => b.onclick = () => openChapter(b.dataset.jch, 'tree', { hlKey: b.dataset.jumpNode }));
  main.querySelectorAll('[data-clear-node]').forEach(b => b.onclick = () => { state.nodeStatus[b.dataset.clearNode] = 'done'; touchMeta(b.dataset.clearNode); saveState(); openFuzzyView(); });
  main.querySelectorAll('[data-clear-slide]').forEach(b => b.onclick = () => { state.slideStatus[b.dataset.clearSlide] = 'done'; touchMeta(b.dataset.clearSlide); saveState(); openFuzzyView(); });
  const openFSlides = i => openLightbox(fSlides.map(x => ({ src: x.s.p, title: `${x.ch.subShort} · ${x.s.pg} ${x.s.t}`, slideId: x.s.id })), i, openFuzzyView);
  main.querySelectorAll('[data-fsi]').forEach(el => el.onclick = () => openFSlides(parseInt(el.dataset.fsi, 10)));
  if (document.getElementById('btnReviewFuzzySlides')) document.getElementById('btnReviewFuzzySlides').onclick = () => openFSlides(0);
}

// Pan & Zoom
function createPanZoom(stageEl, imgEl, onZoomChange){
  let scale = 1, tx = 0, ty = 0, dragging = false, sx = 0, sy = 0, stx = 0, sty = 0;
  function apply(){ imgEl.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`; if (onZoomChange) onZoomChange(scale); }
  function fit(){
    const sw = stageEl.clientWidth, sh = stageEl.clientHeight, iw = imgEl.naturalWidth || 1, ih = imgEl.naturalHeight || 1;
    if (!sw || !sh) return;
    scale = Math.min((sw - (sw > 720 ? 110 : 24)) / iw, (sh - 24) / ih, 1);
    tx = (sw - iw * scale) / 2; ty = (sh - ih * scale) / 2; apply();
  }
  function fitWidth(){
    const sw = stageEl.clientWidth, sh = stageEl.clientHeight, iw = imgEl.naturalWidth || 1, ih = imgEl.naturalHeight || 1;
    if (!sw || !sh) return;
    scale = Math.min((sw - 24) / iw, 1.15);
    tx = (sw - iw * scale) / 2; ty = ih * scale > sh ? 12 : (sh - ih * scale) / 2; apply();
  }
  function smartFit(){ const iw = imgEl.naturalWidth || 1, ih = imgEl.naturalHeight || 1; if (ih / iw > 1.65) fitWidth(); else fit(); }
  function setZoom(ns, cx, cy){
    const r = stageEl.getBoundingClientRect();
    const px = cx !== undefined ? cx - r.left : r.width / 2, py = cy !== undefined ? cy - r.top : r.height / 2;
    ns = Math.max(0.08, Math.min(6, ns)); const k = ns / scale;
    tx = px - (px - tx) * k; ty = py - (py - ty) * k; scale = ns; apply();
  }
  stageEl.onwheel = e => { e.preventDefault(); setZoom(scale * (e.deltaY < 0 ? 1.18 : 1 / 1.18), e.clientX, e.clientY); };
  stageEl.onpointerdown = e => { if (e.target.closest('button')) return; dragging = true; sx = e.clientX; sy = e.clientY; stx = tx; sty = ty; stageEl.classList.add('grabbing'); try{stageEl.setPointerCapture(e.pointerId);}catch(err){} };
  stageEl.onpointermove = e => { if (!dragging) return; tx = stx + (e.clientX - sx); ty = sty + (e.clientY - sy); apply(); };
  const end = () => { dragging = false; stageEl.classList.remove('grabbing'); };
  stageEl.onpointerup = end; stageEl.onpointercancel = end;
  stageEl.ondblclick = e => { if (e.target.closest('button')) return; if (scale < 0.75) setZoom(Math.min(1, scale * 2.2), e.clientX, e.clientY); else smartFit(); };
  return { fit, fitWidth, smartFit, setZoom, zoomIn: () => setZoom(scale * 1.28), zoomOut: () => setZoom(scale / 1.28), oneToOne: () => setZoom(1) };
}

function openChapter(chId, tab = 'mindmap', opts = {}){
  const ch = CHAPTER_MAP[chId]; if (!ch) return openHome();
  currentView = { type: 'chapter', chId, tab, hlKey: opts.hlKey || null, slideFilter: opts.slideFilter || 'all' };
  state.lastView = { type: 'chapter', chId, tab };
  saveState(); renderSidebar();

  const chIdx = ALL_CHAPTERS.findIndex(c => c.id === chId);
  const prevCh = ALL_CHAPTERS[chIdx - 1], nextCh = ALL_CHAPTERS[chIdx + 1];
  const st = getChStatus(chId);
  const noteVal = state.chapterNotes[chId] || '';
  const isP = isPriority(chId);

  const main = document.getElementById('main');
  main.innerHTML = `
    <div class="ch-header">
      <div class="ch-header-top">
        <span class="tag-chip" style="background:${ch.subSoftBg};color:${ch.subAccent};font-size:12px;padding:3px 8px">${escHtml(ch.subIcon)} ${escHtml(ch.subName)}</span>
        <button class="icon-btn ${isP?'on':''}" id="btnTogglePriority" title="动态加入/移出重点抢救列表">${isP ? '⭐ 已设为重点' : '☆ 设为重点'}</button>
        <h1>${escHtml(ch.title)}</h1>
        <span id="chDaysBadge">${daysAgoBadge(chId)}</span>
        <div class="status-group" id="chStatusGroup">
          <button class="status-btn ${st==='none'?'on-none':''}" data-st="none">○ 待复习</button>
          <button class="status-btn ${st==='fuzzy'?'on-fuzzy':''}" data-st="fuzzy">⚠️ 模糊</button>
          <button class="status-btn ${st==='done'?'on-done':''}" data-st="done">✅ 已掌握</button>
        </div>
        ${prevCh ? `<button class="icon-btn" id="btnPrevCh">‹ 上一章</button>` : ''}
        ${nextCh ? `<button class="icon-btn" id="btnNextCh">下一章 ›</button>` : ''}
      </div>
      <div class="note-box">
        <div class="note-head" id="noteToggle">📝 本章多行笔记（${noteVal ? noteVal.length + ' 字' : '点击展开记录卡点/真题号'}）▾</div>
        <textarea id="chNoteInput" class="note-ta" style="${noteVal ? '' : 'display:none'}" placeholder="记录本章卡点、王道书页、错题号与个人总结（支持全局搜索）...">${escHtml(noteVal)}</textarea>
      </div>
    </div>

    ${ch.callout ? `
    <div class="callout" id="chCallout">
      <div class="callout-head" id="chCalloutHead"><span>⚡</span><b>${escHtml(ch.callout.title)}</b><span style="margin-left:auto;font-size:12px;color:var(--text2)">折叠 / 展开 ▾</span></div>
      <div class="callout-body"><ul>${ch.callout.items.map(it => `<li>${escHtml(it)}</li>`).join('')}</ul></div>
    </div>` : ''}

    <div class="tabs">
      <button class="tab-btn ${tab==='mindmap'?'active':''}" data-tab="mindmap">🗺️ 整章高清思维导图 ${ch.mindmap?`<span class="cnt">${ch.mindmap.mb}MB</span>`:''}</button>
      <button class="tab-btn ${tab==='tree'?'active':''}" data-tab="tree">🧠 交互导图 & 闭卷挖空 <span class="cnt">${ch.nodeCount} 节点</span></button>
      <button class="tab-btn ${tab==='slides'?'active':''}" data-tab="slides">🗂️ 王道逐讲考点图 <span class="cnt">${ch.slides.length} 张</span></button>
    </div>
    <div id="tabBody"></div>
  `;

  // P0-2: Surgical status update — NO full page/tabBody rebuild!
  main.querySelectorAll('#chStatusGroup button').forEach(b => {
    b.onclick = () => {
      const nextSt = b.dataset.st;
      state.chapterStatus[chId] = nextSt;
      touchMeta(chId);
      saveState();
      main.querySelectorAll('#chStatusGroup button').forEach(x => {
        x.classList.remove('on-none', 'on-fuzzy', 'on-done');
        if (x.dataset.st === nextSt) x.classList.add('on-' + nextSt);
      });
      document.getElementById('chDaysBadge').innerHTML = daysAgoBadge(chId);
      renderSidebar();
    };
  });
  // P1-2: Dynamic priority toggle without destroying tabBody
  document.getElementById('btnTogglePriority').onclick = e => {
    const idx = state.priorityIds.indexOf(chId);
    if (idx >= 0) state.priorityIds.splice(idx, 1); else state.priorityIds.push(chId);
    saveState();
    const nowP = isPriority(chId);
    e.currentTarget.classList.toggle('on', nowP);
    e.currentTarget.textContent = nowP ? '⭐ 已设为重点' : '☆ 设为重点';
    renderSidebar();
  };
  document.getElementById('noteToggle').onclick = () => {
    const ta = document.getElementById('chNoteInput');
    ta.style.display = ta.style.display === 'none' ? '' : 'none';
    if (ta.style.display !== 'none') ta.focus();
  };
  document.getElementById('chNoteInput').addEventListener('input', e => {
    state.chapterNotes[chId] = e.target.value;
    document.getElementById('noteToggle').textContent = `📝 本章多行笔记（${e.target.value ? e.target.value.length + ' 字' : '点击展开记录卡点/真题号'}）▾`;
    saveState();
  });
  if (document.getElementById('chCalloutHead')) document.getElementById('chCalloutHead').onclick = () => document.getElementById('chCallout').classList.toggle('collapsed');
  if (prevCh) document.getElementById('btnPrevCh').onclick = () => openChapter(prevCh.id, currentView.tab);
  if (nextCh) document.getElementById('btnNextCh').onclick = () => openChapter(nextCh.id, currentView.tab);
  main.querySelectorAll('.tab-btn').forEach(b => b.onclick = () => openChapter(chId, b.dataset.tab));

  if (tab === 'mindmap') renderMindmapTab(ch);
  else if (tab === 'tree') renderTreeTab(ch, opts.hlKey, opts.queryFilter);
  else renderSlidesTab(ch, opts.openSlideIdx);

  if (!opts.hlKey) window.scrollTo({ top: 0 });
}

function renderMindmapTab(ch){
  const body = document.getElementById('tabBody');
  if (!ch.mindmap) { body.innerHTML = `<div class="empty">本章暂无整章 PNG 导图。</div>`; return; }
  body.innerHTML = `
    <div class="pz-wrap">
      <div class="pz-toolbar">
        <span><b>${escHtml(ch.mindmap.name)}</b> · ${ch.mindmap.w}×${ch.mindmap.h} px (${ch.mindmap.mb} MB)</span>
        <span style="flex:1"></span>
        <button class="pz-btn" id="pzOut">－</button><span id="pzPct" style="min-width:44px;text-align:center">100%</span><button class="pz-btn" id="pzIn">＋</button>
        <button class="pz-btn" id="pzFit">适应窗口</button><button class="pz-btn" id="pzFitW">适应宽度</button><button class="pz-btn" id="pzOne">100%</button>
        <button class="icon-btn primary" id="pzFull">⛶ 全屏看图</button>
      </div>
      <div class="pz-stage" id="pzStage">
        <img id="pzImg" src="${encPath(ch.mindmap.src)}" alt="${escHtml(ch.title)}" draggable="false">
        <div class="pz-hint">滚轮缩放 · 拖拽平移 · 双击放大/复位</div>
      </div>
    </div>`;
  const pz = createPanZoom(document.getElementById('pzStage'), document.getElementById('pzImg'), s => { document.getElementById('pzPct').textContent = Math.round(s * 100) + '%'; });
  const im = document.getElementById('pzImg');
  im.onload = () => pz.smartFit();
  if (im.complete && im.naturalWidth) pz.smartFit();
  document.getElementById('pzIn').onclick = pz.zoomIn; document.getElementById('pzOut').onclick = pz.zoomOut;
  document.getElementById('pzFit').onclick = pz.fit; document.getElementById('pzFitW').onclick = pz.fitWidth; document.getElementById('pzOne').onclick = pz.oneToOne;
  document.getElementById('pzFull').onclick = () => openLightbox([{ src: ch.mindmap.src, title: ch.subName + ' · ' + ch.title }], 0);
}

// P2-2: Smart Cloze formatting (skips [配图], splits "概念：解释" even on non-leaf nodes!)
function renderNodeTextHtml(title, isLeaf){
  if (title === '[配图]') return `<span class="mm-text">${escHtml(title)}</span>`;
  const m = title.match(/^([^：:\n]{1,28}[：:])([\s\S]+)$/);
  if (m) {
    return `<span class="mm-text">${escHtml(m[1])}<span class="cloze-mask">${escHtml(m[2])}</span></span>`;
  }
  if (isLeaf) return `<span class="mm-text cloze-mask">${escHtml(title)}</span>`;
  return `<span class="mm-text">${escHtml(title)}</span>`;
}

function renderTableHtml(tbl){
  return `<table class="mm-table"><thead><tr>${tbl.headers.map(h => `<th>${escHtml(h)}</th>`).join('')}</tr></thead>
    <tbody>${tbl.rows.map(r => `<tr>${r.map((c, ci) => ci === 0 ? `<td><b>${escHtml(c)}</b></td>` : `<td><span class="cloze-mask">${escHtml(c)}</span></td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function renderTreeTab(ch, hlKey, queryFilter){
  const body = document.getElementById('tabBody');
  if (!ch.tree) { body.innerHTML = `<div class="empty">本章暂无结构化思维导图。</div>`; return; }
  body.innerHTML = `
    <div class="tree-panel ${clozeOn?'cloze-on':''}" id="treePanel">
      <div class="tree-controls">
        <button class="icon-btn" id="tLvl1">仅看骨架</button>
        <button class="icon-btn" id="tLvl2">展开 2 层</button>
        <button class="icon-btn" id="tAll">全部展开</button>
        <button class="icon-btn" id="tCol">全部折叠</button>
        <button class="icon-btn cloze-btn ${clozeOn?'on':''}" id="tCloze">${clozeOn ? '👁️ 退出闭卷挖空' : '🙈 开启闭卷挖空'}</button>
        <button class="icon-btn ${onlyFuzzyNodes?'primary':''}" id="tFuzzy">⚠️ 只看模糊</button>
        <button class="icon-btn" id="tToggleImg">${hideInlineImgs ? '🖼️ 显示配图' : '🖼️ 隐藏配图'}</button>
        <input id="tFilter" value="${escHtml(queryFilter || '')}" placeholder="在本章导图中筛选...">
      </div>
      <div class="mm-root-title">
        <span>🧠 ${escHtml(ch.tree.t)}</span>
        <span style="font-size:12px;font-weight:400;color:var(--text2)">挖空模式自动隐藏叶子节点与「冒号后解释」· 对比表已还原为标准表格</span>
      </div>
      <div id="treeMount"></div>
    </div>`;

  const mount = document.getElementById('treeMount');
  function buildHtml(nodes, depth, prefix){
    if (!nodes || !nodes.length) return '';
    return '<ul class="mm-list">' + nodes.map((node, i) => {
      const key = ch.id + ':' + prefix + '.' + i;
      const kids = node.c || [];
      const hasKids = kids.length > 0;
      const st = getNodeStatus(key);
      const collapsed = (depth >= 2 && hasKids) ? 'collapsed' : '';
      const imgHtml = (node.i && !hideInlineImgs) ? `<img class="mm-img-thumb" loading="lazy" src="${encPath(node.i)}" data-zoom="${escHtml(node.i)}" data-zt="${escHtml(node.t)}">` : '';
      const tblHtml = node.table ? renderTableHtml(node.table) : '';
      const refHtml = node.ref ? `<button class="mm-ref-btn" data-ref-ch="${escHtml(node.ref.chId)}" data-ref-q="${escHtml(node.ref.q || '')}">🔗 ${escHtml(node.ref.label)}</button>` : '';
      return `<li class="mm-node ${depth <= 2 ? 'mm-d' + depth : ''} ${collapsed}" data-depth="${depth}" data-key="${key}">
        <div class="mm-row ${hlKey === key ? 'hl' : ''}">
          <span class="mm-toggle ${hasKids?'':'leaf'}" data-act="toggle">${hasKids ? (collapsed?'▸':'▾') : '•'}</span>
          <span class="mm-dot" data-act="mark" data-key="${key}" data-s="${st}" title="未标 → 模糊 → 已会"></span>
          <div class="mm-content">
            ${renderNodeTextHtml(node.t, !hasKids && !node.table)}
            ${hasKids ? `<span class="mm-cnt">(${kids.length})</span>` : ''}${refHtml}
            <span class="mm-quick"><button data-qmark="${key}" data-qst="fuzzy">⚠️ 模糊</button><button data-qmark="${key}" data-qst="done">✅ 已会</button></span>
            ${tblHtml}${imgHtml}
          </div>
        </div>
        ${hasKids ? buildHtml(kids, depth + 1, prefix + '.' + i) : ''}
      </li>`;
    }).join('') + '</ul>';
  }
  mount.innerHTML = buildHtml(ch.tree.c || [], 1, '0');

  function setExpandDepth(maxD){
    mount.querySelectorAll('.mm-node').forEach(li => {
      const d = parseInt(li.dataset.depth, 10);
      const tgl = li.querySelector(':scope > .mm-row > .mm-toggle');
      if (!tgl || tgl.classList.contains('leaf')) return;
      const c = d >= maxD;
      li.classList.toggle('collapsed', c);
      tgl.textContent = c ? '▸' : '▾';
    });
  }

  function applyTreeFilter(forceShowKey){
    const q = document.getElementById('tFilter').value.trim().toLowerCase();
    const nodes = Array.from(mount.querySelectorAll('.mm-node'));
    if (!q && !onlyFuzzyNodes) { nodes.forEach(li => li.style.display = ''); return; }
    const keep = new Set();
    nodes.forEach(li => {
      const txt = (li.querySelector(':scope > .mm-row')?.textContent || '').toLowerCase();
      const k = li.dataset.key;
      const hit = (forceShowKey && k === forceShowKey) || ((!q || txt.includes(q)) && (!onlyFuzzyNodes || getNodeStatus(k) === 'fuzzy'));
      if (hit) {
        let cur = li;
        while (cur && cur.classList.contains('mm-node')) {
          keep.add(cur); cur.classList.remove('collapsed');
          const tgl = cur.querySelector(':scope > .mm-row > .mm-toggle');
          if (tgl && !tgl.classList.contains('leaf')) tgl.textContent = '▾';
          cur = cur.parentElement?.closest('.mm-node');
        }
      }
    });
    nodes.forEach(li => li.style.display = keep.has(li) ? '' : 'none');
  }

  // P0-3: Sync global clozeOn & onlyFuzzyNodes immediately on chapter entry
  if (clozeOn) setExpandDepth(99);
  if (onlyFuzzyNodes || queryFilter) applyTreeFilter(hlKey);

  // P0-4: Expand ONLY ancestors of hlKey (do not expand whole chapter!)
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
      const k = dot.dataset.key, cur = getNodeStatus(k);
      const nxt = cur === 'none' ? 'fuzzy' : cur === 'fuzzy' ? 'done' : 'none';
      state.nodeStatus[k] = nxt; touchMeta(k); dot.dataset.s = nxt;
      saveState(); renderSidebar();
      if (onlyFuzzyNodes) applyTreeFilter();
      return;
    }
    const qm = e.target.closest('[data-qmark]');
    if (qm) {
      const k = qm.dataset.qmark, nxt = qm.dataset.qst;
      state.nodeStatus[k] = nxt; touchMeta(k);
      const d = mount.querySelector(`.mm-dot[data-key="${CSS.escape(k)}"]`);
      if (d) d.dataset.s = nxt;
      saveState(); renderSidebar();
      return;
    }
    const refBtn = e.target.closest('[data-ref-ch]');
    if (refBtn) { openChapter(refBtn.dataset.refCh, 'tree', { queryFilter: refBtn.dataset.refQ }); return; }
    const img = e.target.closest('[data-zoom]');
    if (img) { openLightbox([{ src: img.dataset.zoom, title: img.dataset.zt || '导图配图' }], 0); return; }
    const mask = e.target.closest('.cloze-mask');
    if (mask && clozeOn) {
      mask.classList.toggle('revealed');
      mask.closest('.mm-row')?.classList.toggle('is-revealed', mask.classList.contains('revealed'));
    }
  };

  document.getElementById('tLvl1').onclick = () => setExpandDepth(1);
  document.getElementById('tLvl2').onclick = () => setExpandDepth(2);
  document.getElementById('tAll').onclick = () => setExpandDepth(99);
  document.getElementById('tCol').onclick = () => setExpandDepth(0);
  document.getElementById('tCloze').onclick = () => {
    clozeOn = !clozeOn;
    document.getElementById('treePanel').classList.toggle('cloze-on', clozeOn);
    document.getElementById('tCloze').classList.toggle('on', clozeOn);
    document.getElementById('tCloze').textContent = clozeOn ? '👁️ 退出闭卷挖空' : '🙈 开启闭卷挖空';
    if (clozeOn) {
      setExpandDepth(99);
      mount.querySelectorAll('.cloze-mask.revealed').forEach(x => x.classList.remove('revealed'));
      mount.querySelectorAll('.mm-row.is-revealed').forEach(x => x.classList.remove('is-revealed'));
    }
  };
  document.getElementById('tToggleImg').onclick = () => { hideInlineImgs = !hideInlineImgs; renderTreeTab(ch); };
  document.getElementById('tFilter').addEventListener('input', () => applyTreeFilter());
  document.getElementById('tFuzzy').onclick = () => { onlyFuzzyNodes = !onlyFuzzyNodes; document.getElementById('tFuzzy').classList.toggle('primary', onlyFuzzyNodes); applyTreeFilter(); };
}

function renderSlidesTab(ch, openSlideIdx){
  const body = document.getElementById('tabBody');
  if (!ch.slides.length) { body.innerHTML = `<div class="empty">本章暂无逐讲考点图。</div>`; return; }
  const f = currentView.slideFilter || 'all';
  const filtered = ch.slides.filter(s => f === 'all' || getSlideStatus(s.id) === f);
  body.innerHTML = `
    <div class="slides-bar">
      <button class="filter-pill ${f==='all'?'on':''}" data-f="all">全部 (${ch.slides.length})</button>
      <button class="filter-pill ${f==='fuzzy'?'on':''}" data-f="fuzzy">⚠️ 模糊 (${ch.slides.filter(s => getSlideStatus(s.id)==='fuzzy').length})</button>
      <button class="filter-pill ${f==='none'?'on':''}" data-f="none">○ 未复习 (${ch.slides.filter(s => getSlideStatus(s.id)==='none').length})</button>
      <button class="filter-pill ${f==='done'?'on':''}" data-f="done">✅ 已掌握 (${ch.slides.filter(s => getSlideStatus(s.id)==='done').length})</button>
      <span style="flex:1"></span>
      <button class="icon-btn primary" id="btnStartReader">📖 翻页沉浸阅读</button>
    </div>
    <div class="slides-grid">${filtered.map((s, idx) => {
      const st = getSlideStatus(s.id);
      return `<div class="slide-card">
        <div class="img-box" data-sidx="${idx}"><img loading="lazy" src="${encPath(s.p)}" alt="${escHtml(s.t)}"></div>
        <div class="slide-foot"><span class="pg">${escHtml(s.pg)}</span><span class="title" title="${escHtml(s.t)}">${escHtml(s.t)}</span>
          <button class="mini-tag ${st}" data-ms="${escHtml(s.id)}">${st==='done'?'✅ 已会':st==='fuzzy'?'⚠️ 模糊':'○ 未标'}</button>
        </div>
      </div>`;
    }).join('')}</div>`;
  body.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { currentView.slideFilter = b.dataset.f; renderSlidesTab(ch); });
  body.querySelectorAll('[data-ms]').forEach(b => b.onclick = () => {
    const id = b.dataset.ms, cur = getSlideStatus(id);
    state.slideStatus[id] = cur === 'none' ? 'fuzzy' : cur === 'fuzzy' ? 'done' : 'none';
    touchMeta(id); saveState(); renderSidebar(); renderSlidesTab(ch);
  });
  const openList = i => openLightbox(filtered.map(s => ({ src: s.p, title: (s.pg ? s.pg + ' ' : '') + s.t, slideId: s.id })), i, () => { renderSidebar(); renderSlidesTab(ch); });
  body.querySelectorAll('[data-sidx]').forEach(el => el.onclick = () => openList(parseInt(el.dataset.sidx, 10)));
  document.getElementById('btnStartReader').onclick = () => { if (filtered.length) openList(0); };
  if (typeof openSlideIdx === 'number' && ch.slides[openSlideIdx]) {
    openLightbox(ch.slides.map(s => ({ src: s.p, title: (s.pg ? s.pg + ' ' : '') + s.t, slideId: s.id })), openSlideIdx, () => renderSlidesTab(ch));
  }
}

// Fullscreen Lightbox
const lbEl = document.getElementById('lb'), lbImg = document.getElementById('lbImg');
let lbItems = [], lbIdx = 0, lbOnChange = null;
const lbPZ = createPanZoom(document.getElementById('lbStage'), lbImg, s => { document.getElementById('lbZoomPct').textContent = Math.round(s * 100) + '%'; });
function showLb(i){
  if (!lbItems.length) return;
  lbIdx = Math.max(0, Math.min(lbItems.length - 1, i));
  const it = lbItems[lbIdx];
  document.getElementById('lbTitle').textContent = it.title || '';
  document.getElementById('lbCnt').textContent = lbItems.length > 1 ? `${lbIdx + 1} / ${lbItems.length}` : '';
  document.getElementById('lbProg').style.width = ((lbIdx + 1) / lbItems.length * 100) + '%';
  document.getElementById('lbPrev').style.display = lbItems.length > 1 ? '' : 'none';
  document.getElementById('lbNext').style.display = lbItems.length > 1 ? '' : 'none';
  const mf = document.getElementById('lbMarkFuzzy'), md = document.getElementById('lbMarkDone');
  if (it.slideId) {
    mf.style.display = ''; md.style.display = '';
    const st = getSlideStatus(it.slideId);
    mf.classList.toggle('warn', st === 'fuzzy'); md.classList.toggle('ok', st === 'done');
  } else { mf.style.display = 'none'; md.style.display = 'none'; }
  lbImg.onload = () => lbPZ.smartFit();
  lbImg.src = encPath(it.src);
  if (lbImg.complete && lbImg.naturalWidth) lbPZ.smartFit();
}
function openLightbox(items, startIdx = 0, onChange = null){ lbItems = items; lbOnChange = onChange; lbEl.classList.add('show'); document.body.style.overflow = 'hidden'; showLb(startIdx); }
function closeLightbox(){ lbEl.classList.remove('show'); document.body.style.overflow = ''; if (lbOnChange) { const fn = lbOnChange; lbOnChange = null; fn(); } }
function markLbSlide(t){ const it = lbItems[lbIdx]; if (!it || !it.slideId) return; state.slideStatus[it.slideId] = getSlideStatus(it.slideId) === t ? 'none' : t; touchMeta(it.slideId); saveState(); showLb(lbIdx); }
document.getElementById('lbClose').onclick = closeLightbox;
document.getElementById('lbPrev').onclick = () => showLb(lbIdx - 1);
document.getElementById('lbNext').onclick = () => showLb(lbIdx + 1);
document.getElementById('lbZoomIn').onclick = lbPZ.zoomIn; document.getElementById('lbZoomOut').onclick = lbPZ.zoomOut;
document.getElementById('lbFit').onclick = lbPZ.fit; document.getElementById('lbOne').onclick = lbPZ.oneToOne;
document.getElementById('lbMarkFuzzy').onclick = () => markLbSlide('fuzzy');
document.getElementById('lbMarkDone').onclick = () => markLbSlide('done');

// P2-5: Enhanced Global Search (indexes callouts + chapterNotes, keyword highlight, ↑↓ Enter)
const searchModal = document.getElementById('searchModal'), searchInput = document.getElementById('searchInput'), searchResults = document.getElementById('searchResults');
let searchHits = [], searchSel = 0;
function openSearch(){ searchModal.classList.add('show'); searchInput.value = ''; renderSearch(''); setTimeout(() => searchInput.focus(), 20); }
function closeSearch(){ searchModal.classList.remove('show'); }
function activateSearchHit(h){
  if (!h) return;
  closeSearch();
  if (h.kind === 'node') openChapter(h.chId, 'tree', { hlKey: h.key });
  else if (h.kind === 'slide') openChapter(h.chId, 'slides', { openSlideIdx: h.slideIdx });
  else openChapter(h.chId, 'mindmap');
}
function renderSearch(rawQ){
  const q = rawQ.trim().toLowerCase();
  searchSel = 0;
  if (!q) { searchHits = []; searchResults.innerHTML = `<div class="empty">支持搜索导图节点、对比表、王道考点图、必背防错卡与个人笔记；↑ ↓ 选择，Enter 跳转</div>`; return; }
  const noteEntries = Object.entries(state.chapterNotes || {}).filter(([, v]) => v && v.toLowerCase().includes(q)).map(([chId, v]) => ({
    kind: 'note', chId, ch: CHAPTER_MAP[chId], text: v, path: (CHAPTER_MAP[chId]?.subName || '') + ' › ' + (CHAPTER_MAP[chId]?.title || '') + ' › 我的笔记'
  }));
  searchHits = [...noteEntries, ...BASE_SEARCH_INDEX.filter(it => it.lower.includes(q))].slice(0, 60);
  if (!searchHits.length) { searchResults.innerHTML = `<div class="empty">没有找到「${escHtml(rawQ)}」</div>`; return; }
  const renderList = () => {
    searchResults.innerHTML = searchHits.map((h, i) => `
      <div class="s-item ${i === searchSel ? 'sel' : ''}" data-hi="${i}">
        ${h.kind === 'slide' ? '<span class="tag-chip tag-hot">考点图</span>'
          : h.kind === 'note' ? '<span class="tag-chip tag-ok">笔记</span>'
          : h.kind === 'callout' ? '<span class="tag-chip tag-warn">防错卡</span>'
          : subChipHtml(h.ch)}
        <div style="min-width:0;flex:1"><div class="s-title">${highlightHtml(h.text, rawQ.trim())}</div><div class="s-path">${escHtml(h.path)}</div></div>
      </div>`).join('');
    searchResults.querySelectorAll('[data-hi]').forEach(el => el.onclick = () => activateSearchHit(searchHits[parseInt(el.dataset.hi, 10)]));
  };
  renderList();
}
document.getElementById('btnSearch').onclick = openSearch;
document.getElementById('searchClose').onclick = closeSearch;
searchModal.onclick = e => { if (e.target === searchModal) closeSearch(); };
searchInput.addEventListener('input', e => renderSearch(e.target.value));
searchInput.addEventListener('keydown', e => {
  if (!searchHits.length) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); searchSel = (searchSel + 1) % searchHits.length; searchResults.querySelectorAll('.s-item').forEach((el, i) => el.classList.toggle('sel', i === searchSel)); searchResults.querySelector('.s-item.sel')?.scrollIntoView({ block: 'nearest' }); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); searchSel = (searchSel - 1 + searchHits.length) % searchHits.length; searchResults.querySelectorAll('.s-item').forEach((el, i) => el.classList.toggle('sel', i === searchSel)); searchResults.querySelector('.s-item.sel')?.scrollIntoView({ block: 'nearest' }); }
  else if (e.key === 'Enter') { e.preventDefault(); activateSearchHit(searchHits[searchSel]); }
});

// P0-1: Export + Import JSON backup
document.getElementById('btnExport').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '408思维导图复习进度备份.json'; a.click(); URL.revokeObjectURL(a.href);
};
document.getElementById('btnImport').onclick = () => document.getElementById('fileImport').click();
document.getElementById('fileImport').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const obj = JSON.parse(reader.result);
      if (!obj || typeof obj !== 'object' || (!obj.chapterStatus && !obj.nodeStatus && !obj.slideStatus)) {
        alert('备份文件格式不正确，未找到有效进度字段。'); return;
      }
      const merge = confirm('点击「确定」将备份与当前进度合并；点击「取消」将用备份完全覆盖当前进度。');
      if (merge) {
        state.chapterStatus = Object.assign({}, state.chapterStatus, obj.chapterStatus || {});
        state.chapterNotes = Object.assign({}, state.chapterNotes, obj.chapterNotes || {});
        state.slideStatus = Object.assign({}, state.slideStatus, obj.slideStatus || {});
        state.nodeStatus = Object.assign({}, state.nodeStatus, obj.nodeStatus || {});
        state.reviewMeta = Object.assign({}, state.reviewMeta, obj.reviewMeta || {});
        if (Array.isArray(obj.priorityIds)) state.priorityIds = Array.from(new Set([...state.priorityIds, ...obj.priorityIds]));
      } else {
        state = Object.assign({ theme: 'light', chapterStatus: {}, chapterNotes: {}, slideStatus: {}, nodeStatus: {}, reviewMeta: {}, priorityIds: [...DEFAULT_PRIORITY_IDS], lastView: { type: 'home' } }, obj);
      }
      applyTheme(); saveState(); openHome();
      alert('进度恢复成功！');
    } catch (err) { alert('解析 JSON 失败：' + err.message); }
    e.target.value = '';
  };
  reader.readAsText(f, 'utf-8');
};

document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
  if (e.key === '/' && !['INPUT','TEXTAREA'].includes(document.activeElement.tagName) && !lbEl.classList.contains('show')) { e.preventDefault(); openSearch(); return; }
  if (searchModal.classList.contains('show')) { if (e.key === 'Escape') closeSearch(); return; }
  if (lbEl.classList.contains('show')) {
    if (e.key === 'Escape') closeLightbox();
    else if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); showLb(lbIdx + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); showLb(lbIdx - 1); }
    else if (e.key === '+' || e.key === '=') lbPZ.zoomIn();
    else if (e.key === '-') lbPZ.zoomOut();
    else if (e.key === '0') lbPZ.fit();
    else if (e.key === '1') markLbSlide('done');
    else if (e.key === '2') markLbSlide('fuzzy');
  }
});

document.getElementById('btnHome').onclick = openHome;
document.getElementById('priorityPill').onclick = openHome;
updatePriorityStat();
openHome();
</script>
</body>
</html>
"""


def upgrade_legacy_index(sub_dir, sub_name):
    idx_path = os.path.join(ROOT, sub_dir, "复习", "知识回顾图", "index.html")
    if not os.path.exists(idx_path):
        return
    txt = open(idx_path, encoding="utf-8").read()
    marker = "<!-- HUB_BANNER -->"
    banner = (
        f"{marker}<div style='background:linear-gradient(90deg,#0f766e,#2563eb);color:#fff;"
        "padding:10px 20px;display:flex;align-items:center;gap:12px;font-size:13.5px'>"
        "<span>✨ <b>已升级！</b>新版「408 思维导图复习工作台」已整合高清整章导图、对比表格、闭卷挖空与模糊点集中消灭。</span>"
        "<a href='../../../408思维导图复习.html' style='margin-left:auto;background:#fff;color:#1d4ed8;"
        "padding:5px 13px;border-radius:7px;font-weight:700;text-decoration:none;white-space:nowrap'>"
        "打开新版总复习工作台 →</a></div>"
    )
    if marker in txt:
        txt = re.sub(rf"{re.escape(marker)}<div.*?</div>", banner, txt, count=1, flags=re.S)
    else:
        txt = txt.replace("<header>", banner + "\n<header>", 1)
    with open(idx_path, "w", encoding="utf-8") as f:
        f.write(txt)


def main():
    subjects = collect_data()
    data_js = "window.SUBJECTS = " + json.dumps(subjects, ensure_ascii=False, separators=(",", ":")) + ";\n"
    data_path = os.path.join(ROOT, "408思维导图数据.js")
    with open(data_path, "w", encoding="utf-8") as f:
        f.write(data_js)

    html_path = os.path.join(ROOT, "408思维导图复习.html")
    with open(html_path, "w", encoding="utf-8") as f:
        f.write(STATIC_HTML)

    upgrade_legacy_index("操作系统", "操作系统")
    upgrade_legacy_index("计组", "计算机组成原理")

    # Audit extracted tables & cleaned stats
    tbls = []
    def find_tbls(ch_id, n):
        if n.get("table"):
            tbls.append((ch_id, n["t"], len(n["table"]["headers"]), len(n["table"]["rows"])))
        for k in n.get("c") or []:
            find_tbls(ch_id, k)
    for s in subjects:
        for c in s["chapters"]:
            if c.get("tree"):
                find_tbls(c["id"], c["tree"])

    total_nodes = sum(c["nodeCount"] for s in subjects for c in s["chapters"])
    print(f"Built {html_path} ({os.path.getsize(html_path)/1024:.1f} KB) + {data_path} ({os.path.getsize(data_path)/1024:.1f} KB)")
    print(f"Cleaned tree nodes: {total_nodes}, Structured tables extracted: {len(tbls)}")
    for ch_id, title, cols, rows in tbls:
        print(f"  TABLE [{ch_id}] {title}: {cols} cols x {rows} rows")


if __name__ == "__main__":
    main()
