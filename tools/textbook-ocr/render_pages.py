"""把扫描版 PDF 的指定页渲成 PNG，供视觉阅读或 OCR 使用。

用法：
    python render_pages.py <pdf> <页号> [页号...] [--dpi 150] [--out DIR]

页号按 PDF 物理页序（从 1 开始），不是书上印的页码；
书页码与物理页的偏移用 --probe 先看一眼目录页确定。
"""
import argparse
import pathlib
import sys

import pymupdf


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf")
    ap.add_argument("pages", nargs="+", type=int)
    ap.add_argument("--dpi", type=int, default=150)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    pdf_path = pathlib.Path(args.pdf)
    if not pdf_path.is_file():
        print(f"找不到 PDF: {pdf_path}", file=sys.stderr)
        return 2

    out_dir = pathlib.Path(args.out) if args.out else pdf_path.parent / "_pages"
    out_dir.mkdir(parents=True, exist_ok=True)

    doc = pymupdf.open(pdf_path)
    total = doc.page_count
    print(f"文件: {pdf_path.name}")
    print(f"物理页数: {total}")

    stem = pdf_path.stem

    for n in args.pages:
        if not 1 <= n <= total:
            print(f"跳过 P{n}：超出范围 1..{total}", file=sys.stderr)
            continue
        page = doc.load_page(n - 1)
        text = page.get_text().strip()
        pix = page.get_pixmap(dpi=args.dpi)
        dest = out_dir / f"{stem}-P{n:03d}.png"
        pix.save(dest)
        size_kb = dest.stat().st_size // 1024
        print(
            f"P{n:03d}: {pix.width}x{pix.height}px  {size_kb}KB  "
            f"文本层={'有' if text else '无'}  -> {dest}"
        )
        if text:
            preview = " ".join(text.split())[:120]
            print(f"        文本预览: {preview}")

    doc.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
