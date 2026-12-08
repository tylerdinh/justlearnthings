"""Loaded by Python inside the Windows sandbox, where some things the standard library does go wrong.
Holds nothing back: the AppContainer does that."""
import sys

if sys.platform == "win32":
    import _winapi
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
