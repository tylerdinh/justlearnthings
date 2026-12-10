"""Locks this process into the video sandbox, then becomes the given program. Standard library only.

    python -I -S -B linux.py '{"read": [...], "write": [...], "list": [...]}' program [args...]

Landlock limits files; seccomp covers what Landlock doesn't: sockets, changing the modes and times of
files it can't write, signals on older kernels, leaving the process group that Stop kills, and so on.
Any step that fails ends this process before the program starts. There is no way to turn a step off.
"""
import ctypes
import errno
import json
import os
import socket
import stat
import struct
import sys

# video-sandbox.ts looks for both.
REFUSED = 125
MARK = "jlt-sandbox: "

# 3 (Linux 6.2) is the first that stops a file outside from being emptied.
MIN_ABI = 3
NEEDS = "Videos need Linux 6.2 or later with Landlock turned on"


def refuse(why):
    sys.stderr.write(f"{MARK}{why}\n")
    sys.stderr.flush()
    os._exit(REFUSED)


libc = ctypes.CDLL(None, use_errno=True)
libc.syscall.restype = ctypes.c_long


def syscall(nr, *args):
    r = libc.syscall(ctypes.c_long(nr), *[a if isinstance(a, ctypes._Pointer) or a is None else ctypes.c_long(a) for a in args])
    return r, ctypes.get_errno() if r == -1 else 0


# The same numbers on x86-64 and arm64.
LANDLOCK_CREATE, LANDLOCK_ADD, LANDLOCK_RESTRICT, CLOSE_RANGE = 444, 445, 446, 436

EXECUTE, WRITE_FILE, READ_FILE, READ_DIR, REMOVE_DIR, REMOVE_FILE = (1 << n for n in range(6))
MAKE_DIR, MAKE_REG, REFER, TRUNCATE, IOCTL_DEV = 1 << 7, 1 << 8, 1 << 13, 1 << 14, 1 << 15
ON_FILES = EXECUTE | WRITE_FILE | READ_FILE | TRUNCATE | IOCTL_DEV
READ = EXECUTE | READ_FILE | READ_DIR
# No links, FIFOs or sockets: the app's own steps later walk this folder outside the sandbox.
WRITE = READ_FILE | READ_DIR | WRITE_FILE | REMOVE_DIR | REMOVE_FILE | MAKE_DIR | MAKE_REG | REFER | TRUNCATE


class RulesetAttr(ctypes.Structure):
    _fields_ = [("fs", ctypes.c_uint64), ("net", ctypes.c_uint64), ("scoped", ctypes.c_uint64)]


class PathAttr(ctypes.Structure):
    _pack_ = 1
    _fields_ = [("allowed", ctypes.c_uint64), ("fd", ctypes.c_int32)]


def landlock_abi():
    abi, e = syscall(LANDLOCK_CREATE, None, 0, 1)
    if abi < 1:
        refuse(f"{NEEDS}. This kernel ({os.uname().release}) {'has it turned off' if e == errno.EOPNOTSUPP else 'was built without it'}.")
    if abi < MIN_ABI:
        refuse(f"{NEEDS}. This computer has Linux {os.uname().release}.")
    return abi


def landlock(abi, rules):
    handled = (1 << (16 if abi >= 5 else 15)) - 1
    attr = RulesetAttr(handled, 3 if abi >= 4 else 0, 3 if abi >= 6 else 0)
    ruleset, e = syscall(LANDLOCK_CREATE, ctypes.pointer(attr), 24 if abi >= 6 else 16 if abi >= 4 else 8, 0)
    if ruleset < 0:
        refuse(f"couldn't start Landlock: {os.strerror(e)}")
    for path, access in rules:
        try:
            fd = os.open(path, os.O_PATH | os.O_CLOEXEC)
        except OSError:
            continue  # Not on this computer: nothing to allow.
        if not stat.S_ISDIR(os.fstat(fd).st_mode):
            access &= ON_FILES
        r, e = syscall(LANDLOCK_ADD, ruleset, 1, ctypes.pointer(PathAttr(access & handled, fd)), 0)
        if r != 0:
            refuse(f"couldn't allow {path}: {os.strerror(e)}")
        os.close(fd)
    r, e = syscall(LANDLOCK_RESTRICT, ruleset, 0)
    if r != 0:
        refuse(f"couldn't apply Landlock: {os.strerror(e)}")
    os.close(ruleset)


