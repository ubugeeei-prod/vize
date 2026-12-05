"""One Linux managed child family; no compiler/oracle/timing implementation."""
import base64
import ctypes
import errno
import hashlib
import json
import os
import signal
import subprocess
import sys
import time

WALL = 0x40000000  # Linux include/uapi/linux/wait.h: all clone children.
GRACE_NS = 5_000_000_000
TERM_NS = 1_000_000_000


def image(file):
    real = os.path.realpath(file)
    stat = os.stat(real)
    if not os.path.isfile(real):
        raise RuntimeError("image is not a regular file: " + real)
    with open(real, "rb") as handle:
        data = handle.read()
    return {"path": real, "bytes": len(data), "sha256": hashlib.sha256(data).hexdigest(), "mode": stat.st_mode & 0o7777}


def identity(strace):
    libc_version = ctypes.CDLL(None).gnu_get_libc_version
    libc_version.argtypes = []
    libc_version.restype = ctypes.c_char_p
    version = libc_version().decode("ascii")
    mapped = set()
    with open("/proc/self/maps", encoding="utf8") as handle:
        for line in handle:
            fields = line.split(None, 5)
            if len(fields) == 6 and "x" in fields[1] and fields[5].startswith("/"):
                mapped.add(fields[5].strip())
    rows = [image(file) for file in sorted(mapped)]
    libc = [row for row in rows if row["path"].endswith("/libc.so.6")]
    if len(libc) != 1:
        raise RuntimeError("one actual mapped libc required")
    return {"python": image(sys.executable), "pythonVersion": sys.version, "libc": libc[0], "libcVersion": version, "mappedImages": rows,
            "strace": image(strace), "helper": image(__file__), "monotonicNs": str(time.monotonic_ns()),
            "bootId": open("/proc/sys/kernel/random/boot_id", encoding="ascii").read().strip()}


def prctl(option, argument):
    libc = ctypes.CDLL(None, use_errno=True)
    libc.prctl.argtypes = [ctypes.c_int, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong]
    libc.prctl.restype = ctypes.c_int
    if libc.prctl(option, argument, 0, 0, 0) == -1:
        raise OSError(ctypes.get_errno(), "prctl")


def packet(path, value):
    with open(path, "x", encoding="utf8") as handle:
        json.dump(value, handle, sort_keys=True)
        handle.write("\n")
        handle.flush()
        os.fsync(handle.fileno())


def verify_images(expected):
    for row in expected:
        if image(row["path"]) != row:
            raise RuntimeError("actual managed runtime image changed: " + row["path"])


def verify_identity(config):
    actual = identity(config["strace"])
    comparable = lambda row: {key: value for key, value in row.items() if key != "monotonicNs"}
    if comparable(actual) != comparable(config["expectedIdentity"]):
        raise RuntimeError("actual executable runtime identity/mapped-image set changed")
    return actual


def raw(path):
    try:
        with open(path, "rb") as handle:
            data = handle.read()
        return {"path": path, "base64": base64.b64encode(data).decode("ascii"), "sha256": hashlib.sha256(data).hexdigest()}, data
    except OSError as error:
        return {"path": path, "errno": error.errno, "error": str(error), "disappeared": error.errno in (errno.ENOENT, errno.ESRCH)}, None


def task(pid, tid):
    prefix = f"/proc/{pid}/task/{tid}"
    stat, data = raw(prefix + "/stat")
    status, status_data = raw(prefix + "/status")
    children, children_data = raw(prefix + "/children")
    result = {"pid": pid, "tid": tid, "stat": stat, "status": status, "children": children}
    if data is not None:
        tail = data[data.rfind(b")") + 1:].split()
        if len(tail) < 20:
            raise RuntimeError("truncated actual task stat")
        result["identity"] = {"pid": int(data.split(None, 1)[0]), "state": tail[0].decode("ascii"), "ppid": int(tail[1]),
                              "pgrp": int(tail[2]), "session": int(tail[3]), "starttime": int(tail[19])}
    if status_data is not None:
        for key in (b"Tgid", b"Pid", b"PPid", b"TracerPid"):
            value = [line.split(b":", 1)[1].strip() for line in status_data.splitlines() if line.startswith(key + b":")]
            if len(value) != 1:
                raise RuntimeError("missing actual task identity field")
            result[key.decode("ascii")] = int(value[0])
    return result, [] if children_data is None else [int(value) for value in children_data.split()]


