import hashlib
import io
import json
import subprocess
import sys
import zipfile
from pathlib import Path

run, prefix, directory = sys.argv[1:]
assert run.isdigit()
base = 'repos/ubugeeei-prod/vize'
def api(endpoint):
    return subprocess.run(['gh', 'api', base + endpoint], capture_output=True, check=True).stdout

root = Path(directory)
root.mkdir(parents=True, exist_ok=True)
metadata = json.loads(api(f'/actions/runs/{run}/artifacts?per_page=100'))
assert metadata['total_count'] <= 100, 'Pagination required; refusing incomplete inventory'
selected = [a for a in metadata['artifacts'] if a['name'].startswith(prefix)]
assert selected, 'No matching evidence has been published yet'
receipt = []
for artifact in selected:
    assert not artifact['expired']
    archive = root / (artifact['name'] + '.zip')
    data = archive.read_bytes() if archive.exists() else api(f'/actions/artifacts/{artifact["id"]}/zip')
    digest = 'sha256:' + hashlib.sha256(data).hexdigest()
    assert digest == artifact['digest'] and len(data) == artifact['size_in_bytes']
    if not archive.exists():
        archive.write_bytes(data)
    files = []
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        assert z.testzip() is None
        names = set()
        for item in z.infolist():
            path = Path(item.filename)
            assert not path.is_absolute() and '..' not in path.parts and item.filename not in names
            names.add(item.filename)
            if item.is_dir():
                continue
            assert (item.external_attr >> 16) & 0o170000 != 0o120000, 'Archive link refused'
            body = z.read(item)
            assert len(body) == item.file_size
            files.append({'name': item.filename, 'bytes': len(body), 'sha256': hashlib.sha256(body).hexdigest()})
    receipt.append({'id': artifact['id'], 'name': artifact['name'], 'digest': digest, 'zipCrcVerified': True, 'storage': 'verified zip only', 'files': files})
output = root / ('download-' + prefix + '-receipt.json')
output.write_text(json.dumps({'run': int(run), 'artifacts': receipt}, indent=2) + '\n')
print(json.dumps({'run': int(run), 'receipt': str(output), 'artifacts': [{'id': a['id'], 'name': a['name'], 'files': [f['name'] for f in a['files']]} for a in receipt]}))
