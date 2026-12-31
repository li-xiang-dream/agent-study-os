r"""从已 OCR 的 txt 重建 _index.jsonl，并推出「物理页 → 书页码」映射。

为什么不能逐页猜页码：
    正文里的小节号（"4. 有界性"）、题号、表格里的数字都会骗过它。
    实测某书 P025 被猜成 4，真值是页脚 `· 6 ·` 的 6。

为什么不能用单一偏移：
    书中间可能插入不参与编号的页（插页、彩页、分册），使偏移中途跳变。
    实测《操作系统》P16–P251 偏移 −14，P252 之后变成 −12。

做法：
    1) 逐页用多种模式取候选页号（页脚优先，其次页眉）；
    2) 把 (候选 − 物理页) 按连续段切分，**只有连续 ≥5 页一致才算一段**，
       单页偏差视为 OCR 读错，丢弃；
    3) 每页按所在段的偏移回填，偏离本段偏移的标记 suspect 并纠正；
    4) 回填出小于 1 的页号（封面/目录/广告）置空。

输出每页一行：
    page      物理页
    printed   书页码（识别或按段偏移回填），前置页为 null
    source    detected（识别且与本段一致）/ inferred（按段偏移回填）/ suspect（原识别偏离，已纠正）
    chars     字符数
    head      首 80 字

用法：
    python build_index.py                  # 重建 页文本\ 下所有书
    python build_index.py <书名关键字>      # 只重建匹配的书
    python build_index.py --dry            # 只读分析，不写盘
"""
import json
import pathlib
import re
import sys
from collections import Counter

HERE = pathlib.Path(__file__).resolve().parent
TEXT_ROOT = HERE / "页文本"

FOOTER_PATTERNS = [
    re.compile(r"^[·•\-—\s]*(\d{1,3})[·•\-—\s]*$"),
    re.compile(r"^第\s*(\d{1,3})\s*页$"),
]
HEADER_PATTERN = re.compile(r"^(\d{1,3})(?:\s|$)")

MIN_RUN = 5  # 连续多少页偏移一致才算一个可信分段


def candidates(lines: list[str]) -> list[int]:
    """按可信度返回候选页号：页脚 > 页眉。"""
    out: list[int] = []
    tail = [ln.strip() for ln in lines[-3:] if ln.strip()]
    head = [ln.strip() for ln in lines[:2] if ln.strip()]

    for ln in reversed(tail):
        for pat in FOOTER_PATTERNS:
            m = pat.match(ln)
            if m:
                n = int(m.group(1))
                if 1 <= n <= 999:
                    out.append(n)
    for ln in head:
        m = HEADER_PATTERN.match(ln)
        if m:
            n = int(m.group(1))
            if 1 <= n <= 999:
                out.append(n)
        for pat in FOOTER_PATTERNS:
            m = pat.match(ln)
            if m:
                n = int(m.group(1))
                if 1 <= n <= 999:
                    out.append(n)
    return out


def fit_segments(diffs: dict[int, int]) -> list[tuple[int, int]]:
    """把 (页 -> 偏移) 切成若干段，返回 [(起始物理页, 偏移), ...]（按页升序）。

    只有连续 MIN_RUN 页以上同偏移才成段；掉落单页一律当噪声丢掉。
    """
    items = sorted(diffs.items())
    segs: list[tuple[int, int]] = []
    i, n = 0, len(items)
    while i < n:
        d = items[i][1]
        j = i
        while j < n and items[j][1] == d:
            j += 1
        run = j - i
        if run >= MIN_RUN:
            start = items[i][0]
            if segs and segs[-1][1] == d:
                pass  # 与上一段同偏移，已被覆盖
            else:
                segs.append((start, d))
        i = j
    return segs


def offset_at(page: int, segs: list[tuple[int, int]]) -> int | None:
    """取该页所在段的偏移；早于第一段的页用第一段偏移。"""
    if not segs:
        return None
    cur = segs[0][1]
    for start, d in segs:
        if page >= start:
            cur = d
        else:
            break
    return cur


