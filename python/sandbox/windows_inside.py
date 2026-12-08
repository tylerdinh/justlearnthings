"""Started by windows.py inside the AppContainer: confirms the walls hold, then runs the program.

Everything tried here must fail. If anything works, the program never starts.
"""
import ctypes
import json
import os
import select
import socket
import subprocess
import sys
from ctypes.wintypes import BOOL, DWORD, HANDLE

REFUSED = 125
MARK = "jlt-sandbox: "
MAX_COMMAND = 32000  # Windows' limit is 32,767.


def refuse(why):
    sys.stderr.write(f"{MARK}{why}\n")
    sys.stderr.flush()
    os._exit(REFUSED)


def in_container():
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
    kernel32.GetCurrentProcess.restype = HANDLE
    advapi32.OpenProcessToken.argtypes = [HANDLE, DWORD, ctypes.POINTER(HANDLE)]
    advapi32.GetTokenInformation.argtypes = [HANDLE, ctypes.c_int, ctypes.c_void_p, DWORD, ctypes.POINTER(DWORD)]
    token, value, size = HANDLE(), DWORD(), DWORD()
    if not advapi32.OpenProcessToken(kernel32.GetCurrentProcess(), 0x8, ctypes.byref(token)):
        return False
    return bool(advapi32.GetTokenInformation(token, 29, ctypes.byref(value), 4, ctypes.byref(size))) and value.value == 1


def opens(pid):
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel32.OpenProcess.restype, kernel32.OpenProcess.argtypes = HANDLE, [DWORD, BOOL, DWORD]
    return any(kernel32.OpenProcess(right, False, pid) for right in (0x10, 0x1, 0x40, 0x400))  # Read, end, copy handles, query.


def makes_folder(parent):
    path = os.path.join(parent, f".jlt-escape-{os.getpid()}")
    try:
        os.mkdir(path)
    except OSError:
        return False
    os.rmdir(path)
    return True


def lists(folder):
    try:
        os.listdir(folder)
    except OSError:
        return False
    return True


def reads_key(name):
    import winreg

    try:
        winreg.CloseKey(winreg.OpenKey(winreg.HKEY_CURRENT_USER, name))
    except OSError:
        return False
    return True


def connects(address):
    """True if blocked isn't certain. A block answers 10013 at once; with no network at all it's 10051 or 10065."""
    with socket.socket() as s:
        s.setblocking(False)
        e = s.connect_ex((address, 9))
        if e == 10035:
            _, done, failed = select.select([], [s], [s], 0.25)
            e = s.getsockopt(socket.SOL_SOCKET, socket.SO_ERROR) if done or failed else 0
        return e not in (10013, 10051, 10065)


def main():
    c = json.load(sys.stdin)
    if not in_container():
        refuse("the AppContainer didn't apply")
    if makes_folder(os.path.dirname(c["write"])) or any(makes_folder(p) for p in c["closed"]):
        refuse("the sandbox didn't hold (writing)")
    if any(lists(p) for p in c["closed"]):
        refuse("the sandbox didn't hold (files)")
    if reads_key("Environment"):
        refuse("the sandbox didn't hold (registry)")
    if opens(c["launcher"]) or opens(os.getppid()):
        refuse("the sandbox didn't hold (processes)")
    # An address set aside for documentation, which nothing answers.
    if connects("192.0.2.1"):
        refuse("the sandbox didn't hold (network). Windows Firewall may be off.")
    args, env = c["args"], c["env"]
    # Windows pointed TEMP and LOCALAPPDATA at the AppContainer's own folder, which is closed.
    tmp = env["TEMP"]
    if not makes_folder(tmp):
        refuse(f"the sandbox can't write {tmp}")
    if not args:
        os._exit(0)
    if len(subprocess.list2cmdline(args)) > MAX_COMMAND and args[1] == "-c":
        path = os.path.join(tmp, "command.py")
        with open(path, "w", encoding="utf-8", newline="") as f:
            f.write(args[2])
        args = [args[0], "-c", f"exec(compile(open({path!r}, encoding='utf-8').read(), '<string>', 'exec'))", *args[3:]]
    # An input with nothing in it. NUL, the usual one, is closed to an AppContainer.
    stdin, end = os.pipe()
    os.close(end)
    try:
        child = subprocess.Popen(args, cwd=c["cwd"], env=env, stdin=stdin, stdout=1, stderr=2)
    except OSError as e:
        refuse(f"couldn't start {args[0]}: {e}")
    os._exit(ctypes.c_int(child.wait()).value)


try:
    main()
except BaseException as e:
    refuse(f"{type(e).__name__}: {e}")