def snapshot():
    # Supporting bytes only. Empty/raced proc scans NEVER establish retirement;
    # the owning subreaper's final waitid ECHILD is mandatory authority.
    rows, pending, seen = [], [os.getpid()], set()
    while pending:
        pid = pending.pop()
        if pid in seen:
            continue
        seen.add(pid)
        try:
            tids = sorted(int(value) for value in os.listdir(f"/proc/{pid}/task"))
        except OSError as error:
            rows.append({"pid": pid, "error": str(error), "errno": error.errno, "disappeared": error.errno in (errno.ENOENT, errno.ESRCH)})
            continue
        for tid in tids:
            row, children = task(pid, tid)
            rows.append(row)
            pending.extend(children)
    return rows


class Journal:
    def __init__(self, path):
        self.fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_DSYNC, 0o600)
        self.errors = []

    def event(self, event, **values):
        try:
            data = (json.dumps({"event": event, "monotonicNs": str(time.monotonic_ns()), **values}, sort_keys=True) + "\n").encode()
            while data:
                count = os.write(self.fd, data)
                if count <= 0:
                    raise OSError("incomplete journal write")
                data = data[count:]
        except Exception as error:
            self.errors.append(str(error))

    def observe(self, phase):
        try:
            rows = snapshot()
            self.event("task-snapshot", phase=phase, rows=rows)
            for row in rows:
                for value in [row, row.get("stat", {}), row.get("status", {}), row.get("children", {})]:
                    if "error" in value and not value.get("disappeared"):
                        self.errors.append("unknown proc witness: " + value["error"])
        except Exception as error:
            self.errors.append("proc observation: " + str(error))


class Kernel:
    def __init__(self):
        self.tracer = None
        self.pidfd = None
        self.reaped_tracer = False
        self.waits = []
        self.cleanup_deadline = None

    def enable(self):
        if len(os.listdir("/proc/self/task")) != 1:
            raise RuntimeError("supervisor must be single threaded")
        signal.signal(signal.SIGCHLD, signal.SIG_DFL)
        prctl(36, 1)  # PR_SET_CHILD_SUBREAPER affects this managed family only.
        value = ctypes.c_int()
        prctl(37, ctypes.addressof(value))
        if value.value != 1:
            raise RuntimeError("kernel did not establish subreaper")

    def spawn(self, child_config, child_path):
        if len(os.listdir("/proc/self/task")) != 1:
            raise RuntimeError("managed spawn must be single threaded")
        self.tracer = subprocess.Popen([sys.executable, "-I", os.path.realpath(__file__), "--exec-child", child_path, str(os.getpid())], close_fds=True)
        # Popen has not polled/waited: this exact owned PID remains unreaped.
        self.pidfd = os.pidfd_open(self.tracer.pid)
        return self.tracer.pid

    def signal(self, number):
        if self.reaped_tracer:
            return "already-reaped-no-signal"
        info = os.waitid(os.P_PID, self.tracer.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT | WALL)
        if info is not None:
            return "already-exited-no-signal"
        if self.pidfd is None:
            # pidfd acquisition failed after spawn. Popen still owns this live,
            # unreaped Child; never use a journal PID or os.kill fallback.
            self.tracer.send_signal(number)
            if self.tracer.returncode is not None:
                self.reaped_tracer = True
                return "already-exited-observed-by-owned-Popen-no-signal"
            return "sent-to-live-owned-Popen"
        else:
            signal.pidfd_send_signal(self.pidfd, number)
        return "sent-to-live-owned-pidfd"

    def wait(self):
        info = os.waitid(os.P_ALL, 0, os.WEXITED | os.WNOHANG | os.WNOWAIT | WALL)
        if info is None:
            return None
        try:
            before, _ = task(info.si_pid, info.si_pid)
            if "identity" not in before or any("error" in before.get(name, {}) for name in ("stat", "status")):
                before["witnessError"] = "unavailable exact owned-child birth/state before reap"
        except Exception as error:
            before = {"witnessError": str(error)}
        pid, status = os.waitpid(info.si_pid, os.WNOHANG | WALL)
        if pid != info.si_pid:
            raise RuntimeError("kernel child wait authority changed")
        if pid == self.tracer.pid:
            self.reaped_tracer = True
            self.tracer.returncode = os.waitstatus_to_exitcode(status)
        row = {"pid": pid, "rawWaitStatus": status, "waitid": {"pid": info.si_pid, "code": info.si_code, "status": info.si_status}, "beforeReap": before}
        self.waits.append(row)
        return row


