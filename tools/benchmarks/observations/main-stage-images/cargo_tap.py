#!/usr/bin/env python3
"""Cargo-only byte tap. Never wraps rustc or any measured executable.

The real Cargo receives the exact collector argv and original PATH. Build stdout
is returned unchanged only after JSON-selected physical image retention. The
collector already waits for Cargo completion and cannot enter a native window
while this custody step runs. Native guest env/argv0 are untouched.
"""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import traceback
sys.dont_write_bytecode = True


def sha(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def invoke_cargo(executable, args, env, stdout, stderr):
    # Node spawnSync('cargo', args) supplies literal argv[0]='cargo'. Resolve
    # the original executable separately, preserving that argv[0] exactly.
    return subprocess.run(['cargo', *args], executable=executable, env=env, stdout=stdout, stderr=stderr)


def main():
    driver = Path(__file__).resolve().parent
    context = json.loads((driver / 'tap-context.json').read_text())
    out = Path(context['output'])
    out.mkdir(exist_ok=True)
    seq = len(list(out.glob('*.command.json')))
    stem = out / f'{seq:03d}'
    args = sys.argv[1:]
    env = dict(os.environ)
    env['PATH'] = context['originalPath']
    record = {'argv': ['cargo', *args], 'executable': context['realCargo'], 'collectorArgv': ['cargo', *args],
              'cwd': os.getcwd(), 'path': env['PATH'], 'source': context['source'],
              'RUSTFLAGS': env.get('RUSTFLAGS'),
              'SOURCE_DATE_EPOCH': env.get('SOURCE_DATE_EPOCH'),
              'CARGO_TERM_VERBOSE': env.get('CARGO_TERM_VERBOSE'),
              'status': None, 'copyBeforeStdoutForwarded': False, 'custodyError': None}
    code, stdout = 96, b''
    try:
        assert record['cwd'] == context['root']
        assert args in context['allowedArgv'], 'unexpected Cargo command'
        with Path(str(stem) + '.stdout').open('xb') as so, Path(str(stem) + '.stderr').open('xb') as se:
            child = invoke_cargo(context['realCargo'], args, env, so, se)
        code = child.returncode
        record['status'] = code
        stdout = Path(str(stem) + '.stdout').read_bytes()
        if args in [context['inventory']['formatterArgv'], context['inventory']['stageArgv']]:
            record['buildKind'] = 'stage' if args == context['inventory']['stageArgv'] else 'formatter'
            sys.path.insert(0, str(driver))
            from run import retain_artifacts
            record['artifacts'] = retain_artifacts(context, record['buildKind'], stdout,
                Path(str(stem) + '.stderr').read_bytes(), require_success=code == 0)
            record['copyBeforeStdoutForwarded'] = True
    except BaseException as exc:
        record['custodyError'] = f'{type(exc).__name__}: {exc}'
        Path(str(stem) + '.custody-error.txt').write_text(traceback.format_exc())
        code = 96
    finally:
        for suffix in ['stdout', 'stderr']:
            file = Path(str(stem) + '.' + suffix)
            if file.exists():
                record[suffix + 'Sha256'] = sha(file)
        Path(str(stem) + '.command.json').write_text(json.dumps(record, indent=2) + '\n')
        # Preserve the real child's complete bytes even on parse/copy failure.
        sys.stdout.buffer.write(stdout)
        stderr = Path(str(stem) + '.stderr')
        if stderr.exists():
            sys.stderr.buffer.write(stderr.read_bytes())
        if record['custodyError']:
            sys.stderr.write('\nCargo image custody failed: ' + record['custodyError'] + '\n')
    return code


if __name__ == '__main__':
    raise SystemExit(main())
