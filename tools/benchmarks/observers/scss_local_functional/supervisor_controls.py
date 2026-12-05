"""Pure fake-kernel custody controls. No children, prctl, pidfd or Linux runs."""
import importlib.util
import ctypes
import errno
import json
import os
from pathlib import Path
import signal
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("owned_supervisor", Path(__file__).with_name("supervisor.py"))
subject = importlib.util.module_from_spec(spec)
spec.loader.exec_module(subject)


class Clock:
    def __init__(self):
        self.now = 0

    def __call__(self):
        return self.now

    def pause(self, seconds):
        self.now += round(seconds * 1_000_000_000)


class Journal:
    def __init__(self, error=False):
        self.errors = ["injected journal EIO"] if error else []
        self.events = []

    def event(self, event, **row):
        self.events.append((event, row))

    def observe(self, phase):
        self.events.append(("raw-supporting-snapshot", {"phase": phase}))


class Kernel:
    def __init__(self, clock, mode):
        self.clock, self.mode = clock, mode
        self.tracer = None
        self.reaped_tracer = False
        self.signals = []
        self.children = []
        self.term = None
        self.waits = []

    def enable(self):
        if self.mode == "enable-failure":
            raise RuntimeError("injected enable failure")
        if self.mode == "expired-in-enable":
            self.clock.now = 4_000_000_000
        if self.mode == "stopped-in-enable":
            signal.getsignal(signal.SIGTERM)(signal.SIGTERM, None)

    def spawn(self, config, child_path):
        self.tracer = SimpleNamespace(pid=42, returncode=None)
        self.children = [42, 43]
        if self.mode == "spawn-pidfd-failure":
            raise RuntimeError("injected pidfd acquisition failure after owned spawn")
        return 42

    def signal(self, number):
        if self.reaped_tracer:
            return "already-reaped-no-signal"
        self.signals.append(number)
        if self.term is None:
            self.term = self.clock()
        return "fake-live-owned-pidfd"

    def wait(self):
        if self.mode == "false-empty-proc":
            raise ChildProcessError("fake empty list is not owning tracer wait")
        if self.mode.startswith("never-retires"):
            return None
        active = self.mode == "complete" or self.term is not None
        since = self.clock() if self.term is None else self.clock() - self.term
        if active and self.children and since >= (10_000_000 if self.children[0] == 42 else 200_000_000):
            pid = self.children.pop(0)
            if pid == 42:
                self.reaped_tracer = True
                self.tracer.returncode = 0 if self.mode == "complete" else -signal.SIGTERM
            terminated = pid == 42 and self.mode != "complete"
            row = {"pid": pid, "rawWaitStatus": 15 if terminated else 0,
                   "waitid": {"pid": pid, "code": 2 if terminated else 1, "status": 15 if terminated else 0},
                   "beforeReap": {"identity": {"pid": pid, "state": "Z", "starttime": pid}}}
            self.waits.append(row)
            return row
        if not self.children:
            if self.mode == "late-echild":
                self.clock.now = 9_000_000_001
            raise ChildProcessError("actual fake kernel ECHILD")
        return None