def _supervise(config, kernel, journal, clock, pause):
    errors, waits = [], []
    stop = {"requested": False}
    signal.signal(signal.SIGTERM, lambda *_: stop.update(requested=True))
    signal.signal(signal.SIGINT, lambda *_: stop.update(requested=True))
    deadline = int(config["operationDeadlineNs"])
    final_deadline = int(config["globalFinalDeadlineNs"])
    cleanup = None
    term_at = None
    killed = False
    complete = False
    timed_out = False
    tracer_pid = None
    try:
        kernel.enable()
        packet(config["childConfig"], config)
        if stop["requested"] or clock() >= min(deadline, final_deadline):
            raise RuntimeError("remaining command deadline/stop forbids managed spawn")
        tracer_pid = kernel.spawn(config, config["childConfig"])
        journal.event("owned-child", pid=tracer_pid)
        journal.observe("initial-live-tracer")
    except Exception as error:
        errors.append(str(error))
        tracer_pid = None if kernel.tracer is None else kernel.tracer.pid
    if tracer_pid is None:
        return {"schema": 1, "supervisorPid": os.getpid(), "tracerPid": None, "allChildrenReaped": False,
                "kernelEchild": False, "timedOut": clock() >= deadline, "waits": [], "errors": errors + journal.errors,
                "tracerReturnCode": None, "configSha256": config.get("configSha256")}
    while True:
        now = clock()
        if (stop["requested"] or now >= deadline or errors or journal.errors) and cleanup is None:
            timed_out = now >= deadline
            cleanup = min(now + GRACE_NS, deadline + GRACE_NS, final_deadline)
            kernel.cleanup_deadline = cleanup
            term_at = now
            try:
                packet(config["stopFile"], {"stop": True, "observedNs": str(now)})
            except FileExistsError:
                pass
            except Exception as error:
                errors.append(str(error))
            journal.observe("before-tracer-termination")
            try:
                journal.event("pidfd-signal", signal="SIGTERM", result=kernel.signal(signal.SIGTERM), cleanupDeadlineNs=str(cleanup))
            except Exception as error:
                errors.append(str(error))
        if cleanup is not None and not killed and clock() >= min(term_at + TERM_NS, cleanup):
            try:
                journal.event("pidfd-signal", signal="SIGKILL", result=kernel.signal(signal.SIGKILL))
            except Exception as error:
                errors.append(str(error))
            killed = True
        row = None
        try:
            row = kernel.wait()
        except ChildProcessError:
            if not kernel.reaped_tracer:
                errors.append("ECHILD without owning tracer wait")
            else:
                echild_time = clock()
                if echild_time >= final_deadline or (cleanup is not None and echild_time >= cleanup):
                    errors.append("ECHILD observed after original remaining cleanup/global bound")
                if echild_time >= deadline:
                    timed_out = True
                journal.observe("final-kernel-echild")
                journal.event("kernel-ECHILD", allChildrenReaped=True, observedNs=str(echild_time))
                complete = True
                break
        except Exception as error:
            errors.append(str(error))
        if row is not None:
            waits.append(row)
            journal.event("reaped-child", **row)
            if row.get("beforeReap", {}).get("witnessError"):
                errors.append(row["beforeReap"]["witnessError"])
        elif cleanup is not None:
            journal.observe("retirement-poll")
        journal.event("wait-poll", waitable=row is not None, cleanupDeadlineNs=None if cleanup is None else str(cleanup))
        if cleanup is not None and clock() >= cleanup:
            journal.observe("incomplete-at-original-cleanup-bound")
            errors.append("owned children not all reaped within original five-second cleanup bound")
            break
        if row is None:
            pause(0.01 if cleanup is not None else 0.05)
    journal.observe("final")
    return {"schema": 1, "supervisorPid": os.getpid(), "tracerPid": tracer_pid, "allChildrenReaped": complete,
            "kernelEchild": complete, "timedOut": timed_out or clock() >= deadline, "waits": waits, "errors": errors + journal.errors,
            "tracerReturnCode": None if kernel.tracer is None else kernel.tracer.returncode,
            "configSha256": config.get("configSha256")}


