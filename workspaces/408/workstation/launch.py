# -*- coding: utf-8 -*-
"""One-click launcher for 408 Local Review Workstation.
Auto-delegates to the textbook venv Python (with pymupdf + Pillow) via Unicode CreateProcessW,
so the .bat wrapper stays 100% pure ASCII and immune to Windows cmd.exe codepage issues.
"""
import os
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser

WS_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_408 = os.environ.get("STUDY_408_ROOT") or os.path.dirname(WS_DIR)
_VENV_CANDIDATES = [
    os.environ.get("STUDY_VENV_PY", ""),
    os.path.normpath(os.path.join(ROOT_408, "..", "教材", "工具", ".venv", "Scripts", "python.exe")),
    os.path.normpath(os.path.join(ROOT_408, "..", "..", "tools", "textbook-ocr", ".venv", "Scripts", "python.exe")),
]
VENV_PY = next((p for p in _VENV_CANDIDATES if p and os.path.isfile(p)), "")

# Ensure we run inside the venv that has pymupdf + Pillow (when available)
if VENV_PY and os.path.normcase(os.path.abspath(sys.executable)) != os.path.normcase(os.path.abspath(VENV_PY)):
    raise SystemExit(subprocess.call([VENV_PY, os.path.abspath(__file__), *sys.argv[1:]]))

# Force UTF-8 console output when possible
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

if WS_DIR not in sys.path:
    sys.path.insert(0, WS_DIR)

PORT = int(os.environ.get("PORT_408", "18408"))
URL = f"http://127.0.0.1:{PORT}/"


def is_running():
    try:
        with urllib.request.urlopen(URL + "api/health", timeout=1.0) as r:
            return r.status == 200
    except Exception:
        return False


def open_browser_soon():
    for _ in range(40):
        if is_running():
            webbrowser.open(URL)
            return
        time.sleep(0.25)
    webbrowser.open(URL)


def main():
    if "--check" in sys.argv:
        import pymupdf
        import PIL
        print("LAUNCH_OK", URL, "pymupdf=", pymupdf.__version__ if hasattr(pymupdf, "__version__") else "ok")
        return 0

    print("========================================================")
    print("  408 本地复习工作站（导图 · 双教材原页 · 200题 · 验算）")
    print(f"  访问地址: {URL}")
    print(f"  数据落盘: {os.path.join(ROOT_408, '_review_data')}")
    print("  提示: 保持本窗口开启即可使用，关闭窗口自动停止服务")
    print("========================================================", flush=True)

    if is_running():
        print("检测到工作站已在运行，正在为你打开浏览器...", flush=True)
        webbrowser.open(URL)
        return 0

    threading.Thread(target=open_browser_soon, daemon=True).start()
    import server
    server.main()
    return 0


if __name__ == "__main__":
    sys.exit(main() or 0)
