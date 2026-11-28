"""Process/resource custody for the isolated Linux source comparison."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import re
import signal
import subprocess
import time


def sha(file):
    return hashlib.sha256(Path(file).read_bytes()).hexdigest()


def tree(directory):
    directory = Path(directory)
    return {str(p.relative_to(directory)): sha(p) for p in sorted(directory.rglob('*')) if p.is_file()}


def utc():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def parse_usage(text):
    def value(label):
        match = re.search(r'^\s*' + re.escape(label) + r':\s*(\d+(?:\.\d+)?)\s*$', text, re.M)
        if match is None:
            raise ValueError('Missing GNU time field: ' + label)
        return float(match[1])
    return {'cpuSeconds': value('User time (seconds)') + value('System time (seconds)'),
            'rssBytes': int(value('Maximum resident set size (kbytes)')) * 1024}


class Runtime:
    def __init__(self, output, minutes=25):
        self.output = Path(output)
        self.output.mkdir()
        self.deadline = time.monotonic() + minutes * 60
        self.child = None
        self.rows = []
        self.signals = {signal.SIGTERM, signal.SIGHUP, signal.SIGINT}
        for caught in self.signals:
            signal.signal(caught, self.interrupt)

    def interrupt(self, caught, _frame):
        for item in self.signals:
            signal.signal(item, signal.SIG_IGN)
        # Unwind wait's internal lock before the finally block reaps children.
        raise SystemExit(128 + caught)

    @staticmethod
    def live_group(group):
        result = subprocess.run(['ps', '-axo', 'pid=,pgid=,stat='], capture_output=True, text=True, check=True)
        return any(len(p) == 3 and int(p[1]) == group and not p[2].startswith('Z')
                   for p in (line.split() for line in result.stdout.splitlines()))

    def stop(self, child):
        try:
            os.killpg(child.pid, signal.SIGTERM)
        except (ProcessLookupError, PermissionError):
            if self.live_group(child.pid):
                raise
            child.wait()
            return
        until = time.monotonic() + 3
        while time.monotonic() < until:
            child.poll()
            if not self.live_group(child.pid):
                child.wait()
                return
            time.sleep(.05)
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            if self.live_group(child.pid):
                raise
        child.wait()
        until = time.monotonic() + 1
        while time.monotonic() < until:
            if not self.live_group(child.pid):
                return
            time.sleep(.01)
        raise RuntimeError('Own child group still has live members after cleanup')

    def run(self, command, cwd, tag, extra=None, measured=True, observed=False):
        assert not (self.output / (tag + '.process.json')).exists(), 'never overwrite a sample'
        env = os.environ.copy()
        for key in ['NODE_OPTIONS', 'TIMINGS_FILE', 'BATCH', 'DEDUPE_WATCH', 'P1_REQUEST_RECEIPT', 'P1_OBSERVE_DEV', 'P1_DEV_VECTORS', 'DUMP', 'NAPI_RS_NATIVE_LIBRARY_PATH', 'NAPI_RS_FORCE_WASI']:
            env.pop(key, None)
        env.update({'COMPILER': 'vize', 'RAYON_NUM_THREADS': '16', 'LC_ALL': 'C'})
        env.update(extra or {})
        stdout_path, stderr_path = self.output / (tag + '.stdout.log'), self.output / (tag + '.stderr.log')
        usage_path = self.output / (tag + '.usage.txt')
        argv = ['/usr/bin/time', '-v', '-o', str(usage_path)] + command if measured else command
        row = {'tag': tag, 'command': command, 'observed': observed, 'startedUTC': utc(), 'batchEnvironment': None, 'effectivePrecompileBatchSize': 128, 'nativeEnvironment': {'NAPI_RS_NATIVE_LIBRARY_PATH': None, 'NAPI_RS_FORCE_WASI': None}}
        then = time.monotonic()
        assert then < self.deadline, 'benchmark budget exhausted'
        child = None
        try:
            with stdout_path.open('w') as out, stderr_path.open('w') as err:
                previous = signal.pthread_sigmask(signal.SIG_BLOCK, self.signals)
                try:
                    child = subprocess.Popen(argv, cwd=cwd, env=env, stdout=out, stderr=err,
                        start_new_session=True, preexec_fn=lambda: signal.pthread_sigmask(signal.SIG_SETMASK, previous))
                    self.child = child
                finally:
                    signal.pthread_sigmask(signal.SIG_SETMASK, previous)
                row['exitCode'] = child.wait(timeout=min(120, max(.1, self.deadline - time.monotonic())))
                row['wallMs'] = (time.monotonic() - then) * 1000
        finally:
            row['finishedUTC'] = utc()
            row['ownedGroup'] = child.pid if child else None
            row['allOwnChildrenExited'] = False
            try:
                if child is not None:
                    self.stop(child)
                self.child = None
                row['allOwnChildrenExited'] = True
            finally:
                self.rows.append(row)
                (self.output / (tag + '.process.json')).write_text(json.dumps(row, indent=2) + '\n')
        assert row.get('exitCode') == 0, (tag, row, stderr_path.read_text()[-2000:])
        if measured:
            row.update(parse_usage(usage_path.read_text()))
        return row, stdout_path.read_text()