class Controls(unittest.TestCase):
    def execute(self, mode, journal_error=False, final=20_000_000_000):
        clock = Clock()
        kernel, journal = Kernel(clock, mode), Journal(journal_error)
        if "observer-exception" in mode:
            original_event = journal.event
            raised = False

            def fail_once(event, **row):
                nonlocal raised
                if not raised and event == "wait-poll" and row.get("cleanupDeadlineNs") is not None:
                    raised = True
                    if mode.startswith("never-retires"):
                        clock.now = 4_990_000_000
                    raise RuntimeError("injected unexpected observer exception")
                original_event(event, **row)

            journal.event = fail_once
        with tempfile.TemporaryDirectory(prefix="scss-fake-kernel-") as directory:
            config = {"operationDeadlineNs": "4000000000", "globalFinalDeadlineNs": str(final), "childConfig": str(Path(directory) / "child.json"), "stopFile": str(Path(directory) / "stop.json")}
            receipt = subject.supervise(config, kernel, journal, clock, clock.pause)
        return receipt, kernel, journal, clock

    def test_complete_requires_all_adopted_children_after_tracer_reaped(self):
        receipt, kernel, journal, _ = self.execute("complete")
        self.assertTrue(receipt["allChildrenReaped"])
        self.assertEqual([row["pid"] for row in receipt["waits"]], [42, 43])
        self.assertFalse(receipt["timedOut"])
        self.assertEqual(kernel.signals, [])
        self.assertTrue(any(name == "kernel-ECHILD" for name, _ in journal.events))

    def test_timeout_remains_timeout_after_eventual_complete_retirement(self):
        receipt, kernel, journal, clock = self.execute("timeout")
        self.assertTrue(receipt["allChildrenReaped"] and receipt["timedOut"])
        self.assertEqual(receipt["errors"], [])
        self.assertEqual(kernel.signals, [signal.SIGTERM])
        self.assertLess(clock(), 9_000_000_000)
        self.assertTrue(any(row.get("phase") == "before-tracer-termination" for _, row in journal.events))

    def test_pending_children_cannot_be_certified_by_empty_proc_snapshot(self):
        receipt, _, _, clock = self.execute("false-empty-proc")
        self.assertFalse(receipt["allChildrenReaped"])
        self.assertTrue(receipt["errors"])
        self.assertLessEqual(clock(), 9_000_000_000)

    def test_cleanup_never_resets_or_exceeds_five_seconds(self):
        receipt, kernel, _, clock = self.execute("never-retires")
        self.assertFalse(receipt["allChildrenReaped"])
        self.assertEqual(kernel.signals, [signal.SIGTERM, signal.SIGKILL])
        self.assertEqual(clock(), 9_000_000_000)

    def test_global_remaining_bound_is_stricter_than_full_grace(self):
        receipt, _, _, clock = self.execute("never-retires", final=4_500_000_000)
        self.assertFalse(receipt["allChildrenReaped"])
        self.assertEqual(clock(), 4_500_000_000)

    def test_post_spawn_pidfd_error_still_retires_and_reaps(self):
        receipt, kernel, _, _ = self.execute("spawn-pidfd-failure")
        self.assertTrue(receipt["allChildrenReaped"])
        self.assertTrue(any("pidfd acquisition" in error for error in receipt["errors"]))
        self.assertEqual(kernel.children, [])

    def test_journal_error_does_not_bypass_retirement(self):
        receipt, kernel, _, _ = self.execute("journal-failure", journal_error=True)
        self.assertTrue(receipt["allChildrenReaped"])
        self.assertIn("injected journal EIO", receipt["errors"])
        self.assertEqual(kernel.children, [])

    def test_enable_failure_never_claims_owning_wait(self):
        receipt, kernel, _, _ = self.execute("enable-failure")
        self.assertFalse(receipt["allChildrenReaped"])
        self.assertIsNone(kernel.tracer)

    def test_late_echild_still_fails_original_cleanup_bound(self):
        receipt, _, _, _ = self.execute("late-echild")
        self.assertTrue(receipt["allChildrenReaped"])
        self.assertTrue(any("after original" in error for error in receipt["errors"]))

    def test_expired_before_popen_creates_no_managed_child(self):
        receipt, kernel, _, _ = self.execute("expired-in-enable")
        self.assertIsNone(kernel.tracer)
        self.assertTrue(receipt["timedOut"])
        self.assertFalse(receipt["allChildrenReaped"])

    def test_stop_requested_before_popen_creates_no_managed_child(self):
        receipt, kernel, _, _ = self.execute("stopped-in-enable")
        self.assertIsNone(kernel.tracer)
        self.assertFalse(receipt["allChildrenReaped"])

    def test_unexpected_observer_exception_reaps_all_owned_children(self):
        receipt, kernel, _, _ = self.execute("observer-exception")
        self.assertTrue(receipt["allChildrenReaped"])
        self.assertEqual([row["pid"] for row in receipt["waits"]], [42, 43])
        self.assertEqual(kernel.children, [])
        self.assertTrue(any("unexpected observer exception" in error for error in receipt["errors"]))
        self.assertEqual(kernel.signals, [signal.SIGTERM, signal.SIGKILL])

    def test_exception_cannot_reset_an_earlier_cleanup_deadline(self):
        receipt, _, _, clock = self.execute("never-retires-observer-exception", journal_error=True)
        self.assertFalse(receipt["allChildrenReaped"])
        self.assertEqual(clock(), 5_000_000_000)

    def child_boundary(self, *, expired=False, parent=42, stop=False, maps=False, version=False):
        expected = {"bootId": "synthetic-boot", "python": {"path": "/SYNTHETIC/python"}, "libcVersion": "2.39", "mappedImages": ["original"], "monotonicNs": "0"}
        observed = {**expected, "libcVersion": "2.40" if version else "2.39", "mappedImages": ["foreign"] if maps else ["original"], "monotonicNs": "1"}
        with tempfile.TemporaryDirectory(prefix="scss-fake-exec-") as directory:
            config = {"strace": "/SYNTHETIC/strace", "expectedImages": [], "expectedIdentity": expected,
                      "bootId": "synthetic-boot", "operationDeadlineNs": "1000000000000", "globalFinalDeadlineNs": "2000000000000",
                      "childBirth": str(Path(directory) / "birth.json"), "stopFile": str(Path(directory) / "stop.json"),
                      "trace": str(Path(directory) / "trace"), "executable": "NEVER_EXECUTED", "argv": ["literal"], "environment": {"LANG": "C", "CUSTOM": "exact"}}
            file = Path(directory) / "config.json"
            file.write_text(json.dumps(config))
            if stop:
                Path(config["stopFile"]).touch()

            def fake_prctl(option, value):
                if option == 2:
                    ctypes.cast(value, ctypes.POINTER(ctypes.c_int)).contents.value = signal.SIGKILL

            with patch.object(subject, "prctl", side_effect=fake_prctl), patch.object(subject.os, "getppid", return_value=parent), \
                 patch.object(subject.os, "_exit", side_effect=RuntimeError("parent-race-refusal")), \
                 patch.object(subject.os, "stat", return_value=SimpleNamespace(st_mode=0o100755)), \
                 patch.object(subject.os, "getxattr", side_effect=OSError(errno.ENODATA, "no capabilities"), create=True), \
                 patch.object(subject, "task", return_value=({"identity": {"pid": 99, "starttime": 1}}, [])), \
                 patch.object(subject, "identity", return_value=observed), patch.object(subject.signal, "signal") as restored, \
                 patch.object(subject.time, "monotonic_ns", return_value=1_000_000_000_001 if expired else 0), \
                 patch.object(subject.os, "execve") as executed:
                if expired or parent != 42 or stop or maps or version:
                    with self.assertRaises(RuntimeError):
                        subject.child_exec(str(file), 42)
                    executed.assert_not_called()
                else:
                    subject.child_exec(str(file), 42)
                    executed.assert_called_once()
                    executable, argv, environment = executed.call_args.args
                    self.assertEqual(executable, config["strace"])
                    self.assertIn("--kill-on-exit", argv)
                    self.assertIn("--interruptible=2", argv)
                    self.assertEqual(argv[-3:], ["--", "NEVER_EXECUTED", "literal"])
                    self.assertEqual(environment, config["environment"])
                    self.assertIn(unittest.mock.call(signal.SIGPIPE, signal.SIG_DFL), restored.call_args_list)

    def test_preexec_preserves_exact_env_and_supported_tracer_policy(self):
        self.child_boundary()

    def test_expired_child_boundary_cannot_exec(self):
        self.child_boundary(expired=True)

    def test_parent_death_race_cannot_exec(self):
        self.child_boundary(parent=1)

    def test_prior_stop_marker_cannot_exec(self):
        self.child_boundary(stop=True)

    def test_unexpected_actual_mapped_image_cannot_exec(self):
        self.child_boundary(maps=True)

    def test_changed_actual_libc_version_cannot_exec(self):
        self.child_boundary(version=True)


if __name__ == "__main__":
    unittest.main()
