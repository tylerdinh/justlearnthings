"""Runs a program in the video sandbox: an AppContainer with no network, in a job that dies with this process.
Standard library only.

    python -I -S -B -X utf8 windows.py < config.json

An AppContainer opens only files whose permissions name it or one of its capabilities. Two capabilities of
our own do that: one, for every run, reads the tools; the other, one per video folder, writes that folder.
Naming a capability on a folder gives nothing to the user's other programs. windows_inside.py then tries
the walls from inside before it starts the program. Any step that fails ends the run before that. There is
no way to turn a step off.
"""
import ctypes
import hashlib
import json
import msvcrt
import os
import subprocess
import sys
import time
from ctypes import POINTER, byref, c_int, c_size_t, c_ssize_t, c_void_p, c_wchar_p, sizeof
from ctypes.wintypes import BOOL, DWORD, HANDLE, LPWSTR, WORD

# video-sandbox.ts looks for both.
REFUSED = 125
MARK = "jlt-sandbox: "

HERE = os.path.dirname(os.path.abspath(__file__))
SYSTEM32 = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32")


class Refused(Exception):
    pass


kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
kernelbase = ctypes.WinDLL("kernelbase", use_last_error=True)
advapi32 = ctypes.WinDLL("advapi32", use_last_error=True)
userenv = ctypes.WinDLL("userenv", use_last_error=True)
user32 = ctypes.WinDLL("user32", use_last_error=True)


class SID_AND_ATTRIBUTES(ctypes.Structure):
    _fields_ = [("Sid", c_void_p), ("Attributes", DWORD)]


class SECURITY_CAPABILITIES(ctypes.Structure):
    _fields_ = [("AppContainerSid", c_void_p), ("Capabilities", POINTER(SID_AND_ATTRIBUTES)), ("CapabilityCount", DWORD), ("Reserved", DWORD)]


class SECURITY_ATTRIBUTES(ctypes.Structure):
    _fields_ = [("nLength", DWORD), ("lpSecurityDescriptor", c_void_p), ("bInheritHandle", BOOL)]


class TRUSTEE(ctypes.Structure):
    _fields_ = [("pMultipleTrustee", c_void_p), ("MultipleTrusteeOperation", c_int), ("TrusteeForm", c_int), ("TrusteeType", c_int), ("ptstrName", c_void_p)]


class EXPLICIT_ACCESS(ctypes.Structure):
    _fields_ = [("grfAccessPermissions", DWORD), ("grfAccessMode", c_int), ("grfInheritance", DWORD), ("Trustee", TRUSTEE)]


class ACL_SIZE_INFORMATION(ctypes.Structure):
    _fields_ = [("AceCount", DWORD), ("AclBytesInUse", DWORD), ("AclBytesFree", DWORD)]


class ACE(ctypes.Structure):
    _fields_ = [("AceType", ctypes.c_ubyte), ("AceFlags", ctypes.c_ubyte), ("AceSize", WORD), ("Mask", DWORD), ("SidStart", DWORD)]


class STARTUPINFO(ctypes.Structure):
    _fields_ = [
        ("cb", DWORD), ("lpReserved", LPWSTR), ("lpDesktop", LPWSTR), ("lpTitle", LPWSTR), ("dwX", DWORD), ("dwY", DWORD), ("dwXSize", DWORD), ("dwYSize", DWORD),
        ("dwXCountChars", DWORD), ("dwYCountChars", DWORD), ("dwFillAttribute", DWORD), ("dwFlags", DWORD), ("wShowWindow", WORD), ("cbReserved2", WORD),
        ("lpReserved2", c_void_p), ("hStdInput", HANDLE), ("hStdOutput", HANDLE), ("hStdError", HANDLE),
    ]


class STARTUPINFOEX(ctypes.Structure):
    _fields_ = [("StartupInfo", STARTUPINFO), ("lpAttributeList", c_void_p)]


class PROCESS_INFORMATION(ctypes.Structure):
    _fields_ = [("hProcess", HANDLE), ("hThread", HANDLE), ("dwProcessId", DWORD), ("dwThreadId", DWORD)]


