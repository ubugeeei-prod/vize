"""Scratch physical custody, reused from Options72c tracked_receipt core."""
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(root, *argv):
    return subprocess.check_output(['git','-C',str(root),*argv], stderr=subprocess.PIPE, timeout=60)


def root_tree_args(directory, commit, *paths):
    root=Path(git(directory,'rev-parse','--show-toplevel').decode().strip()).resolve()
    return ['git','-C',str(root),'ls-tree','-r','--full-tree','--name-only',commit,'--',*paths]


def blob(data):
    return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()


def physical_path(root, relative):
    parts=relative.split('/')
    assert relative and not Path(relative).is_absolute() and all(part not in ['', '.', '..'] for part in parts), 'unsafe tracked path'
    current=root
    for part in parts[:-1]:
        current=current/part
        assert current.is_dir() and not current.is_symlink(), f'changed physical parent directory: {relative}'
    return root/relative


def tracked_receipt(root, commit, overlays=None, sparse=False, selected=()):
    """Read every tracked byte, without relying on Git's stat/mtime cache."""
    assert not sparse, 'this full-source observer never permits sparse absent bytes'
    root=Path(root).resolve()
    assert Path(git(root,'rev-parse','--show-toplevel').decode().strip()).resolve()==root, 'full physical receipt requires actual Git root'
    assert len(commit)==40 and all(c in '0123456789abcdef' for c in commit), 'immutable commit required'
    overlays = overlays or {}
    assert git(root,'rev-parse','HEAD').decode().strip()==commit, 'mixed source HEAD'
    tree=git(root,'rev-parse',commit+'^{tree}').decode().strip()
    assert git(root,'write-tree').decode().strip()==tree, 'staged/index bytes changed'
    status=git(root,'status','--porcelain=v1','-z','--untracked-files=all','--ignored=matching')
    skip=set()
    if sparse:
        skip={row[2:].decode() for row in git(root,'ls-files','-t','-z').split(b'\0') if row.startswith(b'S ')}
    canonical=hashlib.sha256()
    observed=hashlib.sha256()
    files,bytes_read,absent,links=0,0,0,0
    remaining=set(overlays)
    entries=[]
    for entry in git(root,'ls-tree','-r','--full-tree','-z',commit).split(b'\0'):
        if not entry: continue
        info,name=entry.split(b'\t',1)
        mode,kind,original=info.decode().split()
        relative=name.decode()
        assert (mode,kind) in [('100644','blob'),('100755','blob'),('120000','blob'),('160000','commit')], 'unexpected tracked mode/type'
        path=physical_path(root,relative)
        length=None
        if mode=='160000':
            assert not path.is_symlink(), f'changed gitlink mode: {relative}'
            assert not path.exists() or (path.is_dir() and not any(path.iterdir())), f'unexpected populated gitlink: {relative}'
            links+=1
            digest=original
            state='gitlink'
        elif not path.exists() and not path.is_symlink() and sparse and relative in skip:
            absent+=1
            digest=original
            state='sparse-absent'
        else:
            assert path.exists() or path.is_symlink(), f'missing tracked bytes: {relative}'
            if mode=='120000':
                assert path.is_symlink(), f'changed symlink mode: {relative}'
                data=os.fsencode(os.readlink(path))
            else:
                assert path.is_file() and not path.is_symlink(), f'changed regular mode: {relative}'
                assert bool(path.stat().st_mode & stat.S_IXUSR)==(mode=='100755'), f'changed executable mode: {relative}'
                data=path.read_bytes()
            expected=blob(overlays[relative]) if relative in overlays else original
            digest=blob(data)
            assert digest==expected, f'changed tracked bytes: {relative}'
            if relative in overlays: remaining.remove(relative)
            bytes_read+=len(data)
            length=len(data)
            files+=1
            state='symlink' if mode=='120000' else 'regular'
        entries.append({'path':relative,'mode':mode,'kind':kind,'expectedBlob':original,'actualBlob':digest,'state':state,'bytes':length})
        canonical.update(name+b'\0'+mode.encode()+b'\0'+original.encode()+b'\0'+state.encode()+b'\n')
        observed.update(name+b'\0'+mode.encode()+b'\0'+digest.encode()+b'\0'+state.encode()+b'\n')
    for relative in sorted(remaining):
        path=physical_path(root,relative)
        assert path.is_file() and not path.is_symlink(), f'missing overlay: {relative}'
        data=path.read_bytes()
        assert data==overlays[relative], f'changed overlay bytes: {relative}'
        assert not path.stat().st_mode & stat.S_IXUSR, f'changed overlay mode: {relative}'
        observed.update(relative.encode()+b'\0overlay\0'+blob(data).encode()+b'\n')
        bytes_read+=len(data)
    by_path={entry['path']:entry for entry in entries}
    selected_entries=[]
    for relative in selected:
        if relative in by_path:
            selected_entries.append(by_path[relative])
        else:
            assert relative not in overlays, 'selected absence is an overlay'
            # An absent parent is also a legitimate missing expected path, but
            # a present parent may never be a substituted symlink.
            parts=relative.split('/')
            assert relative and not Path(relative).is_absolute() and all(part not in ['', '.', '..'] for part in parts), 'unsafe selected path'
            current=root
            for part in parts:
                current=current/part
                assert not current.is_symlink(), f'changed selected path type: {relative}'
            assert not current.exists(), f'unexpected physically present selected path: {relative}'
            selected_entries.append({'path':relative,'mode':None,'kind':None,'expectedBlob':None,'actualBlob':None,'state':'expected-absent','bytes':None})
    for row in status.split(b'\0'):
        if row:
            assert row[:3] in [b' M ',b'?? '] and row[3:].decode() in overlays, f'unexpected dirty/ignored input: {row!r}'
    return {'head':commit,'tree':tree,'root':str(root),'trackedFilesRead':files,'bytesRead':bytes_read,'sparseAbsent':absent,'unpopulatedGitlinks':links,'canonicalSha256':canonical.hexdigest(),'observedSha256':observed.hexdigest(),'overlaySha256':{p:sha(data) for p,data in overlays.items()},'statusSha256':sha(status),'selected':selected_entries,'entries':entries}


if __name__=='__main__':
    assert len(sys.argv)==6 and sys.argv[1]=='capture', 'capture ROOT COMMIT OVERLAY_PATHS_JSON SELECTED_PATHS_JSON required'
    overlay_paths=json.loads(sys.argv[4])
    assert isinstance(overlay_paths,dict)
    overlays={relative:Path(source).read_bytes() for relative,source in overlay_paths.items()}
    print(json.dumps(tracked_receipt(Path(sys.argv[2]),sys.argv[3],overlays,selected=json.loads(sys.argv[5])),separators=(',',':')))