# name: (x86-64, arm64); None where that machine has no such call.
DENIED = {
    # Sockets of every kind. socketpair is checked below.
    "socket": (41, 198), "connect": (42, 203), "accept": (43, 202), "bind": (49, 200), "listen": (50, 201), "accept4": (288, 242),
    # Other processes' memory and files.
    "ptrace": (101, 117), "process_vm_readv": (310, 270), "process_vm_writev": (311, 271), "kcmp": (312, 272),
    "pidfd_getfd": (438, 438), "process_madvise": (440, 440), "process_mrelease": (448, 448), "migrate_pages": (256, 238), "move_pages": (279, 239),
    "ioprio_set": (251, 30),
    # Stop kills the process group, so nothing may leave it.
    "setsid": (112, 157), "setpgid": (109, 154),
    # Memory, queues and keys shared with the user's other programs.
    "shmget": (29, 194), "shmat": (30, 196), "shmctl": (31, 195), "shmdt": (67, 197), "semget": (64, 190), "semop": (65, 193), "semctl": (66, 191),
    "semtimedop": (220, 192), "msgget": (68, 186), "msgsnd": (69, 189), "msgrcv": (70, 188), "msgctl": (71, 187), "mq_open": (240, 180), "mq_unlink": (241, 181),
    "mq_timedsend": (242, 182), "mq_timedreceive": (243, 183), "mq_notify": (244, 184), "mq_getsetattr": (245, 185),
    "add_key": (248, 217), "request_key": (249, 218), "keyctl": (250, 219),
    # Landlock doesn't cover watching, so a watch would give away file names.
    "inotify_add_watch": (254, 27), "fanotify_init": (300, 262), "fanotify_mark": (301, 263),
    "name_to_handle_at": (303, 264), "open_by_handle_at": (304, 265),
    # Nothing here renders a video, and each is a way into the kernel.
    "bpf": (321, 280), "perf_event_open": (298, 241), "userfaultfd": (323, 282), "unshare": (272, 97), "setns": (308, 268),
    "mount": (165, 40), "umount2": (166, 39), "pivot_root": (155, 41), "chroot": (161, 51), "open_tree": (428, 428), "move_mount": (429, 429),
    "fsopen": (430, 430), "fsconfig": (431, 431), "fsmount": (432, 432), "fspick": (433, 433), "mount_setattr": (442, 442), "statmount": (457, 457), "listmount": (458, 458),
    "quotactl": (179, 60), "quotactl_fd": (443, 443), "swapon": (167, 224), "swapoff": (168, 225), "acct": (163, 89), "syslog": (103, 116),
    "init_module": (175, 105), "finit_module": (313, 273), "delete_module": (176, 106), "kexec_load": (246, 104), "kexec_file_load": (320, 294), "reboot": (169, 142),
    "settimeofday": (164, 170), "clock_settime": (227, 112), "clock_adjtime": (305, 266), "adjtimex": (159, 171), "sethostname": (170, 161), "setdomainname": (171, 162),
    "personality": (135, 92), "vhangup": (153, 58), "iopl": (172, None), "ioperm": (173, None), "modify_ldt": (154, None), "uselib": (134, None),
}

# Each can reach around the checks below, and callers fall back when it's missing.
MISSING = {"io_uring_setup": (425, 425), "io_uring_enter": (426, 426), "io_uring_register": (427, 427), "clone3": (435, 435), "openat2": (437, 437)}

# Landlock doesn't cover these, and seccomp can't see which file they're for. They report success and do
# nothing, because shutil.copy fails when they fail.
IGNORED = {
    "chmod": (90, None), "fchmod": (91, 52), "fchmodat": (268, 53), "fchmodat2": (452, 452), "chown": (92, None), "lchown": (94, None), "fchown": (93, 55), "fchownat": (260, 54),
    "utime": (132, None), "utimes": (235, None), "futimesat": (261, None), "utimensat": (280, 88),
}
UNSUPPORTED = {
    "setxattr": (188, 5), "lsetxattr": (189, 6), "fsetxattr": (190, 7), "removexattr": (197, 14), "lremovexattr": (198, 15), "fremovexattr": (199, 16),
}

# Before ABI 6, Landlock can't keep signals inside, so there are none at all.
SIGNALS = {"kill": (62, 129), "tkill": (200, 130), "tgkill": (234, 131), "rt_sigqueueinfo": (129, 138), "rt_tgsigqueueinfo": (297, 240), "pidfd_send_signal": (424, 424)}

