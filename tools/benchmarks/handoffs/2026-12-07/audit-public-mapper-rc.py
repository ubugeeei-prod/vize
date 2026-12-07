import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile

archive = Path(sys.argv[1])
version = sys.argv[2]
with zipfile.ZipFile(archive) as z:
    names = z.namelist()
    read = lambda suffix: z.read(next(n for n in names if n.endswith('/' + suffix)))
    receipt = json.loads(read('receipt.json'))
    assert receipt['version'] == version and receipt['platform'] == 'linux' and receipt['arch'] == 'x64'
    assert receipt['completeDiagnosticParity'] and len(receipt['records']) == 9
    assert hashlib.sha256(read('package-lock.json')).hexdigest() == receipt['packageLockSha256']
    assert hashlib.sha256(read('public-mapper-acceptance.ts')).hexdigest() == receipt['harnessSha256']
    lock = json.loads(read('package-lock.json'))
    for name, expected in {'vize': version, '@vizejs/native': version, 'vue': '3.6.0-beta.10', 'typescript': '7.1.1-rc', 'tsrs': '7.1.0-rc.1'}.items():
        row = lock['packages']['node_modules/' + name]
        assert row['version'] == expected and row['resolved'].startswith('https://registry.npmjs.org/')
        assert row['integrity'].startswith('sha512-')
    clean = read('src/App.vue').decode()
    broken_source = clean.replace('props.count * 2', 'props.count.toUpperCase()').replace('props.name.toUpperCase()', 'props.name.toFixed(2)')
    assert hashlib.sha256(clean.encode()).hexdigest() == receipt['inputCleanSha256']
    assert hashlib.sha256(broken_source.encode()).hexdigest() == receipt['inputBrokenSha256']
    expected_positions = []
    for token, code in [('toUpperCase', 2339), ('toFixed', 2551)]:
        prefix = broken_source[:broken_source.index(token)].split('\n')
        expected_positions.append({'line': len(prefix), 'column': len(prefix[-1]) + 1, 'code': code})
    keys, packets = set(), {}
    for row in receipt['records']:
        key = (row['stage'], row['variant'])
        assert key not in keys
        keys.add(key)
        assert row['status'] == (2 if row['stage'] == 'broken' else 0)
        label = f'{receipt["attempt"]}-{row["variant"]}-{row["stage"]}'
        out, err = read('logs/' + label + '.stdout').decode(), read('logs/' + label + '.stderr').decode()
        diagnostics = [{'file': m[0], 'line': int(m[1]), 'column': int(m[2]), 'code': int(m[3]), 'message': m[4]} for m in re.findall(r'^(.+?)\((\d+),(\d+)\): error TS(\d+): (.*)$', out, re.M)]
        assert diagnostics == row['diagnostics'] and err == row['stderr']
        if row['stage'] == 'broken':
            assert len(diagnostics) == 2 and {r['code'] for r in diagnostics} == {2339, 2551}
            assert all(r['file'].endswith('src/App.vue') for r in diagnostics)
            assert [{k: item[k] for k in ['line', 'column', 'code']} for item in diagnostics] == expected_positions
        else:
            assert out.strip() == '' and diagnostics == []
        packets['/'.join(key)] = {'stdout': out, 'stderr': err, 'diagnostics': diagnostics}
    assert len(keys) == 9
    assert keys == {(stage, variant) for stage in ['clean', 'broken', 'repaired'] for variant in ['typescript', 'tsrs-rc-default', 'tsrs-rc-fast']}
    for stage in ['clean', 'broken', 'repaired']:
        stage_packets = [p for k, p in packets.items() if k.startswith(stage + '/')]
        assert all(p == stage_packets[0] for p in stage_packets)

    broken = [p['diagnostics'] for k, p in packets.items() if k.startswith('broken/')]
    assert all(p == broken[0] for p in broken)
    proof = {'version': version, 'archiveSha256': hashlib.sha256(archive.read_bytes()).hexdigest(), 'harnessSha256': receipt['harnessSha256'], 'records': len(keys), 'packets': packets, 'allRawPacketsReparsed': True, 'publicLockIntegrityVerified': True}
    output = archive.with_name(archive.stem + '-independent-audit.json')
    output.write_text(json.dumps(proof, indent=2) + '\n')
    print(json.dumps({'version': version, 'records': len(keys), 'audit': str(output)}))
