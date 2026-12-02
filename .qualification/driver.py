import json, os, re, statistics, subprocess
from pathlib import Path
base=Path('base-executable.txt').read_text().strip()
head=Path('head-executable.txt').read_text().strip()
for label,pattern,required in [
    ('script-functional','ide::code_action::script_lint',['supported_clients_get_versioned_crlf_script_suppression_edits','clients_without_document_change_support_keep_the_existing_edit_shape','stale_versions_closed_and_reopened_snapshots_refuse_script_suppressions','real_script_rule_actions_keep_the_requested_document_version']),
    ('shared-authority','ide::code_action::versioned_lint_edits::tests',['checked_original_spans_emit_whole_versioned_utf16_edits_without_changing_source','stale_versions_reopened_documents_and_missing_documents_refuse_before_publication']),
]:
    completed=subprocess.run([head,pattern,'--nocapture','--test-threads=1'],text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    Path(f'evidence/{label}.log').write_text(completed.stdout)
    assert completed.returncode==0, completed.stdout
    assert re.search(r'test result: ok\. [1-9][0-9]* passed',completed.stdout), completed.stdout
    for name in required: assert name+' ... ok' in completed.stdout, completed.stdout
raw=[]
for pair in range(21):
    order=[('base',base),('head',head)] if pair%2==0 else [('head',head),('base',base)]
    order.extend([('control-a',base),('control-b',base)])
    for phase,exe in order:
        completed=subprocess.run([exe,'script_suppression_action_batch','--ignored','--nocapture','--test-threads=1'],text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        Path(f'evidence/pair-{pair:02}-{phase}.log').write_text(completed.stdout)
        assert completed.returncode==0, completed.stdout
        assert '1 passed' in completed.stdout, completed.stdout
        values=re.findall(r'ACTION_BATCH scenario=(\S+) calls=(\d+) total_ns=(\d+)',completed.stdout)
        assert len(values)==4, completed.stdout
        helper=re.findall(r'EDIT_BATCH size=(\S+) body=(\S+) edits=(\d+) calls=(\d+) total_ns=(\d+)',completed.stdout)
        assert len(helper)==24, completed.stdout
        values.extend((f'helper-{size}-{body}-{count}',calls,total) for size,body,count,calls,total in helper)
        for scenario,calls,total in values:
            raw.append({'pair':pair,'phase':phase,'scenario':scenario,'calls':int(calls),'totalNs':int(total),'nsPerOperation':int(total)/int(calls)})
Path('evidence/raw.json').write_text(json.dumps(raw,indent=2)+'\n')
summary=[]
for scenario in sorted({r['scenario'] for r in raw}):
    pairs=[]
    for pair in range(21):
        values={r['phase']:r['nsPerOperation'] for r in raw if r['scenario']==scenario and r['pair']==pair}
        pairs.append({'pair':pair,**values,'headOverBase':values['head']/values['base'],'controlOverControl':values['control-b']/values['control-a']})
    row={'scenario':scenario,'baseMedianNs':statistics.median(p['base'] for p in pairs),'headMedianNs':statistics.median(p['head'] for p in pairs),'medianRatio':statistics.median(p['headOverBase'] for p in pairs),'controlMedianRatio':statistics.median(p['controlOverControl'] for p in pairs),'pairs':pairs}
    summary.append(row)
    print(json.dumps({k:v for k,v in row.items() if k!='pairs'}),flush=True)
Path('evidence/summary.json').write_text(json.dumps(summary,indent=2)+'\n')
