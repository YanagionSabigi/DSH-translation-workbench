"""Local print/EPUB studio entry point. The host owns the working directory."""
from __future__ import annotations

import json
from pathlib import Path
import sys
import traceback

sys.path.insert(0, str(Path(__file__).resolve().parent))
from document import Problem
from pdf_epub import watch_host


class Stop:
    def __init__(self, root, watched):
        self.cancel = root/'cancel'
        self.parent = watch_host() if watched else None

    def is_set(self):
        return self.cancel.exists() or bool(self.parent and self.parent.is_set())


def run():
    root = Path.cwd()
    stop = Stop(root, '--watch-host' in sys.argv)
    def send(event):
        print(json.dumps(event, ensure_ascii=False), flush=True)
    def notify(stage):
        if stop.is_set():
            raise Problem('CANCEL', '已取消排版。')
        send({'status': 'progress', 'stage': stage})
    try:
        from export.press import produce
        result = produce(root, notify, stop)
        send(result)
    except Exception as error:
        if isinstance(error, Problem):
            message = str(error)
        elif isinstance(error, ImportError):
            message = '缺少排版依赖。请检查 Python、PyMuPDF 和 Pillow。'
        elif isinstance(error, OSError):
            message = '无法读取或写入试样，请检查本机文件和空间。'
        else:
            message = '试排未完成。请检查图像、字体及书稿内容，或先单独输出 EPUB。'
        with (root/'error.log').open('a',encoding='utf8') as log:
            traceback.print_exc(file=log)
        send({'status': 'error', 'message': message[:300]})
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(run())
