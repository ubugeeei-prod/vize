from pathlib import Path
import sys,json,shutil,xml.etree.ElementTree as ET
out=Path(sys.argv[1]);name=sys.argv[2];status=int(sys.argv[3])
paths={p.resolve() for p in (Path('target/nextest/full/junit.xml'),Path('target/llvm-cov-target/nextest/full/junit.xml')) if p.is_file()}
assert len(paths)==1, [str(p) for p in paths]
p=next(iter(paths));shutil.copy2(p,out/'junit.xml')
all_cases=list(ET.parse(p).getroot().iter('testcase'))
active=[c for c in all_cases if c.find('skipped') is None]
assert len(active)==1 and active[0].attrib.get('name')==name, [c.attrib for c in active]
c=active[0];failures=[e for e in c if e.tag in ('failure','error')]
if status==0:assert not failures
record={'generatedJUnit':str(p),'commandExit':status,'selectedCount':len(active),'selectedTest':name,'targetSkipped':False,'testOutcome':'failed' if failures else 'passed','failureDetails':[{'tag':e.tag,'attributes':e.attrib,'text':e.text} for e in failures],'interpretation':'Focused selected execution only. PASS does not clear the original full-workspace execution or exonerate a change.'}
(out/'selected-outcome.json').write_text(json.dumps(record,indent=2)+'\n')
print(json.dumps({k:record[k] for k in ['commandExit','selectedCount','testOutcome','targetSkipped']}))