# The first argument must be 0 (this process).
SELF_ONLY = {"prlimit64": (302, 261), "sched_setparam": (142, 118), "sched_setscheduler": (144, 119), "sched_setaffinity": (203, 122), "sched_setattr": (314, 274)}

# mseal, the last call this list was checked against. Newer ones don't exist in here; nor does x86's x32 set.
LAST_CALL = 462

# Terminal size and type, bytes waiting, close-on-exec, non-blocking, file clones, file flags (read).
IOCTLS = [0x5401, 0x802C542A, 0x5413, 0x541B, 0x5450, 0x5451, 0x5421, 0x40049409, 0x4020940D, 0x80086601]
# A GPU driver's calls (DRM, dma-buf, sync file), by type: only the render nodes gpu_rules() opens can take them.
GPU_IOCTL_TYPES = [0x64, 0x62, 0x3E]
# F_SETOWN, F_SETSIG and F_SETOWN_EX signal another process; leases and F_NOTIFY watch files.
FCNTLS = [8, 10, 15, 1024, 1026]
# clone flags: every new namespace, and CLONE_PARENT, which would make a child of the app's server.
NEW_OUTSIDE = 0x7E020080 | 0x8000

ALLOW, ERRNO, KILL = 0x7FFF0000, 0x00050000, 0x80000000
LD, JEQ, JGT, JGE, JSET, AND, RET = 0x20, 0x15, 0x25, 0x35, 0x45, 0x54, 0x06


def fail(e):
    return (RET, 0, 0, ERRNO | e)


def arg(n):
    return (LD, 0, 0, 16 + 8 * n)  # The low half: the kernel reads these arguments as 32 bits.


def seccomp_program(machine, abi):
    """Classic BPF: allow, except what's listed."""
    which = {"x86_64": 0, "aarch64": 1}[machine]
    audit = {"x86_64": 0xC000003E, "aarch64": 0xC00000B7}[machine]
    out = [(LD, 0, 0, 4), (JEQ, 1, 0, audit), (RET, 0, 0, KILL), (LD, 0, 0, 0), (JGT, 0, 1, LAST_CALL), fail(errno.ENOSYS)]

    def on(nr, body):
        """`body` runs for call `nr`; falling off its end allows."""
        if nr is not None:
            out.extend([(JEQ, 0, len(body) + 1, nr), *body, (RET, 0, 0, ALLOW)])

    def every(calls, e):
        for nrs in calls.values():
            on(nrs[which], [fail(e)])

    every(DENIED, errno.EPERM)
    every(MISSING, errno.ENOSYS)
    every(IGNORED, 0)
    every(UNSUPPORTED, errno.ENOTSUP)
    if abi < 6:
        every(SIGNALS, errno.EPERM)
    for nrs in SELF_ONLY.values():
        on(nrs[which], [arg(0), (JEQ, 1, 0, 0), fail(errno.EPERM)])
    # setpriority(which, who): this process or its group, never "all of this user's".
    on((141, 140)[which], [arg(0), (JGT, 2, 0, 1), arg(1), (JEQ, 1, 0, 0), fail(errno.EPERM)])
    # A datagram pair can still be pointed at any socket on the computer; stream and seqpacket pairs can't.
    on((53, 199)[which], [arg(0), (JEQ, 0, 4, 1), arg(1), (AND, 0, 0, 0xF), (JEQ, 2, 0, 1), (JEQ, 1, 0, 5), fail(errno.EPERM)])
    on((56, 220)[which], [arg(0), (JSET, 0, 1, NEW_OUTSIDE), fail(errno.EPERM)])
    # Access mode 3 opens a device for ioctl alone, which older Landlock doesn't check.
    for nr, flags in (((2, None)[which], 1), ((257, 56)[which], 2)):
        on(nr, [arg(flags), (AND, 0, 0, 3), (JEQ, 0, 1, 3), fail(errno.EPERM)])
    on((72, 25)[which], [arg(1), *[(JEQ, len(FCNTLS) - 1 - i, 0 if i < len(FCNTLS) - 1 else 1, c) for i, c in enumerate(FCNTLS)], fail(errno.EPERM)])
    gpu = [(JEQ, len(GPU_IOCTL_TYPES) - j, 0, t << 8) for j, t in enumerate(GPU_IOCTL_TYPES)]
    on((16, 29)[which], [arg(1), *[(JEQ, len(IOCTLS) + len(gpu) + 1 - i, 0, c) for i, c in enumerate(IOCTLS)],
                         (AND, 0, 0, 0xFF00), *gpu, fail(errno.ENOTTY)])
    out.append((RET, 0, 0, ALLOW))
    return out


