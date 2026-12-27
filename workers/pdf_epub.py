"""Local PDF to EPUB worker and command. UTF-8 JSON lines on request."""
from __future__ import annotations

import argparse
import contextlib
import json
import os
import threading
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from document import Problem, clean


def watch_host():
    """An anonymous stdin pipe belongs to our launcher. EOF also detects a hard exit."""
    lost = threading.Event()

    def watch():
        try:
            while os.read(sys.stdin.fileno(), 1):
                pass
        except (OSError, ValueError):
            pass
        finally:
            lost.set()

    threading.Thread(target=watch, daemon=True, name="publication-parent").start()
    return lost


def _pick_pdf():
    import tkinter as tk
    from tkinter import filedialog
    root = tk.Tk()
    root.withdraw()
    try:
        answer = filedialog.askopenfilename(parent=root, title="选择要转换的中文 PDF",
                                            filetypes=[("PDF 文档", "*.pdf")])
        return Path(answer) if answer else None
    finally:
        root.destroy()


def _destination(source, desktop):
    if not desktop:
        return source.with_suffix(".epub")
    base = source.stem+"（待校对）"
    for i in range(1, 10000):
        candidate = source.with_name(base+("" if i == 1 else "-"+str(i))+".epub")
        if not candidate.exists() and not candidate.is_symlink() and not candidate.with_suffix(".epub.work").exists():
            return candidate
    raise Problem("EXISTS", "同名输出过多，请指定新的输出文件名。")


def main():
    parser = argparse.ArgumentParser(description="中文 PDF 原文转 EPUB，保留原件，不调用翻译模型。")
    parser.add_argument("input", nargs="?", type=Path)
    parser.add_argument("--desktop", action="store_true", help="选择文件并在原件旁自动避开重名")
    parser.add_argument("--title")
    parser.add_argument("--author", default="")
    parser.add_argument("--output", "-o", type=Path)
    parser.add_argument("--work", type=Path)
    parser.add_argument("--pages", default="all")
    parser.add_argument("--mode", choices=("auto", "text", "ocr"), default="auto")
    parser.add_argument("--engine", help="已配置的本地 OCR 标识")
    parser.add_argument("--keep-empty-scans", action="store_true", help="保留返回空版面列表的原页影像，限 MinerU")
    parser.add_argument("--api-port", type=int, help="与已配置的本机 MinerU 端口核对")
    parser.add_argument("--reuse-work", type=Path, help=argparse.SUPPRESS)
    parser.add_argument("--inspect", action="store_true")
    parser.add_argument("--extract-only", action="store_true", help="仅保存结构化书稿，供工作台核对排版")
    parser.add_argument("--json", action="store_true")
    parser.add_argument("--cancel-file", type=Path)
    parser.add_argument("--watch-host", action="store_true", help=argparse.SUPPRESS)
    args = parser.parse_args()
    if not args.input and not args.desktop:
        parser.error("请指定 PDF 输入文件。")
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    output = sys.stdout
    lost = watch_host() if args.watch_host else None

    def emit(data):
        if args.json:
            print(json.dumps(data, ensure_ascii=False, separators=(",", ":")), file=output, flush=True)

    def cancelled():
        return bool((lost and lost.is_set()) or (args.cancel_file and args.cancel_file.exists()))

    labels = {"inspect": "检查页面", "ocr": "本机 OCR", "extract": "整理原文", "package": "编排章节", "verify": "校验成品"}

    def notify(stage, done, total):
        if cancelled():
            raise Problem("CANCELLED", "已取消转换。")
        if stage == "ocr" or done in (0, 1, total) or done % 5 == 0:
            emit({"status": "progress", "stage": stage, "done": done, "total": total})
            if args.desktop and not args.json:
                print(f"  {labels[stage]}  {done} / {total}", file=output, flush=True)

    try:
        if not args.input:
            args.input = _pick_pdf()
            if not args.input:
                return 0
        with contextlib.redirect_stdout(sys.stderr):
            from pipeline import inspect_pdf, convert
            from ocr.registry import choose, configured
            if args.keep_empty_scans and (args.mode == "text" or args.engine not in ("mineru","mineru-api")):
                raise Problem("OCR_SETUP", "保留未识别页的原图需要选择 MinerU。")
            providers = configured(cancelled, notify, reuse=args.reuse_work,
                                   keep_empty=args.keep_empty_scans) if args.mode != "text" else {}
            if args.inspect:
                data = inspect_pdf(args.input, notify)
                data.update(status="ready", ocrAvailable=bool(providers),
                            engines=[{"id": k, "label": v.label,
                                      **({"apiPort": v.api_port} if v.api_port else {}),
                                      **({"profile": v.profile} if v.profile else {})}
                                     for k, v in providers.items()])
                emit(data)
                if not args.json:
                    print(f"共 {data['pages']} 页，需识别 {data['routes'].count('ocr')} 页。", file=output)
                return 0
            target = (args.output or _destination(args.input, args.desktop)).absolute()
            work = (args.work or target.with_suffix(".epub.work")).absolute()
            title = clean(args.title or args.input.stem).strip() or "未命名"
            choice = choose(providers, args.engine) if args.mode != "text" else None
            if choice and choice.api_port and choice.api_port != args.api_port:
                raise Problem("OCR_SETUP", "本机 MinerU 地址已变化，请重新检查 PDF 后选择识别器。")
            report = convert(args.input, target, work, title=title, author=clean(args.author),
                             spec=args.pages, mode=args.mode, extract_only=args.extract_only,
                             recognizer=None, provider=choice.create if choice else None, notify=notify)
        emit(report)
        if not args.json and args.extract_only:
            print(f"已提取 {report['pages']} 页。请核对 {work / 'book.json'}。")
        elif not args.json:
            print(f"已生成待校对的 EPUB，共 {report['pages']} 页。原件保持不变。")
            print(f"直接提取 {report['native']} 页，识别 {report['ocr']} 页，空白 {report['blank']} 页。")
            print(target)
            print(f"核对记录保存在 {work}")
        return 0
    except Problem as error:
        code, message = error.code, str(error)
    except ImportError:
        code, message = "DEPENDENCY", "PDF 组件未就绪，请安装 workers/requirements.txt 中的依赖。"
    except (OSError, PermissionError):
        code, message = "STORAGE", "无法访问文件，请检查输出位置、磁盘空间和文件占用。"
    except Exception:
        if not args.json:
            import traceback
            traceback.print_exc()
        code, message = "CONVERSION", "内容解析或 EPUB 结构校验失败，未发布成品。"
    emit({"status": "error", "code": code, "message": message})
    if not args.json:
        print(message, file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
