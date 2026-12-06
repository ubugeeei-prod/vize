import hashlib
import json
import os
from pathlib import Path
import subprocess

root = Path(os.environ['RUNNER_TEMP']) / 'linux-directory-metadata'
root.mkdir()
os.sched_setaffinity(0, {0})
def command(*args):
    return subprocess.check_output(args, text=True).strip()
def observe(path, label):
    info = path.stat()
    names = sorted(p.name for p in path.iterdir())
    return {'case': label, 'entries': len(names), 'stSize': info.st_size, 'stBlocks512': info.st_blocks, 'stBlockSize': info.st_blksize, 'namesSha256': hashlib.sha256('\n'.join(names).encode()).hexdigest(), 'fileSystem': command('stat', '-f', '--format=%T:%s', str(path))}

rows = []
for padding in [16, 256, 4096, 10000]:
    path = root / ('benchmark-' + str(padding))
    path.mkdir()
    for i in range(padding):
        (path / f'Pad{i:05}.ts').write_text('export type Pad = string;\n')
    (path / 'Host.vue').write_text('<template/>')
    (path / 'Peer.vue').write_text('<template/>')
    for i in range(8):
        (path / f'types{i}.ts').write_text(f'export interface P{i} {{ p{i}: string }}\n')
    rows.append(observe(path, 'benchmark-padding-' + str(padding)))
for width in [8, 128]:
    path = root / ('name-width-' + str(width))
    path.mkdir()
    for count in [16, 256, 4096, 10000]:
        for i in range(len(list(path.iterdir())), count):
            (path / (('p' * width) + f'{i:05}.ts')).write_text('')
        rows.append(observe(path, f'name-width-{width}-count-{count}'))
    for item in path.iterdir():
        item.unlink()
    rows.append(observe(path, f'name-width-{width}-after-removal'))

record = {'schema': 'vize.linuxDirectoryMetadata.v1', 'driver': os.environ['GITHUB_SHA'], 'run': os.environ['GITHUB_RUN_ID'], 'kernel': command('uname', '-a'), 'libc': command('getconf', 'GNU_LIBC_VERSION'), 'cpu': json.loads(command('lscpu', '--json')), 'rows': rows, 'scope': 'Filesystem facts only, not a timed source comparison. st_size is not a portable directory entry count. Names and deletion history vary deliberately. No product optimization is implemented here.'}
record['scriptSha256'] = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
(root / 'metadata.json').write_text(json.dumps(record, indent=2) + '\n')
print(json.dumps({'rows': rows, 'scope': record['scope']}))
