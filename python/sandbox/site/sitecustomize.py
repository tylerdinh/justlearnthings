"""Loaded by Python inside the Windows sandbox, where some things the standard library does go wrong.
Holds nothing back: the AppContainer does that."""
import sys

if sys.platform == "win32":
    import _winapi
    import ctypes
    from ctypes import wintypes

    # A program with no window runs in the background as far as Windows knows, so it may be power-throttled: on a CPU
    # with efficiency cores, a render then takes up to about twice as long. Opting out is only a hint, so a failure is ignored.
    class _PowerThrottling(ctypes.Structure):
        _fields_ = [("Version", wintypes.ULONG), ("ControlMask", wintypes.ULONG), ("StateMask", wintypes.ULONG)]

    try:
        _kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        _kernel32.GetCurrentProcess.restype = wintypes.HANDLE
        _kernel32.SetProcessInformation.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        _speed = _PowerThrottling(1, 0x1, 0x0)  # Version 1; execution speed: never throttled.
        _kernel32.SetProcessInformation(_kernel32.GetCurrentProcess(), 4, ctypes.byref(_speed), ctypes.sizeof(_speed))  # ProcessPowerThrottling
    except (AttributeError, OSError):
        pass
    import builtins
    import io
    import os

    # A 0o700 folder (tempfile's) is for the user alone, which shuts out the AppContainer that made it.
    _mkdir = os.mkdir

    def mkdir(path, mode=0o777, *, dir_fd=None):
        return _mkdir(path, 0o777 if mode == 0o700 else mode, dir_fd=dir_fd)

    os.mkdir = mkdir

    # An AppContainer's named pipes (multiprocessing's) live under LOCAL.
    def _local(call):
        def wrapped(name, *args):
            if isinstance(name, str) and name.startswith("\\\\.\\pipe\\") and not name.startswith("\\\\.\\pipe\\LOCAL\\"):
                name = "\\\\.\\pipe\\LOCAL\\" + name[9:]
            return call(name, *args)

        return wrapped

    for _name in ("CreateNamedPipe", "CreateFile", "WaitNamedPipe"):
        setattr(_winapi, _name, _local(getattr(_winapi, _name)))

    # NUL (os.devnull, subprocess.DEVNULL) is closed to an AppContainer. A new file that goes when it is closed does
    # the same: there is nothing to read, and what is written is thrown away.
    _open, _open_file, _tmp, _opened = os.open, io.open, os.environ.get("TEMP", "."), iter(range(1 << 62))

    def _nul(file):
        return isinstance(file, str) and file.lower() in ("nul", "\\\\.\\nul")

    def _nothing():
        return _open(os.path.join(_tmp, f"nothing-{os.getpid()}-{next(_opened)}"), os.O_RDWR | os.O_CREAT | os.O_EXCL | os.O_TEMPORARY | os.O_BINARY)

    def open_fd(path, flags, mode=0o777, *, dir_fd=None):
        return _nothing() if _nul(path) else _open(path, flags, mode, dir_fd=dir_fd)

    def open_file(file, *args, **kwargs):
        return _open_file(_nothing() if _nul(file) else file, *args, **kwargs)

    os.open, io.open, builtins.open = open_fd, open_file, open_file
