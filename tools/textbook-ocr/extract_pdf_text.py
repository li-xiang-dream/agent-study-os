"""从「有文本层」的 PDF 直接抽取每页文字，产出与 OCR 文本库同格式的 P###.txt。

适用：文字版 PDF（没有文本层或是扫描件请用 ocr_pdf.py）。

注意：这里的准确率远高于 OCR，但**公式上下标仍会丢失**——
     `2^32` 抽出来可能是 `232`。所以凡涉及公式、图、表，仍须走 L3 渲原图核对。

用法：
    python extract_pdf_text.py <pdf> [--out DIR] [--start N] [--end N]
"""
import argparse
import pathlib
import sys

import pymupdf


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf")
    ap.add_argument("--out", default=None)
    ap.add_argument("--start", type=int, default=1)
    ap.add_argument("--end", type=int, default=0)
    args = ap.parse_args()

    pdf_path = pathlib.Path(args.pdf)
    if not pdf_path.is_file():
        print(f"找不到 PDF: {pdf_path}", file=sys.stderr)
        return 2

    out_dir = pathlib.Path(args.out) if args.out else pdf_path.parent / "页文本"
    book_dir = out_dir / pdf_path.stem
    book_dir.mkdir(parents=True, exist_ok=True)

    doc = pymupdf.open(pdf_path)
    total = doc.page_count
    end = args.end if args.end else total
    print(f"PDF: {pdf_path.name}")
    print(f"总页数: {total}，本次 {args.start}..{end}")
    print(f"输出: {book_dir}")

    empty = []
    chars = 0
    for n in range(args.start, min(end, total) + 1):
        page = doc.load_page(n - 1)
        # sort=True 按位置排序，保证阅读顺序
        text = page.get_text("text", sort=True).strip()
        if not text:
            empty.append(n)
        chars += len(text)
        (book_dir / f"P{n:03d}.txt").write_text(text, encoding="utf-8")
        if n % 50 == 0 or n == end:
            print(f"  [{n}/{min(end, total)}] {chars} 字")

    doc.close()
    print(f"完成：{chars} 字，平均 {chars / max(1, end - args.start + 1):.0f} 字/页")
    if empty:
        print(f"⚠ 无文字的页 {len(empty)} 个（可能是纯图片页）: {empty[:20]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
