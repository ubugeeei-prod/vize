#!/usr/bin/env python3
"""Signed Ubuntu GDB in a private extracted tool prefix; never install packages."""
from pathlib import Path
import hashlib, json, os, re, shutil, subprocess, sys

PACKAGE = re.compile(r"^[a-z0-9][a-z0-9+.-]*(?::[a-z0-9]+)?$")

EXTERNAL_DATA_LINKS = {
    'usr/lib/python3.12/sitecustomize.py': ('libpython3.12-minimal', '3.12.3-1ubuntu0.18', 'd79b8b27a0c92f47658ee72dd5c120063dba237c7d2e54c3748496ec867b17db', '/etc/python3.12/sitecustomize.py'),
    'usr/share/zoneinfo/localtime': ('tzdata', '2026f-0ubuntu0.24.04.1', '9e6592d18ebbe2ac04f931089bb1d01836fc9702eb2514e3ad4a65eac5b50ca3', '/etc/localtime'),
}

def allowed_external_link(relative, target, packages):
    expected = EXTERNAL_DATA_LINKS.get(relative)
    return bool(expected and target == expected[3] and packages.get(expected[0], {}).get('version') == expected[1] and packages.get(expected[0], {}).get('sha256') == expected[2])

def plan(text, before):
    pins = {}
    for line in text.splitlines():
        if line.startswith(('Remv ', 'Purg ')):
            raise ValueError('Package removal is forbidden: ' + line)
        if line.startswith(('Inst ', 'Conf ')):
            match = re.match(r'^(Inst|Conf) (\S+)(?: \[[^\]]+\])? \((\S+)', line)
            if not match or not PACKAGE.fullmatch(match[2]):
                raise ValueError('Unparsed package action: ' + line)
            name, version = match[2].split(':')[0], match[3]
            if name in before:
                raise ValueError('Any action on an existing package is forbidden: ' + line)
            if match[1] == 'Inst':
                if name in pins and pins[name] != version:
                    raise ValueError('Conflicting package versions')
                pins[name] = version
            elif pins.get(name) != version:
                raise ValueError('Unplanned package configuration: ' + line)
    if 'gdb' not in pins:
        raise ValueError('A new GDB package must be in the exact plan')
    return pins

def self_test():
    good = 'Inst libnew (1.2 Ubuntu:24.04/noble [amd64])\nInst gdb (15.0 Ubuntu:24.04/noble [amd64])\nConf libnew (1.2 Ubuntu:24.04/noble [amd64])\nConf gdb (15.0 Ubuntu:24.04/noble [amd64])\n'
    assert plan(good, {'libc6': ('2.39', 'ii ')}) == {'libnew': '1.2', 'gdb': '15.0'}
    for bad in [good + 'Remv libc6 [2.39]\n', good + 'Purg old [1]\n', good + 'Inst libc6 (2.40 Ubuntu [amd64])\n', good + 'Conf libc6 (2.39 Ubuntu [amd64])\n', good + 'Inst libbad invalid\n', good + 'Conf other (1 Ubuntu [amd64])\n']:
        try:
            plan(bad, {'libc6': ('2.39', 'ii ')})
        except ValueError:
            pass
        else:
            raise AssertionError('Unsafe apt plan accepted')
    exact = {row[0]: {'version': row[1], 'sha256': row[2]} for row in EXTERNAL_DATA_LINKS.values()}
    assert all(allowed_external_link(name, row[3], exact) for name, row in EXTERNAL_DATA_LINKS.items())
    relative, row = next(iter(EXTERNAL_DATA_LINKS.items()))
    assert not allowed_external_link('other/sitecustomize.py', row[3], exact)
    assert not allowed_external_link(relative, '/etc/other', exact)
    assert not allowed_external_link(relative, row[3], {row[0]: {'version': row[1], 'sha256': '0' * 64}})
    assert not allowed_external_link(relative, row[3], {row[0]: {'version': 'different', 'sha256': row[2]}})
    print('7 apt-plan controls and 6 exact signed-link controls pass; no apt/native invocation')

if sys.argv[1:] == ['--self-test']:
    self_test()
    raise SystemExit(0)
assert not sys.argv[1:]
root = Path(__file__).resolve().parent / 'gdb-prerequisite'
root.mkdir(mode=0o755, exist_ok=False)
sudo = [] if os.geteuid() == 0 else ['sudo', '-n']
apt_env = dict(os.environ, LC_ALL='C')  # Only package-tool subprocesses; never exported to source work.

