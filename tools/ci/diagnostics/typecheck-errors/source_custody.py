# Strict full physical source reader from the reviewed LSP observer.
# The generated-root status policy is the only adaptation and requires root review.
import hashlib, os, stat
from pathlib import Path
from custody import git, blob, sha

def physical_path(root, relative):
    parts=relative.split('/')
    assert relative and not Path(relative).is_absolute() and all(part not in ['', '.', '..'] for part in parts), 'unsafe tracked path'
    current=root
    for part in parts[:-1]:
        current=current/part
        assert current.is_dir() and not current.is_symlink(), f'changed physical parent directory: {relative}'
    return root/relative


def source_receipt(root, commit, overlays=None, sparse=False, selected=()):
    """Read every tracked byte, without relying on Git's stat/mtime cache."""
    assert not sparse, 'this full-source observer never permits sparse absent bytes'
    root=Path(root)
    assert not root.is_symlink(), 'changed physical root directory'
    root=root.resolve()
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
            relative=row[3:].decode().rstrip('/')
            if row[:3]==b'!! ':
                # These generated roots are independently bound by installed_inputs
                # and executed/retained ELF receipts; no tracked byte is excluded.
                assert relative=='target' or 'node_modules' in Path(relative).parts or relative=='tests/snapshots/check/__snapshots__/typecheck-errors-check.snap.actual', f'unexpected ignored input: {row!r}'
            else:
                assert row[:3] in [b' M ',b'?? '] and relative in overlays, f'unexpected dirty input: {row!r}'
    return {'head':commit,'tree':tree,'root':str(root),'trackedFilesRead':files,'bytesRead':bytes_read,'sparseAbsent':absent,'unpopulatedGitlinks':links,'canonicalSha256':canonical.hexdigest(),'observedSha256':observed.hexdigest(),'overlaySha256':{p:sha(data) for p,data in overlays.items()},'statusSha256':sha(status),'selected':selected_entries,'entries':entries}

