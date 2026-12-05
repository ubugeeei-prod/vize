"""Diagnostic paired format_sfc timing. Python stdlib only."""
import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import statistics
import subprocess
import sys


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def generate(count, escaped):
    rules = []
    for index in range(count):
        content = r'"\e001\f02a"' if escaped else '"status ready"'
        rules.append(f'.item-{index} {{\n  font-family: "Vize Icons";\n'
                     f'  content: {content};\n  color: #123456;\n'
                     '  margin: 0 2px;\n}\n')
    source = '<style>\n' + '\n'.join(rules) + '</style>\n'
    assert '`' not in source
    return source


def worker(binary, source, oracle):
    return subprocess.Popen([str(binary), str(source), str(oracle)],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                            text=True, bufsize=1)


def request(process, count):
    process.stdin.write(str(count) + '\n')
    process.stdin.flush()
    response = process.stdout.readline()
    if not response:
        raise RuntimeError(f'observer exited {process.poll()} without sample')
    result = json.loads(response)
    assert len(result['elapsed_ns']) == count
    return result


def close(process):
    process.stdin.close()
    process.wait(timeout=30)
    assert process.returncode == 0, process.returncode


def perf_probe(binary, source, oracle, directory, role):
    perf = shutil.which('perf')
    if not perf:
        return {'available': False, 'reason': 'perf executable unavailable'}
    probe = subprocess.run([perf, 'stat', '-e', 'instructions:u', 'true'],
                           capture_output=True, text=True)
    (directory / f'perf-probe-{role}.txt').write_text(probe.stderr)
    if probe.returncode != 0:
        return {'available': False, 'reason': 'counter probe denied or unsupported'}
    result = subprocess.run([perf, 'stat', '-x', ';', '-e', 'instructions:u', '-o',
                             str(directory / f'perf-{role}.csv'), '--', str(binary),
                             str(source), str(oracle)], input='128\n', text=True,
                            stdout=subprocess.PIPE, check=True)
    (directory / f'perf-{role}-observer.json').write_text(result.stdout)
    return {'available': True, 'scope': 'separate whole observer process: startup, '
            'input reads, 128 API calls, equality, RSS and transport; not API-only'}


