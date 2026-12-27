"""Local CLI OCR adapter. This transport never starts a server or makes API calls."""
from __future__ import annotations

from dataclasses import dataclass
import shutil
import os
from pathlib import Path
import tempfile
from typing import Callable

from document import Problem, record
from .batches import run_batches
from owned import ProcessError, run_owned_process

# Run in the installation's own interpreter. Verify effective settings, not just
# the file we wrote. No API URL, model downloads or LLM postprocessing.
_PROBE = """
import importlib.metadata, os
from pathlib import Path
import mineru.config as settings
cfg = settings.get_config() if hasattr(settings, 'get_config') else settings.config
ok = (cfg.model.source == 'local' and not cfg.model.vlm.server_url.strip() and
      not cfg.llm_aided.features.title_leveling and
      not cfg.llm_aided.features.cross_page_table_cell_merge and
      Path(settings.get_config_file_path()).resolve() == Path(os.environ['MINERU_CONFIG']).resolve() and
      Path(cfg.model.base_dir).resolve() == Path(os.environ['WB_LOCAL_MODELS']).resolve() and
      importlib.metadata.version('mineru') == '4.4.2' and
      importlib.metadata.version('docvortex') == '0.8.4')
raise SystemExit(0 if ok else 2)
"""


def _environment(runtime, models):
    allowed = {"SYSTEMROOT", "WINDIR", "COMSPEC", "PATH", "PATHEXT", "SYSTEMDRIVE",
               "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMDATA", "PROCESSOR_ARCHITECTURE",
               "USERPROFILE", "HOMEDRIVE", "HOMEPATH", "LOCALAPPDATA", "APPDATA", "NUMBER_OF_PROCESSORS"}
    env = {k: v for k, v in os.environ.items() if k.upper() in allowed}
    config = runtime / "config.yaml"
    record(config, {"model": {"source": "local", "base_dir": models.as_posix(),
                              "small_backend": "torch", "vlm": {"engine": "lmdeploy"}}})
    env.update(MINERU_HOME=str(runtime), MINERU_CONFIG=str(config), WB_LOCAL_MODELS=str(models),
               MINERU_LONG_PAGE_PAGINATION="off", MINERU_UPDATE_CHECK_ENABLED="false",
               HF_HUB_OFFLINE="1", MODELSCOPE_OFFLINE="1", TRANSFORMERS_OFFLINE="1",
               HF_HUB_DISABLE_TELEMETRY="1", GRADIO_ANALYTICS_ENABLED="False",
               PYTHONUTF8="1", PYTHONIOENCODING="utf-8", PYTHONNOUSERSITE="1",
               MINERU_PROCESSING_WINDOW_SIZE="3", MINERU_PDF_RENDER_THREADS="2",
               TEMP=str(runtime), TMP=str(runtime), XDG_CACHE_HOME=str(runtime / "cache"),
               OMP_NUM_THREADS="5", MKL_NUM_THREADS="5", CUDA_VISIBLE_DEVICES="-1")
    return env


@dataclass
class LocalMinerU:
    root: Path
    cancelled: Callable[[], bool]
    notify: Callable
    reuse: Path | None = None
    keep_empty: bool = False

    @property
    def bin(self):
        return self.root / ".venv" / "Scripts"

    def available(self):
        return (self.root.is_absolute() and (self.bin / "mineru-kit.exe").is_file()
                and (self.bin / "python.exe").is_file() and (self.root / "models").is_dir())

    def is_set(self):
        return self.cancelled()

    def _run(self, command, tmp, env, log, probe=False):
        try:
            result = run_owned_process(command, cwd=tmp, env=env, log_path=log,
                                       timeout=90 if probe else 1800, cancel_event=self)
        except (OSError, ProcessError) as exc:
            raise Problem("OCR_START", "无法启动隔离识别进程，请检查本地引擎。") from exc
        if self.cancelled() or result["status"] == "cancelled":
            raise Problem("CANCELLED", "已取消识别。")
        if result["status"] == "timeout":
            raise Problem("OCR_TIMEOUT", "本地识别超时，请缩小页码范围后重试。")
        if result["status"] != "done" or not result["cleanup_verified"]:
            if probe:
                raise Problem("OCR_SETUP", "本地识别器版本或离线配置未经验证，未发送材料。")
            raise Problem("OCR_FAILED", "识别失败，请检查模型、内存和文件权限，或缩小页码范围。")

    def recognize(self, pdf: Path, pages: list[int], work: Path):
        if not self.available():
            raise Problem("OCR_SETUP", "未找到已配置的本地识别器。")
        with tempfile.TemporaryDirectory(prefix="dwt-ocr-") as d:
            tmp = Path(d)
            env = _environment(tmp, (self.root / "models").resolve())
            self._run([self.bin / "python.exe", "-I", "-c", _PROBE], tmp, env, work / "ocr-probe.log", True)
            def submit(group, selected, bundle):
                src = tmp / (group.name + ".pdf")
                dst = tmp / (group.name + ".zip")
                shutil.copyfile(selected, src)
                self._run([self.bin / "mineru-kit.exe", "parse", src, "--tier", "basic",
                           "--format", "zip", "--output", dst, "--pages", "all", "--ocr-mode", "ocr"],
                          tmp, env, group / "process.log")
                if not dst.is_file():
                    raise Problem("DELIVERY", "识别器未返回结果包。")
                shutil.copyfile(dst, bundle)

            return run_batches(pdf, pages, work, {"engine": "MinerU 4.4.2", "tier": "basic", "device": "cpu"},
                               submit, self.cancelled, self.notify, self.reuse,
                               keep_empty=self.keep_empty)