def call(label, argv, privileged=False):
    command = [*sudo, *argv] if privileged else argv
    (root / (label + '.argv.json')).write_text(json.dumps(command) + '\n')
    result = subprocess.run(command, env=apt_env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    (root / (label + '.raw.log')).write_text(result.stdout)
    (root / (label + '.exit.json')).write_text(json.dumps({'returncode': result.returncode}) + '\n')
    if result.returncode:
        raise RuntimeError(label + ' failed; no fallback or retry')
    return result.stdout

def snapshot(label):
    text = call(label, ['dpkg-query', '-W', '-f=${binary:Package}\t${Version}\t${db:Status-Abbrev}\n'])
    rows = {}
    for line in text.splitlines():
        name, version, status = line.split('\t')
        rows[name] = (version, status)
    return rows

os_release = Path('/etc/os-release').read_text()
(root / 'os-release.txt').write_text(os_release)
assert re.search(r'^ID=ubuntu$', os_release, re.M) and re.search(r'^VERSION_ID="24\.04"$', os_release, re.M)
assert call('architecture', ['dpkg', '--print-architecture']).strip() == 'amd64'
keyring = Path('/usr/share/keyrings/ubuntu-archive-keyring.gpg')
assert keyring.is_file()
shutil.copyfile(keyring, root / keyring.name)
(root / 'archive-keyring.sha256').write_text(hashlib.sha256(keyring.read_bytes()).hexdigest() + '\n')
call('archive-keyring-owner', ['dpkg-query', '-S', str(keyring)])
sources = [Path('/etc/apt/sources.list'), *Path('/etc/apt/sources.list.d').glob('*.list'), *Path('/etc/apt/sources.list.d').glob('*.sources')]
(root / 'host-apt-sources.json').write_text(json.dumps({str(file): file.read_text() for file in sources if file.is_file()}, indent=2) + '\n')
before = snapshot('dpkg-before')
existing = {name.split(':')[0] for name in before}
# The private resolver has an empty status database; host packages are never actions.
source_list = root / 'official-ubuntu.list'
source_list.write_text('deb [arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble main universe\ndeb [arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble-updates main universe\ndeb [arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://security.ubuntu.com/ubuntu noble-security main universe\n')
for directory in ['lists', 'archives']:
    (root / directory).mkdir(mode=0o755)
private_status = root / 'empty-private-dpkg-status'
private_status.write_text('')
preferences = root / 'empty-private-preferences'
preferences.write_text('')
options = ['-o', 'Dir::State::status=' + str(private_status), '-o', 'Dir::Etc::preferences=' + str(preferences), '-o', 'Dir::Etc::preferencesparts=-', '-o', 'Dir::Etc::sourcelist=' + str(source_list), '-o', 'Dir::Etc::sourceparts=-', '-o', 'Dir::State::lists=' + str(root / 'lists'), '-o', 'Dir::Cache::archives=' + str(root / 'archives'), '-o', 'APT::Get::List-Cleanup=false', '-o', 'Acquire::AllowInsecureRepositories=false', '-o', 'Acquire::AllowDowngradeToInsecureRepositories=false', '-o', 'APT::Get::AllowUnauthenticated=false', '-o', 'Acquire::Check-Valid-Until=true']
call('signed-metadata-update', ['apt-get', *options, '-o', 'Debug::Acquire::gpgv=true', 'update'], True)
policy = call('gdb-candidate-policy', ['apt-cache', *options, 'policy', 'gdb'])
match = re.search(r'^  Candidate: (\S+)$', policy, re.M)
assert match and match[1] != '(none)'
flags = ['--no-install-recommends', '--no-remove', '--no-upgrade']
first = call('initial-simulated-plan', ['apt-get', *options, '--simulate', *flags, 'install', 'gdb=' + match[1]], True)
print('First signed candidate private download-only dependency plan (no host package actions):\n' + first, flush=True)
pins = plan(first, set())
exact = [name + '=' + version for name, version in sorted(pins.items())]
assert plan(call('exact-simulated-plan', ['apt-get', *options, '--simulate', *flags, 'install', *exact], True), set()) == pins
metadata = {}
for name, version in sorted(pins.items()):
    raw = call('metadata-' + name, ['apt-cache', *options, 'show', name + '=' + version])
    records = []
    for paragraph in raw.strip().split('\n\n'):
        fields = dict(line.split(': ', 1) for line in paragraph.splitlines() if ': ' in line and not line.startswith(' '))
        if fields.get('Package') == name and fields.get('Version') == version and fields.get('Architecture') in ['amd64', 'all']:
            records.append(fields)
    assert records and len({(row['SHA256'], row['Filename'], row['Size']) for row in records}) == 1
    metadata[name] = records[0]
(root / 'exact-signed-package-metadata.json').write_text(json.dumps(metadata, indent=2) + '\n')
assert snapshot('dpkg-before-download') == before
call('download-only-exact-new-packages', ['apt-get', *options, '--yes', '--download-only', *flags, 'install', *exact], True)
verified = {}
for deb in (root / 'archives').glob('*.deb'):
    fields = dict(line.split(': ', 1) for line in call('deb-fields-' + deb.name, ['dpkg-deb', '-f', str(deb), 'Package', 'Version', 'Architecture']).splitlines())
    name = fields['Package']
    assert name in pins and fields['Version'] == pins[name] and fields['Architecture'] in ['amd64', 'all']
    digest = hashlib.sha256()
    with deb.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    assert digest.hexdigest() == metadata[name]['SHA256'] and deb.stat().st_size == int(metadata[name]['Size'])
    assert name not in verified
    verified[name] = {'path': str(deb), 'version': fields['Version'], 'sha256': digest.hexdigest(), 'bytes': deb.stat().st_size}
assert set(verified) == set(pins)
(root / 'verified-deb-packages.json').write_text(json.dumps(verified, indent=2) + '\n')
assert snapshot('host-dpkg-after-download') == before
assert plan(call('final-private-simulated-plan', ['apt-get', *options, '--simulate', *flags, 'install', *exact], True), set()) == pins
prefix = root / 'private-tool-prefix'
prefix.mkdir(mode=0o755)
# Extraction only: no dpkg install/configure, maintainer scripts, host package
# actions, linker cache update, alternatives update, or exported library variables.
for name, row in sorted(verified.items()):
    call('extract-private-' + name, ['dpkg-deb', '--extract', row['path'], str(prefix)])
assert snapshot('host-dpkg-after-private-extraction') == before
loader = prefix / 'usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2'
gdb = prefix / 'usr/bin/gdb'
for binary in [loader, gdb]:
    assert binary.is_file() and binary.resolve().is_relative_to(prefix)
    with binary.open('rb') as stream:
        header = stream.read(20)
    assert header[:6] == b'\x7fELF\x02\x01' and header[18:20] == b'\x3e\x00'
# --library-path affects this loader invocation only. No LD_LIBRARY_PATH,
# PYTHONHOME, environment export, inferior argv or stack setting is introduced.
libraries = ':'.join(str(prefix / part) for part in ['usr/lib/x86_64-linux-gnu', 'lib/x86_64-linux-gnu', 'usr/lib', 'lib'])
command = [str(loader), '--library-path', libraries, str(gdb), '--data-directory=' + str(prefix / 'usr/share/gdb')]
call('private-gdb-version', [*command, '--version'])
call('private-gdb-python-signal-prerequisite', [*command, '--batch', '--nx', '-ex', 'python import gdb, hashlib, json; print("GDB_PYTHON_AVAILABLE")', '-ex', 'catch signal SIGSEGV SIGABRT'])
assert snapshot('host-dpkg-after-private-gdb-check') == before
files = []
external = {}
external_snapshots = root / 'readonly-host-data'
external_snapshots.mkdir()
for file in sorted(prefix.rglob('*')):
    if file.is_symlink():
        relative, target = str(file.relative_to(prefix)), os.readlink(file)
        if os.path.isabs(target) or not file.resolve().is_relative_to(prefix):
            assert allowed_external_link(relative, target, verified), 'Unregistered escaping tool symlink'
            actual = Path(target).resolve(strict=True)
            assert actual.is_file() and actual.stat().st_size < 1024 * 1024
            data = actual.read_bytes()
            package = EXTERNAL_DATA_LINKS[relative][0]
            (external_snapshots / package).write_bytes(data)
            external[relative] = {'target': target, 'resolved': str(actual), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest(), 'signed_owner': package, 'owner_version': verified[package]['version'], 'owner_deb_sha256': verified[package]['sha256']}
        files.append({'relative': relative, 'kind': 'symlink', 'target': target})
    elif file.is_file():
        digest = hashlib.sha256()
        with file.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(chunk)
        files.append({'relative': str(file.relative_to(prefix)), 'kind': 'file', 'bytes': file.stat().st_size, 'sha256': digest.hexdigest()})
assert set(external) == set(EXTERNAL_DATA_LINKS)
(root / 'private-gdb-command.json').write_text(json.dumps({'argv': command, 'prefix': str(prefix), 'files': files, 'readonly_host_dependencies': external}, indent=2) + '\n')
(root / 'private-prefix.verdict.json').write_text(json.dumps({'hostPackageEntries': len(before), 'hostDpkgUnchanged': True, 'hostInstallOrUpgradeCommands': 0, 'privateDownloadPins': pins, 'signedDebsVerified': verified, 'actualPrivateGdbArgv': command, 'readonlyHostDependencies': external, 'closedPrefixClaim': False, 'sourceOrInferiorExecutions': 0}, indent=2) + '\n')
call('evidence-cache-ownership', ['chown', '-R', f'{os.getuid()}:{os.getgid()}', str(root)], True)
print('Signed private GDB prefix ready; host packages unchanged; source/inferior executions0')
