"""Observe one native process and its waited descendants without consuming stdout."""

import json
import os
from pathlib import Path
import signal
import sys
import time


def main():
    receipt = Path(sys.argv[1])
    assert sys.argv[2] == "--" and len(sys.argv) > 3
    assert not receipt.exists(), "refuse to overwrite resource evidence"
    receipt.parent.mkdir(parents=True, exist_ok=True)
    started = time.monotonic_ns()
    child = os.fork()
    if child == 0:
        os.execv(sys.argv[3], sys.argv[3:])
    waited, status, usage = os.wait4(child, 0)
    assert waited == child
    elapsed_ns = time.monotonic_ns() - started
    exit_code = os.waitstatus_to_exitcode(status)
    with receipt.open("x") as output:
        json.dump({
            "schema": "vize.native-child-resource-usage",
            "command": sys.argv[3:],
            "waitStatus": status,
            "exitCode": exit_code,
            "childElapsedNs": elapsed_ns,
            "userSeconds": usage.ru_utime,
            "systemSeconds": usage.ru_stime,
            "maxRssKiB": usage.ru_maxrss,
            "minorFaults": usage.ru_minflt,
            "majorFaults": usage.ru_majflt,
            "voluntaryContextSwitches": usage.ru_nvcsw,
            "involuntaryContextSwitches": usage.ru_nivcsw,
            "inputBlocks": usage.ru_inblock,
            "outputBlocks": usage.ru_oublock,
        }, output, indent=2)
        output.write("\n")
    if exit_code < 0:
        signal.signal(-exit_code, signal.SIG_DFL)
        os.kill(os.getpid(), -exit_code)
    return exit_code


if __name__ == "__main__":
    sys.exit(main())
