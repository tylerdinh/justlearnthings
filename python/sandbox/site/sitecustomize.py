"""Loaded by Python inside the Windows sandbox, where two things the standard library does go wrong.
Holds nothing back: the AppContainer does that."""
import sys

if sys.platform == "win32":
    import _winapi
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
