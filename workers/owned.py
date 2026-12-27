"""Isolated child ownership and cancellation, adapted from pdf-to-epub.
Source scripts/mineru_local.py SHA256: 4e5ff61b7779153c251fb57078173980abe7b2f429b807c58679b829c85e3bf9
Only process lifetime management is embedded, without the vendor CLI or any profile.
"""
import math
import os
from pathlib import Path
import signal
import subprocess
import time

class ProcessError(ValueError):
    """A fixed, content-free diagnostic; CLI details remain in local logs."""

    def __init__(self, code, message=None):
        self.code = str(code)
        super().__init__(message or f"Owned process failed ({self.code}); inspect the saved local logs.")


def _timeout(value):
    if value is None:
        return None
    try:
        seconds = float(value)
    except (TypeError, ValueError):
        raise ProcessError("invalid_timeout") from None
    if not math.isfinite(seconds) or seconds <= 0:
        raise ProcessError("invalid_timeout")
    return seconds


def _cancelled(event):
    return event is not None and event.is_set()


def _windows_process(command, *, cwd, env, log_path, timeout, cancel_event):
    """CreateProcessW rather than Popen: Popen closes the primary thread early."""
    import ctypes
    import msvcrt
    from ctypes import wintypes as w

    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    ULONG_PTR = ctypes.c_size_t

    class STARTUPINFO(ctypes.Structure):
        _fields_ = [("cb", w.DWORD), ("lpReserved", w.LPWSTR), ("lpDesktop", w.LPWSTR), ("lpTitle", w.LPWSTR),
                    ("dwX", w.DWORD), ("dwY", w.DWORD), ("dwXSize", w.DWORD), ("dwYSize", w.DWORD),
                    ("dwXCountChars", w.DWORD), ("dwYCountChars", w.DWORD), ("dwFillAttribute", w.DWORD),
                    ("dwFlags", w.DWORD), ("wShowWindow", w.WORD), ("cbReserved2", w.WORD),
                    ("lpReserved2", ctypes.POINTER(w.BYTE)), ("hStdInput", w.HANDLE), ("hStdOutput", w.HANDLE), ("hStdError", w.HANDLE)]

    class PROCESSINFO(ctypes.Structure):
        _fields_ = [("hProcess", w.HANDLE), ("hThread", w.HANDLE), ("dwProcessId", w.DWORD), ("dwThreadId", w.DWORD)]

    class BASICLIMIT(ctypes.Structure):
        _fields_ = [("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64),
                    ("LimitFlags", w.DWORD), ("MinimumWorkingSetSize", ULONG_PTR), ("MaximumWorkingSetSize", ULONG_PTR),
                    ("ActiveProcessLimit", w.DWORD), ("Affinity", ULONG_PTR), ("PriorityClass", w.DWORD), ("SchedulingClass", w.DWORD)]

    class IOCOUNTERS(ctypes.Structure):
        _fields_ = [(name, ctypes.c_uint64) for name in ("ReadOperationCount", "WriteOperationCount", "OtherOperationCount", "ReadTransferCount", "WriteTransferCount", "OtherTransferCount")]

    class EXTENDEDLIMIT(ctypes.Structure):
        _fields_ = [("BasicLimitInformation", BASICLIMIT), ("IoInfo", IOCOUNTERS), ("ProcessMemoryLimit", ULONG_PTR),
                    ("JobMemoryLimit", ULONG_PTR), ("PeakProcessMemoryUsed", ULONG_PTR), ("PeakJobMemoryUsed", ULONG_PTR)]

    class ACCOUNTING(ctypes.Structure):
        _fields_ = [("TotalUserTime", ctypes.c_int64), ("TotalKernelTime", ctypes.c_int64), ("ThisPeriodTotalUserTime", ctypes.c_int64),
                    ("ThisPeriodTotalKernelTime", ctypes.c_int64), ("TotalPageFaultCount", w.DWORD),
                    ("TotalProcesses", w.DWORD), ("ActiveProcesses", w.DWORD), ("TotalTerminatedProcesses", w.DWORD)]

    kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, w.LPCWSTR]
    kernel.CreateJobObjectW.restype = w.HANDLE
    kernel.SetInformationJobObject.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD]
    kernel.SetInformationJobObject.restype = w.BOOL
    kernel.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
    kernel.AssignProcessToJobObject.restype = w.BOOL
    kernel.CreateProcessW.argtypes = [w.LPCWSTR, w.LPWSTR, ctypes.c_void_p, ctypes.c_void_p, w.BOOL, w.DWORD, ctypes.c_void_p,
                                     w.LPCWSTR, ctypes.POINTER(STARTUPINFO), ctypes.POINTER(PROCESSINFO)]
    kernel.CreateProcessW.restype = w.BOOL
    kernel.ResumeThread.argtypes = [w.HANDLE]
    kernel.ResumeThread.restype = w.DWORD
    kernel.WaitForSingleObject.argtypes = [w.HANDLE, w.DWORD]
    kernel.WaitForSingleObject.restype = w.DWORD
    kernel.GetExitCodeProcess.argtypes = [w.HANDLE, ctypes.POINTER(w.DWORD)]
    kernel.GetExitCodeProcess.restype = w.BOOL
    kernel.TerminateJobObject.argtypes = [w.HANDLE, w.UINT]
    kernel.TerminateJobObject.restype = w.BOOL
    kernel.TerminateProcess.argtypes = [w.HANDLE, w.UINT]
    kernel.TerminateProcess.restype = w.BOOL
    kernel.QueryInformationJobObject.argtypes = [w.HANDLE, ctypes.c_int, ctypes.c_void_p, w.DWORD, ctypes.c_void_p]
    kernel.QueryInformationJobObject.restype = w.BOOL
    kernel.CloseHandle.argtypes = [w.HANDLE]
    kernel.CloseHandle.restype = w.BOOL

    job = kernel.CreateJobObjectW(None, None)
    if not job:
        raise ProcessError("process_job_create_failed")
    process = PROCESSINFO()
    assigned = False
    started = time.monotonic()
    exit_code = None
    status = "failed"
    cleanup_verified = False
    interrupted = False
    try:
        limits = EXTENDEDLIMIT()
        limits.BasicLimitInformation.LimitFlags = 0x00002000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not kernel.SetInformationJobObject(job, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
            raise ProcessError("process_job_config_failed")
        with Path(log_path).open("ab", buffering=0) as log, open(os.devnull, "rb", buffering=0) as null:
            os.set_inheritable(log.fileno(), True)
            os.set_inheritable(null.fileno(), True)
            startup = STARTUPINFO()
            startup.cb = ctypes.sizeof(startup)
            startup.dwFlags = 0x00000100  # STARTF_USESTDHANDLES
            startup.hStdInput = msvcrt.get_osfhandle(null.fileno())
            startup.hStdOutput = startup.hStdError = msvcrt.get_osfhandle(log.fileno())
            env_text = "\0".join(f"{key}={value}" for key, value in sorted(env.items(), key=lambda x: x[0].upper())) + "\0\0"
            env_buffer = ctypes.create_unicode_buffer(env_text)
            command_buffer = ctypes.create_unicode_buffer(subprocess.list2cmdline([str(item) for item in command]))
            flags = 0x00000004 | 0x08000000 | 0x00000400  # suspended, hidden, Unicode env
            try:
                if not kernel.CreateProcessW(str(command[0]), command_buffer, None, None, True, flags, env_buffer,
                                             str(cwd), ctypes.byref(startup), ctypes.byref(process)):
                    raise ProcessError("process_start_failed")
            finally:
                os.set_inheritable(log.fileno(), False)
                os.set_inheritable(null.fileno(), False)
            if not kernel.AssignProcessToJobObject(job, process.hProcess):
                # The primary thread is still suspended: no uncontrolled descendants exist.
                raise ProcessError("process_job_assign_failed")
            assigned = True
            if kernel.ResumeThread(process.hThread) == 0xFFFFFFFF:
                raise ProcessError("process_resume_failed")
            while True:
                wait_result = kernel.WaitForSingleObject(process.hProcess, 100)
                if wait_result == 0:
                    code = w.DWORD()
                    if not kernel.GetExitCodeProcess(process.hProcess, ctypes.byref(code)):
                        raise ProcessError("process_exit_check_failed")
                    exit_code = int(code.value)
                    status = "done" if exit_code == 0 else "failed"
                    break
                if wait_result == 0xFFFFFFFF:
                    raise ProcessError("process_wait_failed")
                if _cancelled(cancel_event):
                    status = "cancelled"
                    break
                if timeout is not None and time.monotonic() - started >= timeout:
                    status = "timeout"
                    break
    except KeyboardInterrupt:
        status = "cancelled"
        interrupted = True
    finally:
        if process.hProcess:
            if assigned:
                # Also removes a worker that outlives a successfully exited CLI.
                kernel.TerminateJobObject(job, 1)
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline:
                    accounting = ACCOUNTING()
                    if kernel.QueryInformationJobObject(job, 1, ctypes.byref(accounting), ctypes.sizeof(accounting), None):
                        if accounting.ActiveProcesses == 0:
                            cleanup_verified = True
                            break
                    time.sleep(0.05)
            else:
                kernel.TerminateProcess(process.hProcess, 1)
                cleanup_verified = kernel.WaitForSingleObject(process.hProcess, 10000) == 0
            kernel.CloseHandle(process.hThread)
            kernel.CloseHandle(process.hProcess)
        else:
            cleanup_verified = True
        kernel.CloseHandle(job)  # kill-on-close remains the final resource safety net
    return {"status": status, "exit_code": exit_code, "pid": int(process.dwProcessId),
            "cleanup_verified": cleanup_verified, "elapsed_seconds": round(time.monotonic() - started, 3),
            "keyboard_interrupt": interrupted}


def run_owned_process(command, *, cwd, env, log_path, timeout=3600, cancel_event=None):
    """Run a dedicated process tree and write all stdout/stderr to ``log_path``.

    Result keys: status (done/failed/cancelled/timeout), exit_code, pid,
    cleanup_verified, elapsed_seconds, keyboard_interrupt. A cleanup failure must
    never be considered a successful acquisition. This primitive is reusable for
    another local MinerU skill; the caller supplies a *local* command and env.
    """
    command = [str(item) for item in command]
    if not command or not Path(command[0]).is_file():
        raise ProcessError("process_executable_missing")
    timeout = _timeout(timeout)
    Path(log_path).parent.mkdir(parents=True, exist_ok=True)
    if _cancelled(cancel_event):
        return {"status": "cancelled", "exit_code": None, "pid": None, "cleanup_verified": True, "elapsed_seconds": 0, "keyboard_interrupt": False}
    if os.name == "nt":
        return _windows_process(command, cwd=cwd, env=env, log_path=log_path, timeout=timeout, cancel_event=cancel_event)
    started = time.monotonic()
    process = None
    status = "failed"
    interrupted = False
    cleanup_verified = False
    try:
        with Path(log_path).open("ab") as log:
            process = subprocess.Popen(command, cwd=str(cwd), env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True)
            while process.poll() is None:
                if _cancelled(cancel_event):
                    status = "cancelled"
                    break
                if timeout is not None and time.monotonic() - started >= timeout:
                    status = "timeout"
                    break
                time.sleep(0.1)
            else:
                status = "done" if process.returncode == 0 else "failed"
    except KeyboardInterrupt:
        status, interrupted = "cancelled", True
    except OSError:
        raise ProcessError("process_start_failed") from None
    finally:
        if process is not None:
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            process.wait(timeout=10)
            cleanup_verified = True
    return {"status": status, "exit_code": process.returncode if process else None, "pid": process.pid if process else None,
            "cleanup_verified": cleanup_verified, "elapsed_seconds": round(time.monotonic() - started, 3), "keyboard_interrupt": interrupted}
