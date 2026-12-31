#!/usr/bin/env python3
"""search_textbook.py — 考研教材 L1 快捷检索与页码换算工具。

用途
  把「grep 页文本 → 查 _index.jsonl 换算书页码/物理页 → 拼 render_pages.py 命令 → 顺带查补页」
  合并成一条命令，显著降低查教材时的轮次与页码换算出错率。

用法
  python search_textbook.py "进程调度" --book 操作系统
  python search_textbook.py "页表" "快表" --book os --limit 10
  python search_textbook.py --book 计组 --printed 129        # 书页码直接反查物理页 + 渲染命令
  python search_textbook.py --list                          # 列出所有已建库教材及 PDF 对应关系

依赖：Python 3.8+，仅标准库。
"""

from __future__ import annotations

import argparse
import json
import os
import pathlib
import re
import sys

TOOL_DIR = pathlib.Path(__file__).resolve().parent
TEXTBOOK_ROOT = pathlib.Path(os.environ.get("STUDY_TEXTBOOK_ROOT", str(TOOL_DIR.parent)))
TEXT_DIR = TOOL_DIR / '页文本'
VENV_PY = TOOL_DIR / '.venv' / 'Scripts' / 'python.exe'
RENDER_SCRIPT = TOOL_DIR / 'render_pages.py'

# 常用别名（不区分大小写）→ 匹配书名目录名的子串列表
BOOK_ALIASES = {
    'os': ['操作系统'],
    'wangdao-os': ['2027年操作系统'],
    '王道os': ['2027年操作系统'],
    '汤小丹': ['汤小丹'],
    'co': ['计算机组成'],
    '计组': ['计算机组成'],
    '组成': ['计算机组成'],
    '袁春风': ['袁春风'],
    'cn': ['计算机网络'],
    '计网': ['计算机网络'],
    '网络': ['计算机网络'],
    '谢希仁': ['谢希仁'],
    'ds': ['数据结构'],
    '严蔚敏': ['严蔚敏'],
    '408': ['操作系统', '计算机组成', '计算机网络', '数据结构'],
    '王道': ['2027年操作系统', '2027年计算机组成', '2027年计算机网络', '王道2027年数据结构'],
    '经典': ['汤小丹', '袁春风', '谢希仁', '严蔚敏'],
    '高数': ['武忠祥'],
    '数学': ['武忠祥'],
    '基础篇': ['高数基础篇'],
    '严选题': ['严选题'],
}


def discover_pdfs() -> dict:
    """扫描教材根目录下全部 PDF，返回 {stem: Path}。"""
    pdfs = {}
    for sub in ('408', '408经典', '数学'):
        d = TEXTBOOK_ROOT / sub
        if not d.is_dir():
            continue
        for p in d.glob('*.pdf'):
            pdfs[p.stem] = p
    return pdfs


def load_index(book_dir: pathlib.Path) -> tuple:
    """返回 (by_page: dict[int, dict], by_printed: dict[int, list[dict]])。"""
    by_page = {}
    by_printed = {}
    idx_file = book_dir / '_index.jsonl'
    if not idx_file.is_file():
        return by_page, by_printed
    with open(idx_file, 'r', encoding='utf-8', errors='replace') as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            try:
                rec = json.loads(line)
            except json.JSONDecodeError:
                continue
            pg = rec.get('page')
            if isinstance(pg, int):
                by_page[pg] = rec
            pr = rec.get('printed')
            if isinstance(pr, int):
                by_printed.setdefault(pr, []).append(rec)
    return by_page, by_printed


def filter_books(book_dirs: list, book_filter: str) -> list:
    if not book_filter:
        return book_dirs
    key = book_filter.strip().lower()
    patterns = BOOK_ALIASES.get(key)
    if patterns is None:
        patterns = [key]
    else:
        patterns = [p.lower() for p in patterns]

    # 特殊处理：基础篇不要混进严选题，除非用户明确写武忠祥/高数/数学
    matched = []
    for d in book_dirs:
        name_l = d.name.lower()
        if key == '基础篇' and '严选题' in name_l:
            continue
        if any(pat in name_l for pat in patterns):
            matched.append(d)
    return matched


def make_render_cmd(pdf_path, page: int, dpi: int) -> str:
    if pdf_path is None:
        return '(未匹配到对应 PDF 文件)'
    return f'"{VENV_PY}" "{RENDER_SCRIPT}" "{pdf_path}" {page} --dpi {dpi}'