def fit_by_tokens(tokens: dict[int, set[int]], total: int) -> tuple[int, int] | None:
    """兜底：用「本页正文里是否出现自己的书页码」反推偏移。

    有些 PDF 的文字层把页码和正文粘在一起（如「83根据上述计算可知…」），
    页首/页尾的独立数字规则抓不到。这时对每个候选偏移 d 统计
    「第 n 页正文里出现了 n+d」的页数，取命中最多者。

    返回 (偏移, 命中页数)；命中率不足一半则返回 None。
    """
    if not tokens:
        return None
    best_off, best_hit = -1, 0
    for off in range(-60, 1):
        hit = sum(1 for n, toks in tokens.items() if 1 <= n + off <= 9999 and (n + off) in toks)
        if hit > best_hit:
            best_off, best_hit = off, hit
    if best_hit < max(5, len(tokens) // 2):
        return None
    return best_off, best_hit



def rebuild(book_dir: pathlib.Path, write: bool = True) -> dict:
    pages: dict[int, tuple[str, list[str]]] = {}
    for p in sorted(book_dir.glob("P*.txt")):
        try:
            n = int(p.stem[1:])
        except ValueError:
            continue
        text = p.read_text(encoding="utf-8", errors="replace")
        pages[n] = (text, [ln for ln in text.splitlines() if ln.strip()])

    raw: dict[int, int] = {}
    diffs: dict[int, int] = {}
    tokens: dict[int, set[int]] = {}
    for n, (text, lines) in pages.items():
        cands = candidates(lines)
        if cands:
            raw[n] = cands[0]
            diffs[n] = cands[0] - n
        tokens[n] = {int(x) for x in re.findall(r"(?<!\d)(\d{1,4})(?!\d)", text)}

    segs = fit_segments(diffs)
    token_fit = None
    if not segs:
        token_fit = fit_by_tokens(tokens, len(pages))
        if token_fit:
            segs = [(1, token_fit[0])]

    rows = []
    stats: Counter = Counter()
    jumps = []
    prev = None

    for n in sorted(pages):
        text, lines = pages[n]
        off = offset_at(n, segs)
        printed = None
        source = "no_offset"
        if off is not None and token_fit:
            printed = n + off
            source = "detected" if printed in tokens.get(n, set()) else "inferred"
        elif off is not None:
            if n in raw and raw[n] - n == off:
                printed, source = raw[n], "detected"
            elif n in raw:
                printed, source = n + off, "suspect"
            else:
                printed, source = n + off, "inferred"
        if printed is not None and printed < 1:
            printed = None
        stats[source] += 1

        if printed is not None:
            if prev is not None and printed != prev + 1:
                jumps.append((n, prev, printed))
            prev = printed

        rows.append(
            {
                "page": n,
                "printed": printed,
                "source": source,
                "chars": len(text),
                "head": " ".join(" ".join(lines)[:80].split()),
            }
        )

    if write:
        try:
            with (book_dir / "_index.jsonl").open("w", encoding="utf-8") as f:
                for r in rows:
                    f.write(json.dumps(r, ensure_ascii=False) + "\n")
        except OSError as exc:
            return {
                "name": book_dir.name,
                "pages": len(rows),
                "segs": segs,
                "stats": stats,
                "jumps": [],
                "skipped": f"索引被占用（{exc.__class__.__name__}）",
            }

    return {
        "name": book_dir.name,
        "pages": len(rows),
        "segs": segs,
        "stats": stats,
        "jumps": jumps,
        "skipped": None,
        "token_fit": token_fit,
    }


def main() -> int:
    if not TEXT_ROOT.is_dir():
        print(f"找不到文本库: {TEXT_ROOT}", file=sys.stderr)
        return 2

    keyword = None
    dry = False
    for arg in sys.argv[1:]:
        if arg in ("--dry", "-n"):
            dry = True
        else:
            keyword = arg

    books = [d for d in TEXT_ROOT.iterdir() if d.is_dir()]
    if keyword:
        books = [d for d in books if keyword in d.name]
    if not books:
        print("没有匹配的书", file=sys.stderr)
        return 2

    for d in sorted(books):
        s = rebuild(d, write=not dry)
        st = s["stats"]
        print(f"{s['name']}{'  [只读]' if dry else ''}")
        if s.get("skipped"):
            print(f"  ⊘ 跳过写盘：{s['skipped']}（已扫 {s['pages']} 页）")
            continue
        seg_txt = "，".join(f"P{start}起 {d:+d}" for start, d in s["segs"]) or "无"
        mode = "（正文内容反推）" if s.get("token_fit") else ""
        print(f"  页数 {s['pages']}   分段偏移：{seg_txt}{mode}")
        print(
            f"  识别 {st['detected']}  回填 {st['inferred']}  "
            f"纠正 {st['suspect']}  无页码 {st['no_offset']}"
        )
        if s["jumps"]:
            preview = ", ".join(f"P{p}:{a}->{b}" for p, a, b in s["jumps"][:4])
            print(f"  ⚠ 页码不连续 {len(s['jumps'])} 处: {preview}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
