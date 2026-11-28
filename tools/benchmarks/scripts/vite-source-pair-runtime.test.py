from pathlib import Path
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
import unittest
from vite_source_pair_runtime import parse_usage


class ResourceFields(unittest.TestCase):
    def test_gnu_kib_and_cpu_units(self):
        text = ' User time (seconds): 1.25\n System time (seconds): 0.75\n Maximum resident set size (kbytes): 2048\n'
        self.assertEqual(parse_usage(text), {'cpuSeconds': 2.0, 'rssBytes': 2 * 1024 * 1024})

    def test_missing_or_different_rss_units_are_not_accepted(self):
        with self.assertRaises(ValueError):
            parse_usage('User time (seconds): 1\nSystem time (seconds): 0\nMaximum resident set size (bytes): 2048\n')
        with self.assertRaises(ValueError):
            parse_usage('User time (seconds): NaN\nSystem time (seconds): 0\nMaximum resident set size (kbytes): 1\n')


class OwnGroupCleanup(unittest.TestCase):
    def test_external_stop_reaps_only_its_child_group_and_clears_batch(self):
        module = str(Path(__file__).resolve().parent)
        worker = '''
import json,os,subprocess,sys,time
from pathlib import Path
sys.path.insert(0,sys.argv[1])
from vite_source_pair_runtime import Runtime
root=Path(sys.argv[2]);runtime=Runtime(root/'receipts',minutes=1)
child=[sys.executable,'-c','import json,os,subprocess,sys,time;from pathlib import Path;p=subprocess.Popen(["sleep","10"]);Path(sys.argv[1]).write_text(json.dumps({"pid":os.getpid(),"grandchild":p.pid,"group":os.getpgrp(),"batch":os.environ.get("BATCH"),"override":os.environ.get("NAPI_RS_NATIVE_LIBRARY_PATH"),"wasi":os.environ.get("NAPI_RS_FORCE_WASI"),"dump":os.environ.get("DUMP")}));time.sleep(10)',str(root/'pids.json')]
runtime.run(child,root,'signal-control',measured=False)
'''
        for caught in [signal.SIGTERM, signal.SIGHUP]:
            with self.subTest(signal=caught), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                pids = None
                controller = subprocess.Popen([sys.executable, '-c', worker, module, directory],
                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, start_new_session=True,
                    env={**os.environ, 'BATCH': '127', 'NAPI_RS_NATIVE_LIBRARY_PATH': '/not-the-source-image.node', 'NAPI_RS_FORCE_WASI': 'true', 'DUMP': '/not-the-fixture-dump'})
                try:
                    until = time.monotonic() + 4
                    while time.monotonic() < until and not (root / 'pids.json').exists():
                        self.assertIsNone(controller.poll())
                        time.sleep(.01)
                    pids = json.loads((root / 'pids.json').read_text())
                    self.assertIsNone(pids['batch'])
                    self.assertIsNone(pids['override'])
                    self.assertIsNone(pids['wasi'])
                    self.assertIsNone(pids['dump'])
                    self.assertEqual(pids['pid'], pids['group'])
                    self.assertEqual(os.getpgid(pids['grandchild']), pids['group'])
                    controller.send_signal(caught)
                    stdout, stderr = controller.communicate(timeout=5)
                    self.assertEqual(controller.returncode, 128 + caught, (stdout, stderr))
                    row = json.loads((root / 'receipts/signal-control.process.json').read_text())
                    self.assertTrue(row['allOwnChildrenExited'])
                    self.assertEqual(row['ownedGroup'], pids['group'])
                    result = subprocess.run(['ps', '-axo', 'pid=,pgid=,stat='], capture_output=True, text=True, check=True)
                    self.assertFalse(any(len(p) == 3 and int(p[1]) == pids['group'] and not p[2].startswith('Z')
                        for p in (line.split() for line in result.stdout.splitlines())))
                finally:
                    if controller.poll() is None:
                        controller.kill()
                        controller.wait()
                    if pids:
                        try:
                            os.killpg(pids['group'], signal.SIGKILL)
                        except ProcessLookupError:
                            pass


if __name__ == '__main__':
    unittest.main()
