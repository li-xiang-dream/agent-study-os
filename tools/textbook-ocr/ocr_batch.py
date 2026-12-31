"""串行 OCR 多本教材：一本跑完接下一本，已完成的页自动跳过。

用法：
    python ocr_batch.py [--only 关键字] [--list]

设计要点：
  - **串行**，不并发。OCR 进程本身已吃满多核，再开一个只会互相抢。
  - 单本失败不中断整批，记下后继续。
  - 已存在的页由 ocr_pdf.py 自己跳过，所以随时可以杀掉重跑续上。
"""
import argparse
import os
import pathlib
import subprocess
import sys
import time

HERE = pathlib.Path(__file__).resolve().parent
BOOK_ROOT = pathlib.Path(os.environ.get("STUDY_TEXTBOOK_ROOT", str(HERE.parent)))
OUT_DIR = HERE / "页文本"

# (子目录, 文件名)。顺序即执行顺序。
# 计组排第一：它是当前主攻科目，且已有存量，续跑最快收尾。
BOOKS = [
    ("408", "2027年计算机组成原理考研复习指导.pdf"),
    ("数学", "27武忠祥《高数基础篇》.pdf"),
    ("数学", "27武忠祥《高数基础篇》严选题.pdf"),
    ("408", "王道2027年数据结构考研复习指导.pdf"),
    ("408", "2027年操作系统考研复习指导.pdf"),
    ("408", "2027年计算机网络考研复习指导.pdf"),
]


def count_pages(book_dir: pathlib.Path) -> int:
    if not book_dir.is_dir():
        return 0
    return sum(1 for _ in book_dir.glob("P*.txt"))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default=None, help="只处理文件名含该关键字的书")
    ap.add_argument("--list", action="store_true", help="只列出计划，不执行")
    args = ap.parse_args()

    plan = []
    for sub, name in BOOKS:
        if args.only and args.only not in name:
            continue
        pdf = BOOK_ROOT / sub / name
        plan.append((pdf, count_pages(OUT_DIR / pdf.stem)))

    if not plan:
        print(f"没有匹配 --only={args.only} 的书", file=sys.stderr)
        return 2

    if args.list:
        for pdf, done in plan:
            mark = "有" if pdf.is_file() else "缺失"
            print(f"  [{mark}] 已{ done:4d}页  {pdf}")
        return 0

    print(f"批处理开始，共 {len(plan)} 本，串行执行。", flush=True)
    t_all = time.time()
    summary = []

    for i, (pdf, before) in enumerate(plan, 1):
        if not pdf.is_file():
            print(f"[{i}/{len(plan)}] 跳过：找不到 {pdf}", flush=True)
            summary.append((pdf.name, "缺失", 0, 0.0))
            continue

        print(f"\n{'='*70}\n[{i}/{len(plan)}] 开始：{pdf.name}（已有 {before} 页）\n{'='*70}", flush=True)
        t0 = time.time()
        result = subprocess.run(
            [sys.executable, str(HERE / "ocr_pdf.py"), str(pdf), "--out", str(OUT_DIR)],
            cwd=str(HERE),
        )
        after = count_pages(OUT_DIR / pdf.stem)
        minutes = (time.time() - t0) / 60
        status = "完成" if result.returncode == 0 else f"异常(exit {result.returncode})"
        print(
            f"\n[{i}/{len(plan)}] {status}：{pdf.name}  新增 {after - before} 页，"
            f"累计 {after} 页，耗时 {minutes:.1f} 分",
            flush=True,
        )
        summary.append((pdf.name, status, after - before, minutes))

    print(f"\n{'='*70}\n全部结束，总耗时 {(time.time()-t_all)/60:.1f} 分钟\n{'='*70}", flush=True)
    for name, status, added, minutes in summary:
        print(f"  {status:12} 新增{added:4d}页  {minutes:5.1f}分  {name}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
