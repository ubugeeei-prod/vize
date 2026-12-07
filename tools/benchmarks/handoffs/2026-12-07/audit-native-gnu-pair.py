import collections
import hashlib
import json
import re
from pathlib import Path
import statistics
import subprocess
import sys
import zipfile

source_path = Path(sys.argv[1])
archive = zipfile.ZipFile(source_path) if source_path.is_file() else None
class ArchivePath:
    def __init__(self, name=''):
        self.name = name
    def __truediv__(self, name):
        return ArchivePath(self.name + name)
    def read_bytes(self):
        return archive.read(self.name)
    def read_text(self):
        return self.read_bytes().decode()
    def write_text(self, value):
        output = source_path.with_name(source_path.stem + '-' + self.name)
        output.write_text(value)
folder = ArchivePath() if archive else source_path
identity = json.loads((folder / 'identity.json').read_text())
assert identity['complete']
assert identity['cargoBuildRecipe']['profile']=='release'and identity['cargoBuildRecipe']['target']=='x86_64-unknown-linux-gnu'
assert identity['cargoBuildRecipe']['lto']=='fat'and identity['cargoBuildRecipe']['codegenUnits']==1
assert len(identity['glibcFloorProofs'])==2
assert {r['side']for r in identity['glibcFloorProofs']}=={'base','head'}
assert all(r['argv'][:4]==['cargo','zigbuild','--locked','--release'] for r in identity['buildCommands']if r['kind']=='build')
assert identity['base'] == '03b2e11bd547b14c7a75c51ad3cdf0cbb2c3af65'
assert identity['head'] == '1bdae18d5bf1a90e1c8e1395743765e11e45eb12'
sha = lambda data: hashlib.sha256(data).hexdigest()
assert sha((folder / 'directory-benchmark.rs').read_bytes()) == identity['harnessSha256']
assert sha((folder / 'command-rusage.c').read_bytes()) == identity['observerSourceSha256']
assert sha((folder / 'input-manifest.json').read_bytes()) == identity['inputManifestSha256']
manifest = json.loads((folder / 'input-manifest.json').read_text())
assert len({x['path'] for x in manifest}) == len(manifest)
assert sum(x['path'].startswith('lint-10000/') for x in manifest) == 10000
assert sum(x['path'].startswith('lint-1000/') for x in manifest) == 1000
assert len(identity['images']) == 4
assert len(identity['directoryMetadata']) == 8
for entry in identity['directoryMetadata']:
    assert entry['entryCount'] == entry['paddingEntries'] + 10
    assert entry['paddingFilenameBytes'] == (128 if entry['paddingEntries'] in [700, 1024, 2000] else 11)
    names = [x['path'].split('/')[-1] for x in manifest if x['path'].startswith(f"entries-{entry['paddingEntries']}/Pad")]
    assert len(names) == entry['paddingEntries'] and all(len(name.encode()) == entry['paddingFilenameBytes'] for name in names)

observer_controls = {name: json.loads((folder / f'control-{name}.json').read_text()) for name in ['cpu', 'sleep', 'memory']}
assert all(c['signal'] == 0 and c['exitCode'] == 0 for c in observer_controls.values())
assert observer_controls['cpu']['userCpuUs'] + observer_controls['cpu']['systemCpuUs'] >= 18000
assert observer_controls['sleep']['wallNs'] >= 18000000
assert observer_controls['sleep']['userCpuUs'] + observer_controls['sleep']['systemCpuUs'] < 7000
assert observer_controls['memory']['maxRssKiB'] >= 7000
targets = {}
repo = subprocess.check_output(['git','rev-parse','--show-toplevel'],text=True).strip()
for image in identity['images']:
    assert image['harnessAppendOnly']
    assert image['cargoArtifact']['profile']['opt_level'] == '3'
    assert not {'profiling', 'micro-profiling'} & set(image['cargoArtifact']['features'])
    targets[image['side']] = image['separateTargetDirectory']
assert targets['base'] != targets['head']
for kind in ['test', 'build']:
    assert len({image['sha256'] for image in identity['images'] if image['kind'] == kind}) == 2
for side in ['base', 'head']:
    source = subprocess.check_output(['git', '-C', repo, 'show', identity[side] + ':crates/vize_atelier_sfc/src/script/context/source_snapshot/directory_index.rs'])
    assert (folder / f'{side}-directory-index.rs').read_bytes() == source

