"""把扫描版 PDF 逐页 OCR 成纯文本，并建页级索引。

用法：
    python ocr_pdf.py <pdf> [--out DIR] [--dpi 200] [--start N] [--end N]

行为：
  - 每页渲染在内存里做完就丢，不落 PNG（只写文本）
  - 已存在同名 .txt 的页直接跳过，支持中断续跑
  - 每页尝试从页眉解析书上印的页码，写进索引，便于引用
  - 结束时汇总：页数、字符数、书页码映射覆盖率

产出：
    <out>/<书名>/P001.txt ...        每页正文
    <out>/<书名>/_index.jsonl        每页一行：物理页 / 书页码 / 字符数 / 首行
"""
import argparse
import json
import os
import pathlib
import re
import sys
import time

import numpy as np
import pymupdf
from rapidocr_onnxruntime import RapidOCR

PAGE_NO_RE = re.compile(r"^\s*(\d{1,3})\s*$")


def pixmap_to_array(page: pymupdf.Page, dpi: int) -> np.ndarray:
    """渲成 RGB numpy 数组，透明通道丢弃。"""
    pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csRGB, alpha=False)
    return np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)


def boxes_to_text(result) -> tuple[str, list[str]]:
    """把 OCR 的框按阅读顺序（先上后下、同行先左后右）拼成文本。"""
    if not result:
        return "", []
    items = []
    for box, text, score in result:
        if not text:
            continue
        ys = [p[1] for p in box]
        xs = [p[0] for p in box]
        items.append((min(ys), min(xs), text))
    items.sort(key=lambda it: (round(it[0] / 12), it[1]))
    lines = [it[2] for it in items]
    return "\n".join(lines), lines


def guess_printed_page(lines: list[str]) -> int | None:
    """从页眉/页脚里的独立数字猜书上页码。"""
    for line in lines[:3] + lines[-2:]:
        m = PAGE_NO_RE.match(line)
        if m:
            n = int(m.group(1))
            if 1 <= n <= 999:
                return n
    return None


def apply_windows_limits(cores: int, low_priority: bool) -> None:
    """把本进程限制在指定核心数上，并可选降到 BelowNormal 优先级。

    用户在用 CPU 上网课 / 看视频时，靠这个避免 OCR 抢满所有核。
    亲和性必须在 onnxruntime 建线程池**之前**设，子线程会继承。
    """
    if os.name != "nt":
        return
    import ctypes
    from ctypes import wintypes

    k32 = ctypes.WinDLL("kernel32", use_last_error=True)
    k32.OpenProcess.restype = wintypes.HANDLE
    k32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    k32.SetPriorityClass.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    k32.SetProcessAffinityMask.argtypes = [wintypes.HANDLE, ctypes.c_size_t]

    # 必须用 OpenProcess 拿真句柄；GetCurrentProcess() 的伪句柄
    # 对 SetProcessAffinityMask 无效（会返回 ERROR_INVALID_HANDLE=6）
    PROCESS_SET_QUOTA = 0x0100
    PROCESS_SET_INFORMATION = 0x0200
    handle = k32.OpenProcess(PROCESS_SET_QUOTA | PROCESS_SET_INFORMATION, False, k32.GetCurrentProcessId())
    if not handle:
        print(f"⚠ 无法获取进程句柄（错误码 {ctypes.get_last_error()}）", flush=True)
        return

    try:
        if low_priority:
            BELOW_NORMAL_PRIORITY_CLASS = 0x00004000
            if k32.SetPriorityClass(handle, BELOW_NORMAL_PRIORITY_CLASS):
                print("已设进程优先级 → BelowNormal", flush=True)
            else:
                print(f"⚠ 设置优先级失败（错误码 {ctypes.get_last_error()}）", flush=True)

        if cores > 0:
            mask = (1 << cores) - 1
            if k32.SetProcessAffinityMask(handle, mask):
                print(f"已绑定 CPU 亲和性 → {cores} 个核（mask={mask}）", flush=True)
            else:
                print(f"⚠ 设置亲和性失败（错误码 {ctypes.get_last_error()}）", flush=True)
    finally:
        k32.CloseHandle(handle)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("pdf")
    ap.add_argument("--out", default=None)
    ap.add_argument("--dpi", type=int, default=200)
    ap.add_argument("--start", type=int, default=1)
    ap.add_argument("--end", type=int, default=0)
    ap.add_argument("--cores", type=int, default=0, help="限制到前 N 个逻辑核（0=不限制）")
    ap.add_argument("--low-priority", action="store_true", help="降到 BelowNormal 优先级")
    args = ap.parse_args()

    apply_windows_limits(args.cores, args.low_priority)

    pdf_path = pathlib.Path(args.pdf)
    if not pdf_path.is_file():
        print(f"找不到 PDF: {pdf_path}", file=sys.stderr)
        return 2

    out_dir = pathlib.Path(args.out) if args.out else pdf_path.parent / "页文本"
    book_dir = out_dir / pdf_path.stem
    book_dir.mkdir(parents=True, exist_ok=True)
    index_path = book_dir / "_index.jsonl"

    doc = pymupdf.open(pdf_path)
    total = doc.page_count
    end = args.end if args.end else total

    print(f"PDF: {pdf_path.name}", flush=True)
    print(f"总页数: {total}，本次范围: {args.start}..{end}", flush=True)
    print(f"输出: {book_dir}", flush=True)
    print("加载 OCR 模型…", flush=True)
    engine = RapidOCR()
    print("模型就绪，开始。", flush=True)

    done = skipped = failed = chars_total = 0
    mapped = 0
    t0 = time.time()

    with index_path.open("w", encoding="utf-8") as idx:
        for n in range(args.start, min(end, total) + 1):
            txt_path = book_dir / f"P{n:03d}.txt"
            if txt_path.exists() and txt_path.stat().st_size > 0:
                skipped += 1
                continue
            try:
                page = doc.load_page(n - 1)
                arr = pixmap_to_array(page, args.dpi)
                result, _ = engine(arr)
                text, lines = boxes_to_text(result)
                printed = guess_printed_page(lines)
                # 先写临时文件再改名：进程被中途杀掉也不会留下半截文本
                tmp_path = txt_path.with_suffix(".txt.tmp")
                tmp_path.write_text(text, encoding="utf-8")
                tmp_path.replace(txt_path)
                chars_total += len(text)
                done += 1
                if printed is not None:
                    mapped += 1
                head = " ".join(text.split())[:80]
                idx.write(
                    json.dumps(
                        {"page": n, "printed": printed, "chars": len(text), "head": head},
                        ensure_ascii=False,
                    )
                    + "\n"
                )
                idx.flush()
                if done % 10 == 0 or n == end:
                    elapsed = time.time() - t0
                    rate = done / elapsed if elapsed > 0 else 0
                    left = (min(end, total) - n) / rate if rate > 0 else 0
                    print(
                        f"[{n}/{min(end, total)}] P{n:03d} {len(text):5d}字 "
                        f"{'书页'+str(printed) if printed else '无页码'} "
                        f"| {rate:.2f}页/秒 剩约{left/60:.1f}分",
                        flush=True,
                    )
            except Exception as exc:  # 单页失败不中断整本
                failed += 1
                print(f"[{n}] 失败: {exc}", flush=True)

    doc.close()
    print("=" * 60, flush=True)
    print(
        f"完成：新处理 {done} 页，跳过 {skipped} 页，失败 {failed} 页，"
        f"共 {chars_total} 字，页码解析 {mapped} 页，耗时 {(time.time()-t0)/60:.1f} 分钟",
        flush=True,
    )
    print(f"索引: {index_path}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