class JOB_LIMITS(ctypes.Structure):
    """JOBOBJECT_EXTENDED_LIMIT_INFORMATION."""

    _fields_ = [
        ("PerProcessUserTimeLimit", ctypes.c_int64), ("PerJobUserTimeLimit", ctypes.c_int64), ("LimitFlags", DWORD), ("MinimumWorkingSetSize", c_size_t),
        ("MaximumWorkingSetSize", c_size_t), ("ActiveProcessLimit", DWORD), ("Affinity", c_size_t), ("PriorityClass", DWORD), ("SchedulingClass", DWORD),
        ("IoInfo", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", c_size_t), ("JobMemoryLimit", c_size_t), ("PeakProcessMemoryUsed", c_size_t), ("PeakJobMemoryUsed", c_size_t),
    ]


class JOB_PORT(ctypes.Structure):
    _fields_ = [("CompletionKey", c_void_p), ("CompletionPort", HANDLE)]


class SERVICE_STATUS(ctypes.Structure):
    _fields_ = [(n, DWORD) for n in ("dwServiceType", "dwCurrentState", "dwControlsAccepted", "dwWin32ExitCode", "dwServiceSpecificExitCode", "dwCheckPoint", "dwWaitHint")]


def declare(dll, name, result, *args):
    f = getattr(dll, name, None)
    if f is None:
        sys.stderr.write(f"{MARK}Videos need Windows 10 or later ({name} is missing).\n")
        sys.stderr.flush()
        os._exit(REFUSED)
    f.restype, f.argtypes = result, args
    return f


LocalFree = declare(kernel32, "LocalFree", c_void_p, c_void_p)
CloseHandle = declare(kernel32, "CloseHandle", BOOL, HANDLE)
GetVolumePathName = declare(kernel32, "GetVolumePathNameW", BOOL, c_wchar_p, LPWSTR, DWORD)
GetVolumeInformation = declare(kernel32, "GetVolumeInformationW", BOOL, c_wchar_p, LPWSTR, DWORD, POINTER(DWORD), POINTER(DWORD), POINTER(DWORD), LPWSTR, DWORD)
CreateJobObject = declare(kernel32, "CreateJobObjectW", HANDLE, c_void_p, c_wchar_p)
SetInformationJobObject = declare(kernel32, "SetInformationJobObject", BOOL, HANDLE, c_int, c_void_p, DWORD)
TerminateJobObject = declare(kernel32, "TerminateJobObject", BOOL, HANDLE, ctypes.c_uint)
CreateIoCompletionPort = declare(kernel32, "CreateIoCompletionPort", HANDLE, HANDLE, HANDLE, c_size_t, DWORD)
GetQueuedCompletionStatus = declare(kernel32, "GetQueuedCompletionStatus", BOOL, HANDLE, POINTER(DWORD), POINTER(c_size_t), POINTER(c_size_t), DWORD)
InitializeProcThreadAttributeList = declare(kernel32, "InitializeProcThreadAttributeList", BOOL, c_void_p, DWORD, DWORD, POINTER(c_size_t))
UpdateProcThreadAttribute = declare(kernel32, "UpdateProcThreadAttribute", BOOL, c_void_p, DWORD, c_size_t, c_void_p, c_size_t, c_void_p, c_void_p)
DefineDosDevice = declare(kernel32, "DefineDosDeviceW", BOOL, DWORD, c_wchar_p, c_wchar_p)
QueryDosDevice = declare(kernel32, "QueryDosDeviceW", DWORD, c_wchar_p, LPWSTR, DWORD)
CreateProcess = declare(kernel32, "CreateProcessW", BOOL, c_wchar_p, LPWSTR, c_void_p, c_void_p, BOOL, DWORD, c_void_p, c_wchar_p, c_void_p, POINTER(PROCESS_INFORMATION))
OpenProcess = declare(kernel32, "OpenProcess", HANDLE, DWORD, BOOL, DWORD)
QueryFullProcessImageName = declare(kernel32, "QueryFullProcessImageNameW", BOOL, HANDLE, DWORD, LPWSTR, POINTER(DWORD))
GetLongPathName = declare(kernel32, "GetLongPathNameW", DWORD, c_wchar_p, LPWSTR, DWORD)
GetExitCodeProcess = declare(kernel32, "GetExitCodeProcess", BOOL, HANDLE, POINTER(DWORD))
WaitForSingleObject = declare(kernel32, "WaitForSingleObject", DWORD, HANDLE, DWORD)
SetHandleInformation = declare(kernel32, "SetHandleInformation", BOOL, HANDLE, DWORD, DWORD)
CreatePipe = declare(kernel32, "CreatePipe", BOOL, POINTER(HANDLE), POINTER(HANDLE), c_void_p, DWORD)
GetCurrentProcess = declare(kernel32, "GetCurrentProcess", HANDLE)
SetPriorityClass = declare(kernel32, "SetPriorityClass", BOOL, HANDLE, DWORD)
DeriveCapabilitySids = declare(
    kernelbase, "DeriveCapabilitySidsFromName", BOOL, c_wchar_p, POINTER(POINTER(c_void_p)), POINTER(DWORD), POINTER(POINTER(c_void_p)), POINTER(DWORD))
CreateAppContainerProfile = declare(
    userenv, "CreateAppContainerProfile", ctypes.c_long, c_wchar_p, c_wchar_p, c_wchar_p, c_void_p, DWORD, POINTER(c_void_p))
DeriveAppContainerSid = declare(userenv, "DeriveAppContainerSidFromAppContainerName", ctypes.c_long, c_wchar_p, POINTER(c_void_p))
GetAppContainerFolderPath = declare(userenv, "GetAppContainerFolderPath", ctypes.c_long, c_wchar_p, POINTER(c_wchar_p))
GetNamedSecurityInfo = declare(
    advapi32, "GetNamedSecurityInfoW", DWORD, c_wchar_p, c_int, DWORD, c_void_p, c_void_p, POINTER(c_void_p), c_void_p, POINTER(c_void_p))
SetNamedSecurityInfo = declare(advapi32, "SetNamedSecurityInfoW", DWORD, c_wchar_p, c_int, DWORD, c_void_p, c_void_p, c_void_p, c_void_p)
GetSecurityInfo = declare(advapi32, "GetSecurityInfo", DWORD, HANDLE, c_int, DWORD, c_void_p, c_void_p, POINTER(c_void_p), c_void_p, POINTER(c_void_p))
SetSecurityInfo = declare(advapi32, "SetSecurityInfo", DWORD, HANDLE, c_int, DWORD, c_void_p, c_void_p, c_void_p, c_void_p)
SetEntriesInAcl = declare(advapi32, "SetEntriesInAclW", DWORD, DWORD, POINTER(EXPLICIT_ACCESS), c_void_p, POINTER(c_void_p))
GetAclInformation = declare(advapi32, "GetAclInformation", BOOL, c_void_p, c_void_p, DWORD, c_int)
GetAce = declare(advapi32, "GetAce", BOOL, c_void_p, DWORD, POINTER(POINTER(ACE)))
InitializeAcl = declare(advapi32, "InitializeAcl", BOOL, c_void_p, DWORD, DWORD)
AddAce = declare(advapi32, "AddAce", BOOL, c_void_p, DWORD, DWORD, c_void_p, DWORD)
EqualSid = declare(advapi32, "EqualSid", BOOL, c_void_p, c_void_p)
ConvertSidToStringSid = declare(advapi32, "ConvertSidToStringSidW", BOOL, c_void_p, POINTER(c_void_p))
ConvertStringSidToSid = declare(advapi32, "ConvertStringSidToSidW", BOOL, c_wchar_p, POINTER(c_void_p))
OpenSCManager = declare(advapi32, "OpenSCManagerW", c_void_p, c_wchar_p, c_wchar_p, DWORD)
OpenService = declare(advapi32, "OpenServiceW", c_void_p, c_void_p, c_wchar_p, DWORD)
QueryServiceStatus = declare(advapi32, "QueryServiceStatus", BOOL, c_void_p, POINTER(SERVICE_STATUS))
CreateWindowStation = declare(user32, "CreateWindowStationW", HANDLE, c_wchar_p, DWORD, DWORD, c_void_p)
GetProcessWindowStation = declare(user32, "GetProcessWindowStation", HANDLE)
SetProcessWindowStation = declare(user32, "SetProcessWindowStation", BOOL, HANDLE)
CreateDesktop = declare(user32, "CreateDesktopW", HANDLE, c_wchar_p, c_wchar_p, c_void_p, DWORD, DWORD, c_void_p)
GetUserObjectInformation = declare(user32, "GetUserObjectInformationW", BOOL, HANDLE, c_int, c_void_p, DWORD, POINTER(DWORD))

FILE_OBJECT, REGISTRY_KEY, WINDOW_OBJECT = 1, 4, 7
DACL = 0x4
NOTHING_FROM_ABOVE = 0x80000000  # PROTECTED_DACL_SECURITY_INFORMATION
FROM_ABOVE = 0x10  # INHERITED_ACE
GRANT, REVOKE = 1, 4
READ = 0x1200A9  # read and execute
WRITE = 0x1201BF  # READ, plus writing and adding files
DELETE = 0x10000
THIS_ONLY, INHERITED, CHILDREN_ONLY = 0, 0x3, 0xB


def ok(result, what):
    if not result:
        raise Refused(f"{what}: {ctypes.WinError(ctypes.get_last_error())}")
    return result


def zero(code, what):
    """For calls that return the error itself."""
    if code != 0:
        raise Refused(f"{what}: {ctypes.WinError(code) if code > 0 else hex(code & 0xFFFFFFFF)}")


def sid_text(sid):
    p = c_void_p()
    ok(ConvertSidToStringSid(sid, byref(p)), "couldn't read a security ID")
    text = ctypes.wstring_at(p.value)
    LocalFree(p)
    return text


def sid_from(text):
    sid = c_void_p()
    ok(ConvertStringSidToSid(text, byref(sid)), "couldn't make a security ID")
    return sid


def capability(name):
    groups, sids = POINTER(c_void_p)(), POINTER(c_void_p)()
    n, m = DWORD(), DWORD()
    ok(DeriveCapabilitySids(name, byref(groups), byref(n), byref(sids), byref(m)), "couldn't make a capability")
    if m.value < 1:
        raise Refused("couldn't make a capability")
    return c_void_p(sids[0])


def aces(dacl):
    if not dacl:
        return
    size = ACL_SIZE_INFORMATION()
    ok(GetAclInformation(dacl, byref(size), sizeof(size), 2), "couldn't read permissions")
    for i in range(size.AceCount):
        ace = POINTER(ACE)()
        ok(GetAce(dacl, i, byref(ace)), "couldn't read permissions")
        yield ace.contents


class Permissions:
    """The access list of one file, folder or registry key."""

    def __init__(self, name, kind=FILE_OBJECT):
        self.name, self.kind = name, kind
        self.dacl, self.sd = c_void_p(), c_void_p()
        zero(GetNamedSecurityInfo(name, kind, DACL, None, None, byref(self.dacl), None, byref(self.sd)), f"couldn't read the permissions of {name}")

    def mentions(self, sid):
        return any(EqualSid(ctypes.addressof(a) + ACE.SidStart.offset, sid) for a in aces(self.dacl))

    def names(self, sid, mask, flags=0):
        """Whether an entry gives `sid` all of `mask`, with at least these inheritance flags."""
        return any(
            a.AceType == 0 and a.Mask & mask == mask and a.AceFlags & flags == flags and not a.AceFlags & 0x8 and EqualSid(ctypes.addressof(a) + ACE.SidStart.offset, sid)
            for a in aces(self.dacl))

    def change(self, *entries):
        """entries: (sid, mask, inheritance, GRANT | REVOKE). On a folder, Windows updates everything inside too."""
        if not self.dacl and any(e[3] == GRANT for e in entries):
            raise Refused(f"{self.name} has no permissions, so anyone can read it")
        new = merged(self.dacl, entries, self.name)
        zero(SetNamedSecurityInfo(self.name, self.kind, DACL, None, None, new, None), f"couldn't change the permissions of {self.name}")
        LocalFree(new)

    def cut_off(self, sid):
        """Takes nothing more from the folder or key above. Every entry that came from there stays as one of its
        own, with the same rights, except `sid`'s."""
        kept = [a for a in aces(self.dacl) if not EqualSid(ctypes.addressof(a) + ACE.SidStart.offset, sid)]
        if not kept:
            raise Refused(f"{self.name} would be left with no permissions, so nobody could open it")
        revision = ctypes.c_ubyte.from_address(self.dacl.value).value
        size = 8 + sum(a.AceSize for a in kept)  # An ACL's header is 8 bytes.
        new = ctypes.create_string_buffer(size)
        ok(InitializeAcl(new, size, revision), f"couldn't build the permissions of {self.name}")
        for a in kept:
            entry = bytearray(ctypes.string_at(ctypes.addressof(a), a.AceSize))
            entry[1] &= ~FROM_ABOVE & 0xFF  # AceFlags. Windows drops an entry still marked as coming from above.
            ok(AddAce(new, revision, 0xFFFFFFFF, (ctypes.c_char * a.AceSize).from_buffer(entry), a.AceSize), f"couldn't build the permissions of {self.name}")
        zero(SetNamedSecurityInfo(self.name, self.kind, DACL | NOTHING_FROM_ABOVE, None, None, new, None), f"couldn't change the permissions of {self.name}")


def merged(dacl, entries, name):
    ea = (EXPLICIT_ACCESS * len(entries))()
    for e, (sid, mask, inherit, mode) in zip(ea, entries):
        e.grfAccessPermissions, e.grfAccessMode, e.grfInheritance = mask, mode, inherit
        e.Trustee.ptstrName = sid.value  # TrusteeForm 0: a SID.
    new = c_void_p()
    zero(SetEntriesInAcl(len(entries), ea, dacl, byref(new)), f"couldn't build the permissions of {name}")
    return new


EVERY_APP = sid_from("S-1-15-2-1")  # Program Files and Windows already let every AppContainer read.


def allow_tree(root, tools, done):
    """A tool's folder can hold 40,000 files, so it is done once. `done`, an entry of its own added last, says
    it finished. A new install replaces the folder, and its entries with it."""
    p = Permissions(root)
    if p.names(done, 0x20000) or p.names(EVERY_APP, READ):
        return
    p.change((tools, READ, INHERITED, GRANT))
    Permissions(root).change((done, 0x20000, THIS_ONLY, GRANT))


def allow_files(folder, tools):
    """The folder and each file in it: a file moved in from elsewhere keeps its old permissions."""
    p = Permissions(folder)
    if not p.names(tools, READ, INHERITED) and not p.names(EVERY_APP, READ):
        p.change((tools, READ, INHERITED, GRANT))
    for e in os.scandir(folder):
        p = Permissions(e.path)
        if not p.names(tools, READ) and not p.names(EVERY_APP, READ):
            p.change((tools, READ, INHERITED if e.is_dir(follow_symlinks=False) else THIS_ONLY, GRANT))


def allow_list(folder, tools):
    """The names in a folder, not its files."""
    p = Permissions(folder)
    if not p.names(tools, READ) and not p.names(EVERY_APP, READ):
        p.change((tools, READ, THIS_ONLY, GRANT))


def no_links(folder):
    for e in os.scandir(folder):
        if e.is_symlink() or e.is_junction():
            raise Refused(f"{e.path} is a link; the sandbox won't open it")
        if e.is_dir(follow_symlinks=False):
            no_links(e.path)


def allow_writes(folder, own):
    """Not deleting the folder itself. An earlier run could have left a link here, which the change might follow."""
    p = Permissions(folder)
    if not p.names(own, WRITE):
        no_links(folder)
        p.change((own, WRITE, THIS_ONLY, GRANT), (own, WRITE | DELETE, CHILDREN_ONLY, GRANT))


def needs_permissions(folder):
    """FAT and exFAT drives have none, so there nothing would be held back."""
    root = ctypes.create_unicode_buffer(1024)
    flags = DWORD()
    ok(GetVolumePathName(folder, root, 1024), f"couldn't find the drive of {folder}")
    ok(GetVolumeInformation(root, None, 0, None, None, byref(flags), None, 0), f"couldn't read the drive of {folder}")
    if not flags.value & 0x8:
        raise Refused(f"Videos need a drive with file permissions (NTFS). {root.value} has none.")


def needs_firewall():
    """Windows Firewall's service is what keeps an AppContainer off the network."""
    manager = ok(OpenSCManager(None, None, 0x1), "couldn't check Windows Firewall")
    for name in ("BFE", "MpsSvc"):
        status = SERVICE_STATUS()
        service = ok(OpenService(manager, name, 0x4), "couldn't check Windows Firewall")
        ok(QueryServiceStatus(service, byref(status)), "couldn't check Windows Firewall")
        if status.dwCurrentState != 4:
            raise Refused("Videos need the Windows Firewall service, which is off on this computer.")


def container(name):
    """The profile's SID, and its folder, which Windows makes writable from inside and we close."""
    sid = c_void_p()
    hr = CreateAppContainerProfile(name, "Just Learn Things videos", "Runs the code that draws videos.", None, 0, byref(sid))
    if hr & 0xFFFFFFFF == 0x800700B7:  # It exists.
        hr = DeriveAppContainerSid(name, byref(sid))
    zero(hr, "couldn't make the AppContainer")
    folder = c_wchar_p()
    zero(GetAppContainerFolderPath(sid_text(sid), byref(folder)), "couldn't find the AppContainer's folder")
    for path, _, _ in os.walk(os.path.dirname(folder.value)):
        close_to(path, FILE_OBJECT, sid)
    storage = rf"CURRENT_USER\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppContainer\Storage\{name.lower()}"
    if key_exists(storage):
        close_to(storage, REGISTRY_KEY, sid)
    # `setx` keeps API keys here, and Windows lets every AppContainer read it. Refusing ours alone has no effect.
    close_to(r"CURRENT_USER\Environment", REGISTRY_KEY, EVERY_APP)
    return sid, folder.value


def close_to(name, kind, sid):
    p = Permissions(name, kind)
    if p.mentions(sid):
        p.change((sid, 0, 0, REVOKE))
        p = Permissions(name, kind)
        if p.mentions(sid):
            # The entry came down from the folder or key above (on some computers, CURRENT_USER's own to
            # Environment), and Windows puts such an entry back as soon as it is taken off.
            p.cut_off(sid)
            if Permissions(name, kind).mentions(sid):
                raise Refused(f"couldn't close {name} to the AppContainer")


def key_exists(name):
    import winreg

    try:
        winreg.CloseKey(winreg.OpenKey(winreg.HKEY_CURRENT_USER, name.split("\\", 1)[1]))
        return True
    except FileNotFoundError:
        return False


def private_desktop(sid):
    """Its own window station and desktop: the user's screen, windows and clipboard belong to theirs."""
    station = ok(CreateWindowStation(None, 0, 0x37F | 0x60000, None), "couldn't make a window station")
    # Another program of this user's may have made it first, so add to its permissions.
    dacl, sd = c_void_p(), c_void_p()
    zero(GetSecurityInfo(station, WINDOW_OBJECT, DACL, None, None, byref(dacl), None, byref(sd)), "couldn't read the window station")
    new = merged(dacl, [(sid, 0x37F | 0x20000, THIS_ONLY, GRANT)], "the window station")
    zero(SetSecurityInfo(station, WINDOW_OBJECT, DACL, None, None, new, None), "couldn't share the window station")
    ours = ok(GetProcessWindowStation(), "couldn't find this window station")
    ok(SetProcessWindowStation(station), "couldn't enter the window station")
    try:
        name = f"jlt-{os.getpid()}"
        desktop = ok(CreateDesktop(name, None, None, 0, 0x1FF | 0x60000, None), "couldn't make a desktop")
    finally:
        ok(SetProcessWindowStation(ours), "couldn't leave the window station")
    zero(GetSecurityInfo(desktop, WINDOW_OBJECT, DACL, None, None, byref(dacl), None, byref(sd)), "couldn't read the desktop")
    new = merged(dacl, [(sid, 0x1FF | 0x20000, THIS_ONLY, GRANT)], "the desktop")
    zero(SetSecurityInfo(desktop, WINDOW_OBJECT, DACL, None, None, new, None), "couldn't share the desktop")
    text = ctypes.create_unicode_buffer(256)
    ok(GetUserObjectInformation(station, 2, text, sizeof(text), None), "couldn't name the window station")
    return f"{text.value}\\{name}"


def open_tex(env):
    """TeX Live's programs look up every folder above their own when they start, from C:\\ down, which an AppContainer
    may not. So they run from a device name of ours that stands for TeX's folder: nothing is above it. They then
    can't tell where their files are, and are told."""
    path = env.get("PATH", "").split(";")
    for i, entry in enumerate(path):
        root = os.path.dirname(os.path.dirname(entry))
        web2c = os.path.join(root, "texmf-dist", "web2c")
        if not os.path.isfile(os.path.join(entry, "kpsewhich.exe")) or not os.path.isfile(os.path.join(web2c, "texmf.cnf")):
            continue
        target = "\\??\\" + os.path.realpath(root)
        name = "JustLearnThings-" + hashlib.sha256(target.lower().encode()).hexdigest()[:16]
        now = ctypes.create_unicode_buffer(32768)
        if not QueryDosDevice(name, now, 32768) or now.value != target:
            ok(DefineDosDevice(0x1 | 0x8, name, target), "couldn't open TeX")  # As given, and tell no other program. Gone at sign-out.
        path[i] = f"\\\\?\\{name}\\{os.path.relpath(entry, root)}"
        env["PATH"] = ";".join(path)
        if "TEXMFROOT" not in env:
            env["TEXMFROOT"] = root.replace("\\", "/")
            env["TEXMFCNF"] = f"{root};{web2c}".replace("\\", "/")


def start(sid, capabilities, desktop, job, port, args, cwd):
    """The process is born in the job and the AppContainer, with three handles."""
    limits = JOB_LIMITS(LimitFlags=0x2000 | 0x400)  # Kill on close, no crash dialogs. No breakaway.
    ok(SetInformationJobObject(job, 9, byref(limits), sizeof(limits)), "couldn't limit the job")
    ok(SetInformationJobObject(job, 7, byref(JOB_PORT(None, port)), sizeof(JOB_PORT)), "couldn't watch the job")

    read, write = HANDLE(), HANDLE()
    ok(CreatePipe(byref(read), byref(write), None, 1 << 20), "couldn't make a pipe")
    std = [read.value, msvcrt.get_osfhandle(1), msvcrt.get_osfhandle(2)]
    for h in std:
        ok(SetHandleInformation(h, 1, 1), "couldn't share a handle")

    caps = (SID_AND_ATTRIBUTES * len(capabilities))(*[SID_AND_ATTRIBUTES(c.value, 0x4) for c in capabilities])
    security = SECURITY_CAPABILITIES(sid.value, caps, len(capabilities), 0)
    handles = (HANDLE * len(set(std)))(*dict.fromkeys(std))
    jobs = (HANDLE * 1)(job)
    size = c_size_t()
    InitializeProcThreadAttributeList(None, 3, 0, byref(size))
    attributes = ctypes.create_string_buffer(size.value)
    ok(InitializeProcThreadAttributeList(attributes, 3, 0, byref(size)), "couldn't describe the process")
    for key, value in ((0x20009, security), (0x20002, handles), (0x2000D, jobs)):
        ok(UpdateProcThreadAttribute(attributes, 0, key, byref(value), sizeof(value), None, None), "couldn't describe the process")

    si = STARTUPINFOEX()
    si.StartupInfo.cb = sizeof(si)
    si.StartupInfo.lpDesktop = desktop
    si.StartupInfo.dwFlags = 0x100
    si.StartupInfo.hStdInput, si.StartupInfo.hStdOutput, si.StartupInfo.hStdError = std
    si.lpAttributeList = ctypes.addressof(attributes)
    pi = PROCESS_INFORMATION()
    line = ctypes.create_unicode_buffer(subprocess.list2cmdline(args))
    # Extended startup info, no console window. The environment is this process's: video-sandbox.ts cleaned it.
    ok(CreateProcess(args[0], line, None, None, True, 0x80000 | 0x08000000, None, cwd, byref(si), byref(pi)), f"couldn't start {args[0]} in the AppContainer")
    CloseHandle(pi.hThread)
    CloseHandle(read)
    return pi.hProcess, msvcrt.open_osfhandle(write.value, 0)


def image(pid):
    """The program a process runs, without 8.3 names; None if it has already ended."""
    h = OpenProcess(0x1000, False, pid)
    if not h:
        return None if ctypes.get_last_error() == 87 else "a hidden program"
    try:
        code, text, long = DWORD(), ctypes.create_unicode_buffer(32768), ctypes.create_unicode_buffer(32768)
        for _ in range(50):  # A process can be announced a moment before it has a name.
            if QueryFullProcessImageName(h, 0, text, byref(DWORD(32768))):
                return long.value if 0 < GetLongPathName(text.value, long, 32768) < 32768 else text.value
            if GetExitCodeProcess(h, byref(code)) and code.value != 259:
                return None
            time.sleep(0.005)
        return "a hidden program"
    finally:
        CloseHandle(h)


def inside(path, folders):
    path = os.path.normcase(path)
    return any(path.startswith(os.path.normcase(f).rstrip("\\") + "\\") for f in folders)


def watch(job, port, process, programs):
    """Waits for the run. Windows lets a few of its own programs (omadmclient.exe and others) past the network
    block whoever starts them, so any program that isn't one of the tools ends the whole run."""
    system = {os.path.normcase(os.path.join(SYSTEM32, n)) for n in ("conhost.exe", "cmd.exe", "WerFault.exe")}
    message, key, pid = DWORD(), c_size_t(), c_size_t()
    while True:
        if GetQueuedCompletionStatus(port, byref(message), byref(key), byref(pid), 200):
            if message.value == 6:  # A new process.
                program = image(pid.value)
                if program is not None and os.path.normcase(program) not in system and not inside(program, programs):
                    TerminateJobObject(job, REFUSED)
                    sys.stderr.write(f"\n{MARK}Permission denied: {program!r}\n")
                    return REFUSED
        elif ctypes.get_last_error() != 258:
            raise Refused(f"lost track of the job: {ctypes.WinError(ctypes.get_last_error())}")
        if WaitForSingleObject(process, 0) == 0:
            code = DWORD()
            ok(GetExitCodeProcess(process, byref(code)), "couldn't read the exit code")
            return code.value


def main():
    c = json.load(sys.stdin)
    for folder in (c["write"], *c["trees"]):
        needs_permissions(folder)
    needs_firewall()
    sid, own_folder = container(c["profile"])
    tools, done, own = capability(c["tools"]), capability(c["tools"] + "Done"), capability(c["folder"])
    for tree in c["trees"]:
        allow_tree(tree, tools, done)
    for folder in (*c["files"], HERE):
        allow_files(folder, tools)
    for folder in c["list"]:
        allow_list(folder, tools)
    allow_writes(c["write"], own)
    open_tex(c["env"])

    os.environ.pop("__PYVENV_LAUNCHER__", None)
    # High, so nothing inside can starve the watch below.
    ok(SetPriorityClass(GetCurrentProcess(), 0x80), "couldn't raise the priority")
    # Nobody else ever holds the job's handle, so this process ending in any way ends everything in it.
    job = ok(CreateJobObject(None, None), "couldn't make a job")
    port = ok(CreateIoCompletionPort(HANDLE(-1), None, 0, 1), "couldn't make a port")
    python = getattr(sys, "_base_executable", None) or sys.executable
    inner = [python, "-I", "-S", "-B", "-X", "utf8", os.path.join(HERE, "windows_inside.py")]
    process, stdin = start(sid, [tools, own], private_desktop(sid), job, port, inner, c["write"])
    with open(stdin, "w", encoding="utf-8") as f:
        json.dump({"args": c["args"], "cwd": c["cwd"], "env": c["env"], "write": c["write"], "closed": [own_folder, *c["closed"]], "launcher": os.getpid()}, f)
    code = watch(job, port, process, [*c["trees"], *c["files"]])
    TerminateJobObject(job, REFUSED)  # Whatever the program left running.
    return code


if __name__ == "__main__":
    try:
        code = main()
    except BaseException as e:
        sys.stderr.write(f"{MARK}{e if isinstance(e, Refused) else f'{type(e).__name__}: {e}'}\n")
        code = REFUSED
    sys.stderr.flush()
    os._exit(ctypes.c_int(code).value)