all_rows, oracles, controls = [], {}, []
for pair in range(3):
    for side in (['base', 'head'] if pair % 2 == 0 else ['head', 'base']):
        raw = (folder / f'functions-{pair}-{side}.stdout').read_text()
        rows = [json.loads(line.split('DIRPAIR ', 1)[1]) for line in raw.splitlines() if 'DIRPAIR ' in line]
        assert len(rows) == 833
        assert rows == json.loads((folder / f'functions-{pair}-{side}.json').read_text())
        clock = [r for r in rows if r['kind'] == 'controls']
        assert len(clock) == 1
        c = clock[0]
        assert c['sleepCpuNs'] < int(c['sleepWallNs']) / 4
        assert int(c['sleepWallNs']) >= 50_000_000 and c['busyCpuNs'] > 10_000_000
        assert c['probedDirectorySizeBytes'] > 0
        controls.append(c)
        for row in rows:
            if row['kind'] == 'oracle':
                key = (row['entries'], row['case'])
                assert row['complete']
                assert key not in oracles or oracles[key] == row
                oracles[key] = row
            if row['kind'] != 'sample':
                continue
            assert row['iterations'] == 50 and 0 <= row['sample'] < 5
            assert row['correct'] == 50 * row.get('probes', 1)
            assert row['cpuNs'] > 0 and int(row['wallNs']) > 0
            all_rows.append({'pair': pair, 'side': side, **row})
assert len(all_rows) == 4800 and len(oracles) == 32
assert len({c['probedDirectorySizeBytes'] for c in controls}) == 1
assert all_rows == json.loads((folder / 'function-samples.json').read_text())

def cohort(row):
    return json.dumps({k: row[k] for k in ['operation', 'entries', 'request', 'probes', 'case'] if k in row}, sort_keys=True)
groups = collections.defaultdict(list)
for row in all_rows:
    groups[(cohort(row), row['pair'], row['side'])].append(row)
assert len(groups) == 160 * 3 * 2
function_pairs = []
for key in sorted({cohort(r) for r in all_rows}):
    for pair in range(3):
        medians = {}
        for side in ['base', 'head']:
            values = groups[(key, pair, side)]
            assert len(values) == 5 and {r['sample'] for r in values} == set(range(5))
            medians[side] = {metric: statistics.median(int(r[metric]) / r['iterations'] for r in values) for metric in ['cpuNs', 'wallNs']}
        function_pairs.append({'case': json.loads(key), 'pair': pair, 'base': medians['base'], 'head': medians['head'], 'cpuReductionPercent': (1 - medians['head']['cpuNs'] / medians['base']['cpuNs']) * 100})

cli = json.loads((folder / 'cli-samples.json').read_text())
assert len(cli) == 484 and sum(r['warmup'] for r in cli) == 44
packets, cli_summary, cli_pairs = {}, [], []
for row in cli:
    name = f'lint-{row["case"]}-{row["trial"]}-{row["side"]}'
    observation = json.loads((folder / (name + '.json')).read_text())
    assert observation == row['observation'] and observation['signal'] == 0
    out, err = [(folder / (name + suffix)).read_bytes() for suffix in ['.stdout', '.stderr']]
    assert sha(out) == row['stdoutSha256'] and sha(err) == row['stderrSha256']
    assert row['warmup'] == (row['trial'] < 2)
    assert observation['exitCode'] == 0
    if row['matchedFiles'] > 1:
        packet = json.loads(out)
        assert len(packet) == row['matchedFiles']
        assert len({r['file'] for r in packet}) == row['matchedFiles']
        assert sum(r['errorCount'] for r in packet) == 0
        assert sum(r['warningCount'] for r in packet) == row['matchedFiles'] * 3 + 2
        undefined = [(r, m) for r in packet for m in r['messages'] if m['ruleId'] == 'vue/no-undefined-refs']
        assert len(undefined) == 2
        assert {Path(r['file']).name for r, m in undefined} == {'Component00000.vue', f'Component{row["matchedFiles"] - 1:05}.vue'}
        assert all(m['severity'] == 1 and 'directoryProbeMissing' in m['message'] for r, m in undefined)
        assert b'directoryProbeMissing' in out and b'Component00000.vue' in out
        assert f'Component{row["matchedFiles"] - 1:05}.vue'.encode() in out
    elif row['case'].startswith('eight-type-imports-'):
        packet = json.loads(out)
        assert len(packet) == 1 and packet[0]['errorCount'] == 0
        assert Path(packet[0]['file']).name == 'Host.vue'
        undefined = [m for m in packet[0]['messages'] if m['ruleId'] == 'vue/no-undefined-refs']
        assert len(undefined) == 1 and undefined[0]['severity'] == 1 and 'directoryProbeMissing' in undefined[0]['message']
    else:
        packet = json.loads(out)
        assert len(packet) == 1 and packet[0]['errorCount'] == 0 and packet[0]['warningCount'] == 3
        assert sorted(m['ruleId'] for m in packet[0]['messages']) == ['script/define-props-destructuring', 'vue/mustache-interpolation-spacing', 'vue/mustache-interpolation-spacing']
    key = row['case']
    assert key not in packets or packets[key] == (out, err)
    packets[key] = (out, err)
