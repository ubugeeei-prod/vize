import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import zipfile

source, archive_path, output = map(Path, sys.argv[1:])
output.mkdir(parents=True, exist_ok=True)
expected_source = 'fc7f17d3ea0d3c49ae23f7f01b95cc8639568951'
expected_tree = '91bd4dd0fc81d545839a2498859b073427c2c819'
digest = lambda b: hashlib.sha256(b).hexdigest()
git = lambda *args: subprocess.check_output(['git', '--no-replace-objects', *args], cwd=source, text=True).strip()
assert git('rev-parse', 'HEAD') == expected_source
assert git('rev-parse', 'HEAD^{tree}') == expected_tree
subprocess.run(['git', 'diff', '--exit-code'], cwd=source, check=True)
raw_zip = archive_path.read_bytes()
assert digest(raw_zip) == '7b1cf8fa5ed66cd5bee88297a08eaea934b004c851025dada367d503615a2b8d'
with zipfile.ZipFile(io.BytesIO(raw_zip)) as z:
    assert z.namelist() == ['source-cli.tar.gz']
    archive = z.read('source-cli.tar.gz')
assert digest(archive) == '589aece248d95b9fec3da4964e73f96797df028e4378e8d420937b0cce0a33a5'
with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as t:
    expected_members = ['target/ci/vize', 'target/ci/vize.differential-build.json', 'target/ci/examples/cli_build_result_oracle', 'source-cli.json']
    assert t.getnames() == expected_members
    assert all(m.isfile() for m in t.getmembers())
    envelope_bytes = t.extractfile('source-cli.json').read()
    assert digest(envelope_bytes) == '69cbe54434f86f676454d4f06342e7c39d347e18c8e9e08d54c999a4e16772aa'
    envelope = json.loads(envelope_bytes)
    assert envelope['identity']['sourceRevision'] == expected_source
    assert envelope['identity']['sourceTree'] == expected_tree
    assert envelope['identity']['runId'] == '46204972986'
    assert envelope['identity']['runAttempt'] == '1'
    assert envelope['identity']['platform'] == 'linux'
    assert envelope['identity']['arch'] == 'x64'
    assert envelope['recipe'] == 'cargo build --profile ci -p vize'
    assert [m['path'] for m in envelope['members']] == expected_members[:-1]
    for member in envelope['members']:
        body = t.extractfile(member['path']).read()
        assert len(body) == member['bytes']
        assert digest(body) == member['sha256']
        assert t.getmember(member['path']).mode == member['mode']
        # Only the historical server and original build receipt are installed.
        if member['path'] != 'target/ci/examples/cli_build_result_oracle':
            target = output / Path(member['path']).name
            target.write_bytes(body)
            target.chmod(member['mode'])
    (output / 'original-producer-envelope.json').write_bytes(envelope_bytes)
    receipt = json.loads(t.extractfile('target/ci/vize.differential-build.json').read())
    assert receipt['sourceRevision'] == expected_source
    assert receipt['binarySha256'] == 'c39404cf49792f3b54f31dda9e0370f42ba200fa56c635b70223f3259c92264e'
    assert receipt['recipe'] == 'cargo build --profile ci -p vize'
    assert receipt['cliVersion'] == 'vize 0.474.0-dev'
(output / 'artifact-verification.json').write_text(json.dumps({
    'artifactId': 15286784017,
    'originalRunId': '46204972986',
    'originalAttempt': '1',
    'zipSha256': digest(raw_zip),
    'tarSha256': digest(archive),
    'envelopeSha256': digest(envelope_bytes),
    'sourceRevision': expected_source,
    'sourceTree': expected_tree,
    'newProducerBuild': False,
    'observerRunId': os.environ.get('GITHUB_RUN_ID'),
    'observerRunAttempt': os.environ.get('GITHUB_RUN_ATTEMPT'),
}, indent=2) + '\n')
print('Original artifact envelope and every compiled member authenticated; no image executed.')