def make_snippet(text: str, terms: list, use_regex: bool, width: int = 90) -> str:
    flat = re.sub(r'\s+', ' ', text).strip()
    pos = -1
    for t in terms:
        if use_regex:
            m = re.search(t, flat, re.IGNORECASE)
            if m:
                pos = m.start()
                break
        else:
            idx = flat.lower().find(t.lower())
            if idx != -1:
                pos = idx
                break
    if pos == -1:
        return flat[:width * 2]
    start = max(0, pos - width // 2)
    end = min(len(flat), pos + width)
    prefix = '...' if start > 0 else ''
    suffix = '...' if end < len(flat) else ''
    return f'{prefix}{flat[start:end]}{suffix}'


def cmd_list(book_dirs: list, pdfs: dict) -> int:
    print(f'教材文本库根目录：{TEXT_DIR}\n')
    for d in book_dirs:
        by_page, by_printed = load_index(d)
        pdf = pdfs.get(d.name)
        sup_dir = d / '补页'
        sup_cnt = len(list(sup_dir.glob('*.txt'))) if sup_dir.is_dir() else 0
        sup_note = f' (+{sup_cnt} 补页)' if sup_cnt else ''
        pdf_flag = 'PDF就绪' if pdf else '缺PDF!'
        print(f'  - {d.name:<28} 物理页={len(by_page):>3}  有书页码={len(by_printed):>3}{sup_note:<10} [{pdf_flag}]')
    return 0


def cmd_printed(book_dirs: list, pdfs: dict, printed_num: int, dpi: int) -> int:
    found = 0
    for d in book_dirs:
        _, by_printed = load_index(d)
        recs = by_printed.get(printed_num) or []
        pdf = pdfs.get(d.name)
        for rec in recs:
            found += 1
            pg = rec['page']
            src = rec.get('source', '?')
            head = (rec.get('head') or '')[:60]
            print(f'[{d.name}] 书 P{printed_num}（物理页 {pg}，source={src}）')
            print(f'  页首: {head}')
            print(f'  L2  : {d / f"P{pg:03d}.txt"}')
            print(f'  L3  : {make_render_cmd(pdf, pg, dpi)}\n')

        # 顺带检查补页目录
        sup_dir = d / '补页'
        if sup_dir.is_dir():
            for stxt in sorted(sup_dir.glob('*.txt')):
                if f'书页{printed_num}' in stxt.stem or f'P{printed_num}' in stxt.stem:
                    found += 1
                    img_candidate = TEXTBOOK_ROOT / '408' / '补充页' / f'{stxt.stem}.jpg'
                    print(f'[{d.name} · 补页] {stxt.stem}')
                    print(f'  L2  : {stxt}')
                    if img_candidate.is_file():
                        print(f'  原图: {img_candidate}（补页请直接读原图）\n')
                    else:
                        print()
    if found == 0:
        print(f'未找到书页码 P{printed_num}（请确认 --book 筛选条件或检查是否属于前置无页码页）。')
        return 1
    return 0


def cmd_search(book_dirs: list, pdfs: dict, terms: list, match_any: bool, use_regex: bool, limit: int, dpi: int) -> int:
    hits = []
    compiled = [re.compile(t, re.IGNORECASE) for t in terms] if use_regex else None

    for d in book_dirs:
        by_page, _ = load_index(d)
        pdf = pdfs.get(d.name)

        # 1) 常规页 P###.txt
        for txt_file in sorted(d.glob('P*.txt')):
            m = re.match(r'^P(\d+)\.txt$', txt_file.name)
            if not m:
                continue
            pg = int(m.group(1))
            content = txt_file.read_text(encoding='utf-8', errors='replace')
            if use_regex:
                checks = [bool(rx.search(content)) for rx in compiled]
                score = sum(len(rx.findall(content)) for rx in compiled)
            else:
                low = content.lower()
                checks = [t.lower() in low for t in terms]
                score = sum(low.count(t.lower()) for t in terms)

            ok = any(checks) if match_any else all(checks)
            if ok:
                rec = by_page.get(pg, {})
                hits.append({
                    'score': score,
                    'book': d.name,
                    'is_sup': False,
                    'page': pg,
                    'printed': rec.get('printed'),
                    'txt': txt_file,
                    'pdf': pdf,
                    'snippet': make_snippet(content, terms, use_regex),
                })

        # 2) 补页目录
        sup_dir = d / '补页'
        if sup_dir.is_dir():
            for txt_file in sorted(sup_dir.glob('*.txt')):
                content = txt_file.read_text(encoding='utf-8', errors='replace')
                if use_regex:
                    checks = [bool(rx.search(content)) for rx in compiled]
                    score = sum(len(rx.findall(content)) for rx in compiled)
                else:
                    low = content.lower()
                    checks = [t.lower() in low for t in terms]
                    score = sum(low.count(t.lower()) for t in terms)
                ok = any(checks) if match_any else all(checks)
                if ok:
                    img_candidate = TEXTBOOK_ROOT / '408' / '补充页' / f'{txt_file.stem}.jpg'
                    hits.append({
                        'score': score + 1,  # 略微靠前避免漏看补页
                        'book': d.name,
                        'is_sup': True,
                        'sup_name': txt_file.stem,
                        'txt': txt_file,
                        'img': img_candidate if img_candidate.is_file() else None,
                        'snippet': make_snippet(content, terms, use_regex),
                    })

    hits.sort(key=lambda h: (-h['score'], h['book'], h.get('page', 9999)))
    total = len(hits)
    print(f'关键词: {terms} | 范围: {len(book_dirs)} 本 | 共命中 {total} 页（展示前 {min(limit, total)} 条）\n')

    for i, h in enumerate(hits[:limit], 1):
        if h['is_sup']:
            print(f'{i}. [{h["book"]} · 补页] {h["sup_name"]}  (命中 {h["score"] - 1} 次)')
            print(f'   片段: {h["snippet"]}')
            print(f'   L2  : {h["txt"]}')
            if h['img']:
                print(f'   原图: {h["img"]}（补页请以原图为准）\n')
            else:
                print()
        else:
            pr = f'书 P{h["printed"]}' if h['printed'] is not None else '前置无页码'
            print(f'{i}. [{h["book"]}] {pr}（物理页 {h["page"]}）  (命中 {h["score"]} 次)')
            print(f'   片段: {h["snippet"]}')
            print(f'   L2  : {h["txt"]}')
            print(f'   L3  : {make_render_cmd(h["pdf"], h["page"], dpi)}\n')

    return 0 if total > 0 else 1


def main(argv: list) -> int:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding='utf-8', errors='replace')
        except (AttributeError, ValueError):
            pass

    ap = argparse.ArgumentParser(description='考研教材 L1 快捷检索与页码换算工具')
    ap.add_argument('terms', nargs='*', help='检索关键词（默认全部命中才返回；可配合 --any 改为任意命中）')
    ap.add_argument('-b', '--book', default='', help='按书名/别名筛选，如 os/计组/计网/数据结构/408/王道/经典/高数/基础篇/严选题/袁春风')
    ap.add_argument('-p', '--printed', type=int, default=None, help='直接按书上印的页码反查物理页与渲染命令')
    ap.add_argument('--any', action='store_true', help='多关键词时改为任意命中（OR）')
    ap.add_argument('--regex', action='store_true', help='将关键词视为正则表达式')
    ap.add_argument('-n', '--limit', type=int, default=15, help='最多返回条数（默认 15）')
    ap.add_argument('--dpi', type=int, default=140, help='生成的 L3 渲染命令 DPI（默认 140）')
    ap.add_argument('--list', action='store_true', help='列出所有已建库教材及 PDF 对应关系')
    args = ap.parse_args(argv)

    if not TEXT_DIR.is_dir():
        print(f'[!] 找不到教材文本库目录：{TEXT_DIR}', file=sys.stderr)
        return 2

    all_books = sorted([d for d in TEXT_DIR.iterdir() if d.is_dir()])
    pdfs = discover_pdfs()

    if args.list:
        return cmd_list(all_books, pdfs)

    target_books = filter_books(all_books, args.book)
    if not target_books:
        print(f'[!] 未匹配到教材：{args.book}（可用 --list 查看所有书名）', file=sys.stderr)
        return 2

    if args.printed is not None:
        return cmd_printed(target_books, pdfs, args.printed, args.dpi)

    if not args.terms:
        ap.print_help()
        return 2

    return cmd_search(target_books, pdfs, args.terms, args.any, args.regex, args.limit, args.dpi)


if __name__ == '__main__':
    raise SystemExit(main(sys.argv[1:]))