assert len(packets) == 11
for case in sorted(packets):
    values = {}
    for side in ['base', 'head']:
        data = [r['observation'] for r in cli if r['case'] == case and r['side'] == side and not r['warmup']]
        assert len(data) == 20
        values[side] = {'cpuUs': statistics.median(r['userCpuUs'] + r['systemCpuUs'] for r in data), 'wallNs': statistics.median(r['wallNs'] for r in data), 'maxRssKiB': statistics.median(r['maxRssKiB'] for r in data)}
    ratios = collections.defaultdict(list)
    for trial in range(2, 22):
        pair_values = {}
        for side in ['base', 'head']:
            row, = [r for r in cli if r['case'] == case and r['side'] == side and r['trial'] == trial]
            o = row['observation']
            pair_values[side] = {'cpuUs': o['userCpuUs'] + o['systemCpuUs'], 'wallNs': o['wallNs'], 'maxRssKiB': o['maxRssKiB']}
        pair_ratios = {m: pair_values['head'][m] / pair_values['base'][m] for m in pair_values['base']}
        for m, v in pair_ratios.items():
            ratios[m].append(v)
        cli_pairs.append({'case': case, 'trial': trial, **pair_values, 'ratios': pair_ratios})
    cli_summary.append({'case': case, **values, 'medianPairedRatios': {m: statistics.median(v) for m, v in ratios.items()}, 'reductionsPercent': {metric: (1 - values['head'][metric] / values['base'][metric]) * 100 for metric in values['base']}})
build_rows = json.loads((folder / 'build-samples.json').read_text())
assert len(build_rows) == 352 and sum(row['warmup'] for row in build_rows) == 32
assert identity['buildNormalSamples'] == 320 and identity['buildWarmupSamples'] == 32 and identity['completeBuildPacketCases'] == 8
build_packets, build_summary, build_pairs = {}, [], []
for row in build_rows:
    prefix = f"build-{row['case']}-{row['trial']}-{row['side']}"
    observation = json.loads((folder / (prefix + '.json')).read_text())
    assert observation == row['observation'] and observation['signal'] == 0 and observation['exitCode'] == 0
    assert row['warmup'] == (row['trial'] < 2)
    out, err = [(folder / (prefix + suffix)).read_bytes() for suffix in ['.stdout', '.stderr']]
    assert sha(out) == row['stdoutSha256'] and sha(err) == row['stderrSha256']
    code = (folder / (prefix + '-output.js')).read_bytes()
    assert len(code) == row['packet']['codeBytes'] and sha(code) == row['packet']['codeSha256']
    assert all(re.search(rb'\b' + f'p{i}'.encode() + rb'\b', code) for i in range(8))
    clean = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', err.decode())
    clean, matches = re.subn(r'(?m)(^✓ 1 file compiled in )\d+\.\d{4}s$', r'\1<elapsed>s', clean)
    assert matches == 1 and clean == row['packet']['stderrExceptElapsedSummary'] and out.decode() == row['packet']['stdout']
    packet = (code, out, clean)
    assert row['case'] not in build_packets or build_packets[row['case']] == packet
    build_packets[row['case']] = packet
assert len(build_packets) == 8
for case in sorted(build_packets):
    values = {}
    ratios = collections.defaultdict(list)
    for side in ['base', 'head']:
        data = [row['observation'] for row in build_rows if row['case'] == case and row['side'] == side and not row['warmup']]
        assert len(data) == 20
        values[side] = {'cpuUs': statistics.median(r['userCpuUs'] + r['systemCpuUs'] for r in data), 'wallNs': statistics.median(r['wallNs'] for r in data), 'maxRssKiB': statistics.median(r['maxRssKiB'] for r in data)}
    for trial in range(2, 22):
        pair = {}
        for side in ['base', 'head']:
            row, = [r for r in build_rows if (r['case'], r['trial'], r['side']) == (case, trial, side)]
            o = row['observation']; pair[side] = {'cpuUs': o['userCpuUs'] + o['systemCpuUs'], 'wallNs': o['wallNs'], 'maxRssKiB': o['maxRssKiB']}
        pair_ratios = {m: pair['head'][m] / pair['base'][m] for m in pair['base']}
        for m, v in pair_ratios.items(): ratios[m].append(v)
        build_pairs.append({'case': case, 'trial': trial, **pair, 'ratios': pair_ratios})
    build_summary.append({'case': case, **values, 'medianPairedRatios': {m: statistics.median(v) for m, v in ratios.items()}})
