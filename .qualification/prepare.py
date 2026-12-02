from pathlib import Path
import hashlib,json,subprocess
scaffold=Path('.qualification/profile.rs').read_bytes()
marker=b'\n#[cfg(all(test, feature = "native"))]\nmod script_suppression_profile;\n'
rows=[]
for side in ['base','head']:
    path=Path(side)/'crates/vize_maestro/src/ide/code_action.rs'
    before=path.read_bytes()
    observed=path.parent/'code_action/script_suppression_profile.rs'
    assert not observed.exists()
    observed.write_bytes(scaffold)
    path.write_bytes(before+marker)
    assert path.read_bytes()[:-len(marker)]==before
    rows.append({'side':side,'source':subprocess.check_output(['git','-C',side,'rev-parse','HEAD'],text=True).strip(),'ownerBeforeSha256':hashlib.sha256(before).hexdigest(),'ownerAfterSha256':hashlib.sha256(path.read_bytes()).hexdigest(),'observerSha256':hashlib.sha256(scaffold).hexdigest(),'onlyOwnerAppend':marker.decode()})
    Path(f'evidence/{side}-test-only.patch').write_bytes(subprocess.check_output(['git','-C',side,'diff','--','crates/vize_maestro/src/ide/code_action.rs']))
Path('evidence/sources.json').write_text(json.dumps(rows,indent=2)+'\n')
