import hashlib, io, os, stat, tarfile
from pathlib import Path
import custody as C

def file_receipt(path):
    path = Path(path)
    info = path.lstat()
    assert stat.S_ISREG(info.st_mode) and not path.is_symlink(), "regular image/input required: " + str(path)
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return {"path":str(path),"sha256":digest.hexdigest(),"bytes":info.st_size,"mode":stat.S_IMODE(info.st_mode)}


def installed_inputs(root):
    """All installed package bytes and symlink edges, including Node/Corsa libraries."""
    rows = []
    for directory, names, files in os.walk(root, followlinks=False):
        base = Path(directory)
        names[:] = sorted(name for name in names if name not in [".git", "target"])
        relative = base.relative_to(root)
        inside = "node_modules" in relative.parts
        for name in sorted(names + files):
            path = base / name
            rel = path.relative_to(root)
            if not inside and "node_modules" not in rel.parts:
                continue
            if path.is_symlink():
                resolved = path.resolve(strict=True)
                assert resolved.is_relative_to(root), "external installed package/provider"
                rows.append({"path":str(rel),"type":"link","target":os.readlink(path),"resolved":str(resolved)})
            elif path.is_file():
                row = file_receipt(path)
                row["path"] = str(rel)
                rows.append(row)
    assert any(row["path"].endswith("/node/bin/node") for row in rows), "pnpm Node-only runtime absent"
    assert any(row["path"].endswith("/lib/tsc") for row in rows), "locked Corsa binary absent"
    return sorted(rows, key=lambda row:row["path"])


def archive(command, label, root, commit, paths, destination):
    data = command(label, ["git","archive","--format=tar.gz",commit,"--",*paths], cwd=root, timeout=300)
    C.atomic_bytes(destination, data)
    expected = {}
    for row in C.git(root,"ls-tree","-r","--full-tree","-z",commit).split(b"\0"):
        if not row: continue
        info, name = row.split(b"\t",1); mode, kind, digest = info.decode().split(); name = name.decode()
        selected = paths == ["."] or any(name == prefix or name.startswith(prefix.rstrip("/") + "/") for prefix in paths)
        if selected and kind == "blob": expected[name] = (mode,digest)
    assert expected, "empty tracked archive selection"
    observed = []
    seen = set()
    with tarfile.open(fileobj=io.BytesIO(data),mode="r:gz") as archive_file:
        for member in archive_file.getmembers():
            name = member.name.rstrip("/")
            assert name and not Path(name).is_absolute() and all(part not in ["",".",".."] for part in name.split("/"))
            if member.isdir(): continue
            assert name in expected and name not in seen, "unexpected or duplicate archive member: " + name
            seen.add(name)
            mode, digest = expected[name]
            if mode == "120000":
                assert member.issym(), "archive changed symlink mode"
                body = os.fsencode(member.linkname)
            else:
                assert mode in ["100644","100755"] and member.isfile() and not member.islnk(), "archive changed regular mode"
                assert bool(member.mode & stat.S_IXUSR) == (mode == "100755"), "archive changed executable mode"
                body = archive_file.extractfile(member).read()
            assert C.blob(body) == digest, "archive changed tracked bytes (including export-subst)"
            observed.append({"path":name,"gitMode":mode,"tarMode":member.mode,"blob":digest,"bytes":len(body)})
    assert seen == set(expected), "archive lost tracked bytes (including export-ignore): " + repr(sorted(set(expected)-seen))
    coverage = destination.with_suffix(destination.suffix+".coverage.json")
    C.atomic_json(coverage, sorted(observed,key=lambda row:row["path"]))
    return {"path":str(destination),"sha256":C.sha(data),"bytes":len(data),"paths":paths,"retainedBeforeBuild":True,
            "allSelectedTrackedBlobsVerified":True,"trackedBlobCount":len(expected),
            "coverage":str(coverage),"coverageSha256":C.sha(coverage.read_bytes())}