def supervise(config, kernel, journal, clock=time.monotonic_ns, pause=time.sleep):
    try:
        return _supervise(config, kernel, journal, clock, pause)
    except Exception as original:
        # No post-spawn observer exception may skip actual family retirement.
        # Reuse an already-running grace; never grant a fresh/reset deadline.
        bound = min(clock() + GRACE_NS, int(config["operationDeadlineNs"]) + GRACE_NS,
                    int(config["globalFinalDeadlineNs"]))
        prior = getattr(kernel, "cleanup_deadline", None)
        if prior is not None:
            bound = min(bound, prior)
        errors, complete = [str(original)], False
        if kernel.tracer is not None:
            journal.observe("exception-before-live-tracer-kill")
            try:
                journal.event("pidfd-signal", signal="SIGKILL", result=kernel.signal(signal.SIGKILL))
            except Exception as error:
                errors.append(str(error))
            while clock() < bound:
                try:
                    row = kernel.wait()
                    journal.event("exception-wait-poll", row=row)
                    if row is not None:
                        continue
                except ChildProcessError:
                    if kernel.reaped_tracer:
                        observed = clock()
                        if observed >= bound:
                            errors.append("exception ECHILD observed after original remaining cleanup/global bound")
                        complete = True
                        journal.event("kernel-ECHILD", allChildrenReaped=True, exceptionPath=True, observedNs=str(observed))
                    break
                except Exception as error:
                    errors.append(str(error))
                journal.observe("exception-retirement-poll")
                pause(min(0.01, max(0, (bound - clock()) / 1_000_000_000)))
        journal.observe("exception-final")
        return {"schema": 1, "supervisorPid": os.getpid(), "tracerPid": None if kernel.tracer is None else kernel.tracer.pid,
                "allChildrenReaped": complete, "kernelEchild": complete, "timedOut": clock() >= int(config["operationDeadlineNs"]),
                "waits": getattr(kernel, "waits", []), "errors": errors + journal.errors,
                "tracerReturnCode": None if kernel.tracer is None else kernel.tracer.returncode, "configSha256": config.get("configSha256")}


