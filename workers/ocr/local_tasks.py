"""Small transport for the loopback MinerU Tasks v1 protocol. No ambient authentication."""
from __future__ import annotations

from dataclasses import dataclass
from http.client import HTTPConnection, HTTPException
import json
from pathlib import Path
import re
import time
from typing import Callable

from document import Problem, record, sha256
from .batches import MAX_RESULT, run_batches

_MAX_JSON = 1024 * 1024
_FILE_STATES = {"waiting-file", "pending", "running", "completed", "failed", "canceled"}
_TASK_STATES = _FILE_STATES | {"partial"}
_TERMINAL = {"failed", "canceled", "partial", "completed"}


def _invalid():
    return Problem("OCR_PROTOCOL", "MinerU 任务或文件标识不匹配，请检查服务是否支持 Tasks v1。")


def _identity(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-][A-Za-z0-9_.-]{0,191}", value):
        raise _invalid()
    return value


@dataclass
class Tasks:
    port: int
    cancelled: Callable[[], bool]
    timeout: float = 3600
    interval: float = 1

    def _check(self):
        if self.cancelled():
            raise Problem("CANCELLED", "已取消识别。")

    def _same(self, url, expected):
        # Reconstruct every request path from validated identities. A response
        # never gets to redirect the book to another host, port or endpoint.
        if url not in (expected, f"http://127.0.0.1:{self.port}{expected}", f"http://localhost:{self.port}{expected}"):
            raise _invalid()

    def _request(self, method, path, *, payload=None, upload=None, download=None, abort=False):
        if not abort:
            self._check()
        if type(self.port) is not int or not 1024 <= self.port <= 65535:
            raise Problem("OCR_SETUP", "请在主页配置 MinerU 本机服务端口。")
        conn = HTTPConnection("127.0.0.1", self.port, timeout=2 if abort else 30)
        try:
            if upload:
                conn.putrequest("PUT", path)
                conn.putheader("Content-Type", "application/octet-stream")
                conn.putheader("Content-Length", str(upload.stat().st_size))
                conn.endheaders()
                with upload.open("rb") as src:
                    while chunk := src.read(256 * 1024):
                        self._check()
                        conn.send(chunk)
            elif payload is not None:
                conn.request(method, path, json.dumps(payload).encode(), {"Content-Type": "application/json"})
            else:
                conn.request(method, path)
            with conn.getresponse() as response:
                if not 200 <= response.status < 300:
                    if response.status in (404, 405):
                        raise Problem("OCR_PROTOCOL", "找不到 MinerU Tasks v1，请使用独立 API 端口，不要填网页地址。")
                    if response.status in (401, 403):
                        raise Problem("OCR_AUTH", "此接口要求认证，工作台只支持无需密钥的本机服务。")
                    if response.status == 413:
                        raise Problem("OCR_LIMIT", "本机服务拒绝过大的批次，请缩小页码范围。")
                    raise Problem("OCR_HTTP", f"本机服务返回 HTTP {response.status}。请检查服务日志。")
                limit = MAX_RESULT if download else _MAX_JSON
                length = response.getheader("Content-Length")
                if length is not None and (not length.isdecimal() or int(length) > limit):
                    raise _invalid()
                if download:
                    received = 0
                    with download.open("xb") as out:
                        while chunk := response.read(256 * 1024):
                            self._check()
                            received += len(chunk)
                            if received > limit:
                                raise _invalid()
                            out.write(chunk)
                    if received == 0 or (length and int(length) != received):
                        raise _invalid()
                    return None
                raw = response.read(limit+1)
                if len(raw) > limit or (length and int(length) != len(raw)):
                    raise _invalid()
                if upload or abort:
                    return None
                data = json.loads(raw)
                if not isinstance(data, dict):
                    raise _invalid()
                return data
        except (ValueError, UnicodeError, RecursionError) as exc:
            raise _invalid() from exc
        except (OSError, HTTPException) as exc:
            raise Problem("OCR_NETWORK", "本机 MinerU 连接失败或中断。请确认独立服务正在运行，并核对主页地址。") from exc
        finally:
            conn.close()

    def _snapshot(self, data, item, expected=None):
        rows = data.get("files")
        if (not isinstance(rows, list) or len(rows) != 1 or not isinstance(rows[0], dict)
                or not isinstance(data.get("status"), str) or data["status"] not in _TASK_STATES):
            raise _invalid()
        row = rows[0]
        ids = _identity(data.get("task_id")), _identity(row.get("file_id"))
        link = row.get("upload")
        if (row.get("file_name") != item["file_name"] or not isinstance(row.get("status"), str)
                or row["status"] not in _FILE_STATES
                or (link is not None and (not isinstance(link, dict) or row["status"] != "waiting-file"))):
            raise _invalid()
        if expected and (ids != expected or data.get("output_formats") != ["default"]
                         or type(row.get("bytes")) is not int or row["bytes"] != item["bytes"]):
            raise _invalid()
        return ids, row

    def submit(self, group: Path, selected: Path, bundle: Path):
        item = {"file_name": "selected.pdf", "bytes": selected.stat().st_size, "sha256sum": sha256(selected)}
        # Let the local server pick a supported tier. Never fall back to a cloud endpoint.
        created = self._request("POST", "/v1/tasks", payload={
            "files": [item], "output_formats": ["default"], "ocr_mode": "ocr"})
        ids, _ = self._snapshot(created, item)
        task_id, file_id = ids
        path = "/v1/tasks/" + task_id
        terminal = False
        try:
            record(group / "task.json", {"task_id": task_id, "file_id": file_id})
            deadline = time.monotonic() + self.timeout
            uploaded = False
            while True:
                if time.monotonic() >= deadline:
                    raise Problem("OCR_TIMEOUT", "等待本机 MinerU 任务超时，可保留已完成批次重试。")
                data = self._request("GET", path)
                _, row = self._snapshot(data, item, ids)
                terminal = data["status"] in _TERMINAL
                if terminal:
                    if data["status"] != "completed" or row["status"] != "completed":
                        raise Problem("OCR_FAILED", "MinerU 未完成这一批的识别，请检查本机任务记录。")
                    result = f"/v1/files/{file_id}/content"
                    self._same(row.get("result_url"), result)
                    self._request("GET", result, download=bundle)
                    return
                if row["status"] != "waiting-file":
                    uploaded = True
                link = row.get("upload")
                if link is not None and not uploaded:
                    if not isinstance(link, dict):
                        raise _invalid()
                    target = f"{path}/uploads/{file_id}"
                    self._same(link.get("url"), target)
                    self._request("PUT", target, upload=selected)
                    uploaded = True
                    continue
                until = time.monotonic()+self.interval
                while (left := until-time.monotonic()) > 0:
                    self._check()
                    time.sleep(min(.20, left))
        finally:
            if not terminal:
                try:
                    self._request("POST", path+"/cancel", abort=True)
                except Problem:
                    pass  # The owner's cancellation stands even if the local server went away.


@dataclass
class LocalAPI:
    port: int
    cancelled: Callable[[], bool]
    notify: Callable
    reuse: Path | None = None
    keep_empty: bool = False

    def recognize(self, pdf: Path, pages: list[int], work: Path):
        client = Tasks(self.port, self.cancelled)
        return run_batches(pdf, pages, work, {"engine": "MinerU Tasks v1", "port": self.port, "mode": "ocr"},
                           client.submit, self.cancelled, self.notify, self.reuse,
                           keep_empty=self.keep_empty)
