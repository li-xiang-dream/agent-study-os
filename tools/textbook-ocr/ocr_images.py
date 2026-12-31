"""对图片（手机拍摄的书页）做 OCR，输出与文本库同格式的 .txt。

用途：PDF 里缺页时，用户拍照片补进来，仍能进检索库。
图片原图保留，供 L3 视觉核对；本脚本只产出文本。

用法：
    python ocr_images.py <输出目录> <图片1> [图片2 ...]
"""
import pathlib
import sys

import numpy as np
import pymupdf
from rapidocr_onnxruntime import RapidOCR


def boxes_to_text(result) -> str:
    if not result:
        return ""
    items = []
    for box, text, _score in result:
        if not text:
            continue
        ys = [p[1] for p in box]
        xs = [p[0] for p in box]
        items.append((min(ys), min(xs), text))
    items.sort(key=lambda it: (round(it[0] / 12), it[1]))
    return "\n".join(it[2] for it in items)


def load_image(path: pathlib.Path, clip: tuple[float, float, float, float] | None = None, scale: float = 1.0) -> np.ndarray:
    """用 PyMuPDF 读图片，统一成 RGB 数组（与 PDF 渲染路径一致）。

    clip = (left, top, right, bottom)，取值 0~1 的比例，用于裁掉照片里拍到的对面半页。
    """
    doc = pymupdf.open(path)
    page = doc.load_page(0)
    rect = page.rect
    if clip:
        l, t, r, b = clip
        rect = pymupdf.Rect(
            page.rect.x0 + page.rect.width * l,
            page.rect.y0 + page.rect.height * t,
            page.rect.x0 + page.rect.width * r,
            page.rect.y0 + page.rect.height * b,
        )
    zoom = scale
    if max(rect.width, rect.height) * zoom > 2600:
        zoom = 2600 / max(rect.width, rect.height)
    pix = page.get_pixmap(
        clip=rect if clip else None,
        matrix=pymupdf.Matrix(zoom, zoom),
        colorspace=pymupdf.csRGB,
        alpha=False,
    )
    arr = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)
    doc.close()
    return arr


def main() -> int:
    if len(sys.argv) < 3:
        print(__doc__, file=sys.stderr)
        return 2

    args = sys.argv[1:]
    clip = None
    scale = 1.0
    while args and args[0] in ("--clip", "--scale"):
        if args[0] == "--clip":
            l, t, r, b = (float(x) for x in args[1].split(","))
            clip = (l, t, r, b)
        else:
            scale = float(args[1])
        args = args[2:]

    out_dir = pathlib.Path(args[0])
    out_dir.mkdir(parents=True, exist_ok=True)

    engine = RapidOCR()
    for raw in args[1:]:
        path = pathlib.Path(raw)
        if not path.is_file():
            print(f"跳过（不存在）: {path}", file=sys.stderr)
            continue
        arr = load_image(path, clip, scale)
        result, _ = engine(arr)
        text = boxes_to_text(result)
        dest = out_dir / f"{path.stem}.txt"
        dest.write_text(text, encoding="utf-8")
        print(f"{path.name}: {len(text)} 字 -> {dest.name}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
