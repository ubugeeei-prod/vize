"""One child only: separate complete process CPU/RSS from its API window."""

import json
import os
import resource
import subprocess
import sys
import time


def snapshot():
    observed = resource.getrusage(resource.RUSAGE_CHILDREN)
    return {name: str(getattr(observed, name)) for name in (
        "ru_utime", "ru_stime", "ru_maxrss", "ru_ixrss", "ru_idrss", "ru_isrss",
        "ru_minflt", "ru_majflt", "ru_nswap", "ru_inblock", "ru_oublock",
        "ru_msgsnd", "ru_msgrcv", "ru_nsignals", "ru_nvcsw", "ru_nivcsw",
    )}


def main():
    receipt, stdout, stderr, *command = sys.argv[1:]
    if not command:
        raise ValueError("missing observed command")
    before = snapshot()
    started = time.perf_counter_ns()
    child = None
    error = None
    timed_out = False
    with open(stdout, "xb") as output, open(stderr, "xb") as errors:
        try:
            child = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=output, stderr=errors)
            try:
                status = child.wait(timeout=600)
            except subprocess.TimeoutExpired:
                timed_out = True
                child.kill()
                status = child.wait()
        except OSError as caught:
            error = {"type": type(caught).__name__, "errno": caught.errno, "message": str(caught)}
            status = None
    elapsed = time.perf_counter_ns() - started
    after = snapshot()
    record = {
        "schema": "vize.patina.child-resource.v1", "observer_pid": os.getpid(),
        "child_pid": None if child is None else child.pid, "command": command,
        "returncode": status, "launch_error": error, "timed_out": timed_out,
        "wall_ns": str(elapsed),
        "before": before, "after": after,
        "cpu_user_us": str(round((float(after["ru_utime"]) - float(before["ru_utime"])) * 1_000_000)),
        "cpu_system_us": str(round((float(after["ru_stime"]) - float(before["ru_stime"])) * 1_000_000)),
        "rss_kib": after["ru_maxrss"], "platform": sys.platform, "python": sys.version,
        "scope": "whole observed process and waited descendants; input loading, one warmup if requested, API work, and result summary; independent of the inner API wall window",
    }
    with open(receipt, "x", encoding="utf8") as target:
        json.dump(record, target, sort_keys=True, indent=2)
        target.write("\n")
    return 0 if status == 0 and error is None else 1


if __name__ == "__main__":
    sys.exit(main())