def child_exec(config_path, expected_parent):
    # Fresh interpreter, not an unsafe fork hook. Guard precedes any strace or
    # product exec; a parent lost during startup cannot leave a new tracer.
    prctl(1, signal.SIGKILL)  # PR_SET_PDEATHSIG; retained across plain strace exec.
    death_signal = ctypes.c_int()
    prctl(2, ctypes.addressof(death_signal))  # PR_GET_PDEATHSIG.
    if death_signal.value != signal.SIGKILL:
        raise RuntimeError("managed tracer parent-death guard not established")
    if os.getppid() != expected_parent or expected_parent <= 1:
        os._exit(125)
    with open(config_path, encoding="utf8") as handle:
        config = json.load(handle)
    verify_images(config["expectedImages"])
    executable = config["strace"]
    stat = os.stat(executable)
    if stat.st_mode & 0o6000:
        raise RuntimeError("privileged tracer would clear parent-death protection")
    try:
        os.getxattr(executable, "security.capability")
    except OSError as error:
        if error.errno != errno.ENODATA:
            raise
    else:
        raise RuntimeError("capability-bearing tracer is forbidden")
    observed = verify_identity(config)
    if observed["bootId"] != config["bootId"]:
        raise RuntimeError("managed child boot identity changed")
    # Match subprocess restore_signals and preserve the caller's exact env;
    # the fresh Python wrapper must not export its SIGPIPE/locale policy.
    for name in ("SIGPIPE", "SIGXFZ", "SIGXFSZ"):
        number = getattr(signal, name, None)
        if number is not None:
            signal.signal(number, signal.SIG_DFL)
    before, _ = task(os.getpid(), os.getpid())
    packet(config["childBirth"], {"pid": os.getpid(), "parent": expected_parent, "parentDeathSignal": death_signal.value, "raw": before, "identity": observed})
    argv = [executable, "--kill-on-exit", "--interruptible=2", "-f", "-qq", "-s", "65536", "-e", "trace=process", "-o", config["trace"], "--", config["executable"], *config["argv"]]
    if os.getppid() != expected_parent or os.path.lexists(config["stopFile"]) or time.monotonic_ns() >= min(int(config["operationDeadlineNs"]), int(config["globalFinalDeadlineNs"])):
        raise RuntimeError("remaining deadline/parent/stop forbids tracer exec")
    os.execve(executable, argv, config["environment"])


def main():
    if sys.argv[1] == "--identify":
        print(json.dumps(identity(sys.argv[2]), sort_keys=True))
        return
    if sys.argv[1] == "--exec-child":
        child_exec(sys.argv[2], int(sys.argv[3]))
        return
    with open(sys.argv[1], "rb") as handle:
        raw_config = handle.read()
    config = json.loads(raw_config)
    config["configSha256"] = hashlib.sha256(raw_config).hexdigest()
    prctl(1, signal.SIGKILL)
    death_signal = ctypes.c_int()
    prctl(2, ctypes.addressof(death_signal))
    if death_signal.value != signal.SIGKILL:
        raise RuntimeError("supervisor parent-death guard not established")
    if os.getppid() != config["nodePid"] or config["nodePid"] <= 1:
        os._exit(125)
    journal = Journal(config["events"])
    journal.event("supervisor-start", identity=identity(config["strace"]), config=config, parentPid=os.getppid(), parentDeathSignal=death_signal.value)
    kernel = Kernel()
    try:
        verify_images(config["expectedImages"])
        verify_identity(config)
        receipt = supervise(config, kernel, journal)
    except Exception as error:
        receipt = {"schema": 1, "supervisorPid": os.getpid(), "allChildrenReaped": False, "kernelEchild": False,
                   "errors": [str(error)], "configSha256": config["configSha256"]}
    try:
        verify_images(config["expectedImages"])
        journal.event("supervisor-end", identity=verify_identity(config), receipt=receipt)
    except Exception as error:
        receipt["errors"].append(str(error))
    receipt["errors"] = list(dict.fromkeys(receipt["errors"] + journal.errors))
    try:
        packet(config["receipt"], receipt)
    finally:
        if kernel.pidfd is not None:
            os.close(kernel.pidfd)
        os.close(journal.fd)
    sys.exit(0 if receipt["allChildrenReaped"] and not receipt["errors"] else 1)


if __name__ == "__main__":
    main()