class Program(ctypes.Structure):
    _fields_ = [("len", ctypes.c_ushort), ("filter", ctypes.c_void_p)]


def seccomp(abi):
    machine = os.uname().machine
    if sys.maxsize <= 1 << 32 or machine not in ("x86_64", "aarch64"):
        refuse(f"Videos don't run on this kind of processor ({machine}).")
    code = b"".join(struct.pack("=HBBI", *i) for i in seccomp_program(machine, abi))
    buf = ctypes.create_string_buffer(code, len(code))
    if libc.prctl(22, ctypes.c_ulong(2), ctypes.byref(Program(len(code) // 8, ctypes.addressof(buf))), 0, 0) != 0:
        refuse(f"couldn't apply seccomp: {os.strerror(ctypes.get_errno())}")


def gpu_rules():
    """The GPU's render nodes (no display nodes), and the sysfs folder each driver reads to know its device."""
    try:
        nodes = sorted(n for n in os.listdir("/dev/dri") if n.startswith("renderD"))
    except OSError:
        return []
    rules = [("/dev/dri", READ_DIR)]
    for n in nodes:
        rules.append((f"/dev/dri/{n}", READ_FILE | WRITE_FILE | IOCTL_DEV))
        device = os.path.realpath(f"/sys/class/drm/{n}/device")
        if device.startswith("/sys/devices/"):
            rules.append((device, READ))
    return rules


def must_fail(what, attempt, *errors):
    try:
        attempt()
    except OSError as e:
        if e.errno in errors:
            return
        refuse(f"couldn't confirm the sandbox ({what}: {e})")
    refuse(f"the sandbox didn't hold ({what})")


def confirm(writable):
    """Tries the walls from inside, in case this kernel accepted the rules without enforcing them."""
    must_fail("files", lambda: os.listdir("/"), errno.EACCES)
    for w in writable:
        beside = os.path.join(os.path.dirname(w), f".jlt-escape-{os.getpid()}")
        must_fail("writing", lambda: (os.mkdir(beside), os.rmdir(beside)), errno.EACCES, errno.EROFS)
    for family, kind in ((socket.AF_INET, socket.SOCK_STREAM), (socket.AF_INET6, socket.SOCK_DGRAM), (socket.AF_UNIX, socket.SOCK_STREAM)):
        must_fail("network", lambda f=family, k=kind: socket.socket(f, k), errno.EPERM)
    must_fail("process group", os.setsid, errno.EPERM)
    if os.getppid() > 0:  # 0 when the parent is outside this container.
        must_fail("signals", lambda: os.kill(os.getppid(), 0), errno.EPERM)


def main():
    config, program = json.loads(sys.argv[1]), sys.argv[2:]
    if syscall(CLOSE_RANGE, 3, 0xFFFFFFFF, 0)[0] != 0:
        refuse(f"{NEEDS}. This computer has Linux {os.uname().release}.")
    # Stop kills this group, so it must be ours.
    if os.getpgrp() != os.getpid():
        refuse("the sandbox wasn't started in its own process group")
    abi = landlock_abi()
    # Also means sudo and other setuid programs gain nothing.
    if libc.prctl(38, ctypes.c_ulong(1), ctypes.c_ulong(0), ctypes.c_ulong(0), ctypes.c_ulong(0)) != 0:
        refuse("couldn't turn off privilege changes")
    landlock(abi, [
        *[(p, READ) for p in config["read"]],
        *[(p, READ_DIR) for p in config["list"]],
        *[(p, WRITE) for p in config["write"]],
        *[(p, READ_FILE | WRITE_FILE | TRUNCATE | IOCTL_DEV) for p in ("/dev/null", "/dev/zero", "/dev/full")],
        *[(p, READ_FILE | IOCTL_DEV) for p in ("/dev/random", "/dev/urandom")],
        *gpu_rules(),
    ])
    seccomp(abi)
    confirm(config["write"])
    if not program:
        os._exit(0)
    try:
        os.execv(program[0], program)
    except OSError as e:
        refuse(f"couldn't start {program[0]}: {e.strerror}")


try:
    main()
except BaseException as e:
    refuse(f"{type(e).__name__}: {e}")