def main():
    base, head, destination = (Path(arg).resolve() for arg in sys.argv[1:4])
    destination.mkdir(parents=True, exist_ok=True)
    report = {
        'driver_schema_version': 2,
        'cohort_design': 'six original column-zero inputs plus six already-formatted counterparts',
        'scope': 'format_sfc call only; input read, exact output verification, '
                 'result destruction, RSS and protocol excluded from timed interval',
        'conditions': {'vueIndentScriptAndStyle': True, 'other_options': 'default',
                       'cold_calls': 1, 'warmup_calls': 3, 'paired_samples': 31,
                       'cold_definition': 'first API call in a fresh process; '
                                          'OS caches may be warm from output verification',
                       'order': 'base/head even rounds, head/base odd rounds'},
        'runtime': {'python': sys.version, 'platform': platform.platform(),
                    'cpu_count': os.cpu_count()},
        'binaries': {role: {'sha256': digest(binary), 'bytes': binary.stat().st_size}
                     for role, binary in [('base', base), ('head', head)]},
        'cases': [],
    }
    # Untimed acceptance proves the measured head binary actually contains the
    # fix. These differing outputs never enter a cost comparison.
    acceptance = destination / 'untimed-acceptance'
    acceptance.mkdir()
    probe = acceptance / 'input.vue'
    probe.write_text('<style>\na {\n  content: "a\\\nb";\n}\n</style>\n')
    expected_probe = '<style>\n  a {\n    content: "a\\\nb";\n  }\n</style>\n'
    expected_broken = '<style>\n  a {\n    content: "a\\\n  b";\n  }\n</style>\n'
    outputs = {}
    for role, binary in [('base', base), ('head', head)]:
        output = acceptance / (role + '-output.vue')
        subprocess.run([str(binary), '--emit', str(probe), str(output)], check=True)
        outputs[role] = output
    assert outputs['head'].read_text() == expected_probe, 'head lacks exact fix behavior'
    assert outputs['base'].read_text() == expected_broken, 'base lacks exact broken behavior'
    assert outputs['base'].read_bytes() != outputs['head'].read_bytes(), 'binary identity not proven'
    report['untimed_acceptance'] = {'input_sha256': digest(probe),
        'output_sha256': {role: digest(output) for role, output in outputs.items()},
        'head_exact_expected': True, 'outputs_differ': True,
        'base_exact_broken': True, 'input_bytes': probe.stat().st_size,
        'output_bytes': {role: output.stat().st_size for role, output in outputs.items()},
        'excluded_from_all_cost_comparisons': True}
    sizes = [('small', 1, 64), ('medium', 64, 4), ('large', 1024, 1)]
    workloads = [(size, count, batch, repeated) for repeated in [False, True]
                 for size, count, batch in sizes]
    for size, count, batch, repeated in workloads:
        for escaped in [False, True]:
            initial_name = size + ('-escaped-icons' if escaped else '-normal')
            name = initial_name + ('-already-formatted' if repeated else '')
            directory = destination / name
            directory.mkdir()
            source = directory / 'input.vue'
            if repeated:
                source.write_bytes((destination / initial_name / 'base-output.vue').read_bytes())
            else:
                source.write_text(generate(count, escaped), newline='\n')
            oracle = directory / 'base-output.vue'
            other = directory / 'head-output.vue'
            for binary, output in [(base, oracle), (head, other)]:
                subprocess.run([str(binary), '--emit', str(source), str(output)], check=True)
            if oracle.read_bytes() != other.read_bytes():
                raise RuntimeError(f'{name}: output mismatch; no timing accepted')
            if repeated and oracle.read_bytes() != source.read_bytes():
                raise RuntimeError(f'{name}: repeated input is not an exact fixed point')
            case = {'name': name, 'rules': count, 'batch_calls': batch,
                    'input_state': 'already-formatted' if repeated else 'column-zero',
                    'seed_case': initial_name if repeated else None,
                    'input_sha256': digest(source), 'input_bytes': source.stat().st_size,
                    'output_sha256': digest(oracle), 'output_bytes': oracle.stat().st_size,
                    'complete_output_equal': True, 'cold': {}, 'warmups': [], 'samples': []}
            processes = {'base': worker(base, source, oracle), 'head': worker(head, source, oracle)}
            try:
                for role in ['base', 'head']:
                    case['cold'][role] = request(processes[role], 1)
                for repetition in range(3):
                    roles = ['base', 'head'] if repetition % 2 == 0 else ['head', 'base']
                    case['warmups'].append({role: request(processes[role], 1) for role in roles})
                for repetition in range(31):
                    roles = ['base', 'head'] if repetition % 2 == 0 else ['head', 'base']
                    paired = {'round': repetition, 'order': roles}
                    paired.update({role: request(processes[role], batch) for role in roles})
                    case['samples'].append(paired)
            finally:
                for process in processes.values():
                    close(process)
            medians = {role: statistics.median(
                statistics.mean(pair[role]['elapsed_ns']) for pair in case['samples']
            ) for role in ['base', 'head']}
            ratios = [statistics.mean(pair['head']['elapsed_ns']) /
                      statistics.mean(pair['base']['elapsed_ns']) for pair in case['samples']]
            case['summary'] = {'median_mean_ns_per_call': medians,
                               'median_paired_head_over_base': statistics.median(ratios),
                               'min_paired_ratio': min(ratios), 'max_paired_ratio': max(ratios),
                               'peak_hwm_kib': {role: max(
                                   pair[role]['memory']['hwm_kib'] or 0 for pair in case['samples']
                               ) for role in ['base', 'head']}}
            case['instructions'] = {role: perf_probe(binary, source, oracle, directory, role)
                                    for role, binary in [('base', base), ('head', head)]}
            report['cases'].append(case)
            (destination / 'report.json').write_text(json.dumps(report, indent=2) + '\n')
    lines = ['CSS indentation API cost (diagnostic only)', '', report['scope'], '',
             '| case | input bytes | base us | head us | paired ratio | RSS HWM KiB base/head |',
             '|---|---:|---:|---:|---:|---:|']
    for case in report['cases']:
        summary = case['summary']
        means = summary['median_mean_ns_per_call']
        peaks = summary['peak_hwm_kib']
        lines.append(f"| {case['name']} | {case['input_bytes']} | {means['base']/1000:.2f} | "
                     f"{means['head']/1000:.2f} | {summary['median_paired_head_over_base']:.3f} | "
                     f"{peaks['base']}/{peaks['head']} |")
    lines.extend(['', 'Twelve cases: identical complete output before timing and on every call.',
                  'Original six generators/names preserved; six counterparts use their exact formatted bytes.',
                  '31 alternating paired batches; cold first call and 3 warmups separate.',
                  'RSS is process-wide /proc VmHWM including inputs/oracle; allocations unavailable.',
                  'Optional instructions use a separate broader scope; see report.json.'])
    (destination / 'summary.md').write_text('\n'.join(lines) + '\n')


if __name__ == '__main__':
    main()