receipt = {'replica': identity['replica'], 'driver': identity['driver'], 'base': identity['base'], 'head': identity['head'], 'inputManifestSha256': identity['inputManifestSha256'], 'directoryMetadata': identity['directoryMetadata'], 'functionSamples': 4800, 'validatedProbeResults': sum(r['correct'] for r in all_rows if r['operation'] == 'probe_in'), 'validatedWorldQueries': sum(r['correct'] for r in all_rows if r['operation'] == 'descriptor_world_and_properties'), 'identicalCompleteWorldPackets': len(oracles), 'identicalCompleteCliPacketCases': len(packets), 'cliNormalSamples': 440, 'cliWarmupSamples': 44, 'directoryCellBytes': controls[0]['probedDirectorySizeBytes'], 'clockControls': len(controls), 'functionPairs': function_pairs, 'cliPairs': cli_pairs, 'cli': cli_summary, 'scope': 'Within-job paired medians; no cross-host pooling or whole-LSP claim. All normal samples retained. Function regions include full snapshot bursts or full world/property construction; CLI covers complete fresh processes on a warm filesystem.'}
receipt.update(buildNormalSamples=320, buildWarmupSamples=32, completeEmittedJsPacketCases=8, build=build_summary, buildPairs=build_pairs, buildScope='All eight runtime props; every emitted JS byte matches, raw stdout preserved, only ANSI color and one known final elapsed-summary scalar removed from build stderr comparison.')
startup=json.loads((folder/'startup-samples.json').read_text())
assert len(startup)==88 and sum(r['warmup'] for r in startup)==8
assert identity['startupNormalSamples']==80 and identity['startupWarmupSamples']==8
startup_packets={};startup_summary=[];keys=set()
for row in startup:
 key=(row['flag'],row['side'],row['trial']);assert key not in keys;keys.add(key)
 assert row['warmup']==(row['trial']<2) and row['flag']in['--version','--help'] and 0<=row['trial']<22
 prefix=f"startup-{row['flag'].removeprefix('--')}-{row['trial']}-{row['side']}"
 observed=json.loads((folder/(prefix+'.json')).read_text());assert observed==row['observation'] and observed['exitCode']==0 and observed['signal']==0
 out,err=[(folder/(prefix+suffix)).read_bytes() for suffix in ['.stdout','.stderr']]
 assert out and sha(out)==row['stdoutSha256'] and sha(err)==row['stderrSha256']
 argv=json.loads((folder/(prefix+'.command.json')).read_text());assert argv['argv'][1:]==[row['flag']] and argv['affinity']=='0'
 packet=(out,err);assert row['flag']not in startup_packets or startup_packets[row['flag']]==packet;startup_packets[row['flag']]=packet
for flag in ['--version','--help']:
 pairs=[]
 for trial in range(2,22):
  values={}
  for side in ['base','head']:
   row,=[r for r in startup if(r['flag'],r['side'],r['trial'])==(flag,side,trial)];o=row['observation'];values[side]={'cpuUs':o['userCpuUs']+o['systemCpuUs'],'wallNs':o['wallNs'],'maxRssKiB':o['maxRssKiB']}
  pairs.append({metric:values['head'][metric]/values['base'][metric]for metric in values['base']})
 startup_summary.append({'flag':flag,'medianPairedRatios':{metric:statistics.median(p[metric]for p in pairs)for metric in pairs[0]},'allNormalRatios':pairs})
receipt.update(startupNormalSamples=80,startupWarmupSamples=8,startup=startup_summary)
(folder / 'independent-audit.json').write_text(json.dumps(receipt, indent=2) + '\n')
print(json.dumps({k: receipt[k] for k in ['replica', 'functionSamples', 'validatedProbeResults', 'validatedWorldQueries', 'identicalCompleteWorldPackets', 'cliNormalSamples', 'cli']}))
