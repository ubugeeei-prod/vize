#!/usr/bin/env python3
"""One signed Ubuntu 24.04 GDB prerequisite; never upgrade existing packages."""
from pathlib import Path
import hashlib, json, os, re, shutil, subprocess, sys

PACKAGE = re.compile(r"^[a-z0-9][a-z0-9+.-]*(?::[a-z0-9]+)?$")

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
    print('7 guarded apt-plan positive/negative controls passed; no apt/native invocation')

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
assert 'gdb' not in existing, 'Unexpected existing GDB package; refuse a replacement or upgrade'
source_list = root / 'official-ubuntu.list'
source_list.write_text('deb [arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble main universe\ndeb [arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://archive.ubuntu.com/ubuntu noble-updates main universe\ndeb [arch=amd64 signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg] https://security.ubuntu.com/ubuntu noble-security main universe\n')
for directory in ['lists', 'archives']:
    (root / directory).mkdir(mode=0o755)
# Constrain the solver before its first plan. The independent parser still
# rejects every actual action on any old package, including equal-version actions.
preferences = root / 'existing-versions.pref'
preferences.write_text(''.join(
    f'Package: {name}\nPin: version {version}\nPin-Priority: 1001\n\n'
    for name, (version, status) in sorted(before.items()) if status == 'ii '
))
options = ['-o', 'Dir::Etc::preferences=' + str(preferences), '-o', 'Dir::Etc::preferencesparts=-', '-o', 'Dir::Etc::sourcelist=' + str(source_list), '-o', 'Dir::Etc::sourceparts=-', '-o', 'Dir::State::lists=' + str(root / 'lists'), '-o', 'Dir::Cache::archives=' + str(root / 'archives'), '-o', 'APT::Get::List-Cleanup=false', '-o', 'Acquire::AllowInsecureRepositories=false', '-o', 'Acquire::AllowDowngradeToInsecureRepositories=false', '-o', 'APT::Get::AllowUnauthenticated=false', '-o', 'Acquire::Check-Valid-Until=true']
call('signed-metadata-update', ['apt-get', *options, '-o', 'Debug::Acquire::gpgv=true', 'update'], True)
policy = call('gdb-candidate-policy', ['apt-cache', *options, 'policy', 'gdb'])
match = re.search(r'^  Candidate: (\S+)$', policy, re.M)
assert match and match[1] != '(none)'
flags = ['--no-install-recommends', '--no-remove', '--no-upgrade']
first = call('initial-simulated-plan', ['apt-get', *options, '--simulate', *flags, 'install', 'gdb=' + match[1]], True)
print('First signed candidate simulated plan under exact installed-version constraints:\n' + first, flush=True)
pins = plan(first, existing)
exact = [name + '=' + version for name, version in sorted(pins.items())]
assert plan(call('exact-simulated-plan', ['apt-get', *options, '--simulate', *flags, 'install', *exact], True), existing) == pins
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
    assert name in pins and name not in existing and fields['Version'] == pins[name] and fields['Architecture'] in ['amd64', 'all']
    digest = hashlib.sha256()
    with deb.open('rb') as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(chunk)
    assert digest.hexdigest() == metadata[name]['SHA256'] and deb.stat().st_size == int(metadata[name]['Size'])
    assert name not in verified
    verified[name] = {'path': str(deb), 'version': fields['Version'], 'sha256': digest.hexdigest(), 'bytes': deb.stat().st_size}
assert set(verified) == set(pins)
(root / 'verified-deb-packages.json').write_text(json.dumps(verified, indent=2) + '\n')
assert snapshot('dpkg-immediately-before-install') == before
assert plan(call('final-simulated-plan', ['apt-get', *options, '--simulate', *flags, 'install', *exact], True), existing) == pins
call('install-exact-verified-new-packages', ['apt-get', *options, '--yes', '--no-download', *flags, 'install', *exact], True)
after = snapshot('dpkg-after')
assert all(after.get(name) == value for name, value in before.items()), 'Existing package version/status changed; source work remains forbidden'
new_entries = {name: value for name, value in after.items() if name not in before}
assert all(status == 'ii ' for version, status in new_entries.values()), 'Unexpected partial new package status'
added = {name.split(':')[0]: version for name, (version, status) in new_entries.items()}
assert len(added) == len(new_entries) and added == pins, 'Actual new packages differ from the signed simulated plan'
assert Path('/usr/bin/gdb').is_file()
call('installed-gdb-owner', ['dpkg-query', '-S', '/usr/bin/gdb'])
call('installed-gdb-version', ['/usr/bin/gdb', '--version'])
(root / 'new-packages-only.verdict.json').write_text(json.dumps({'existingPackageEntries': len(before), 'existingEntriesUnchanged': True, 'newPackagesExact': added, 'signedDebsVerified': verified, 'gdbSha256': hashlib.sha256(Path('/usr/bin/gdb').read_bytes()).hexdigest(), 'sourceOrInferiorExecutions': 0}, indent=2) + '\n')
call('evidence-cache-ownership', ['chown', '-R', f'{os.getuid()}:{os.getgid()}', str(root)], True)
print('Signed official Ubuntu GDB and only new missing dependencies installed; no existing package changed')
