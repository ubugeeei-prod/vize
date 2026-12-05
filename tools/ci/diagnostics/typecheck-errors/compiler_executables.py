"""Rust/Cargo executable and selection-route custody only; no shared-library claim."""
import hashlib, os, shutil, stat
from pathlib import Path
import custody as C

NAMES = ("rustc", "cargo", "rustup")
ENV = ("PATH", "RUSTUP_HOME", "RUSTUP_TOOLCHAIN", "CARGO_HOME")

def route(path):
    path = Path(path)
    assert path.is_absolute(), "selection must be absolute"
    original = str(path); pending = list(path.parts[1:]); current = Path("/"); links = []
    while pending:
        part = pending.pop(0)
        if part in ("", "."): continue
        if part == "..": current = current.parent; continue
        candidate = current/part
        info = candidate.lstat()
        if stat.S_ISLNK(info.st_mode):
            target = os.readlink(candidate)
            links.append({"path":str(candidate), "target":target, "mode":stat.S_IMODE(info.st_mode)})
            assert len(links) <= 40, "selection symlink loop"
            target_path = Path(target)
            if target_path.is_absolute(): current = Path("/"); parts = target_path.parts[1:]
            else: parts = target_path.parts
            pending = list(parts) + pending
        else:
            if pending: assert stat.S_ISDIR(info.st_mode), "selection parent must be directory"
            current = candidate
    info = current.lstat()
    assert stat.S_ISREG(info.st_mode) and info.st_mode & 0o111, "regular executable required"
    return {"requested":original, "resolved":str(current), "symlinks":links}

def image(path):
    path = Path(path); info = path.lstat()
    assert stat.S_ISREG(info.st_mode) and info.st_mode & 0o111, "regular executable required"
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda:stream.read(1024*1024), b""): digest.update(chunk)
    return {"path":str(path), "sha256":digest.hexdigest(), "bytes":info.st_size, "mode":stat.S_IMODE(info.st_mode)}

def retain(path, out):
    before = image(path)
    folder = out/"compiler-executables"; folder.mkdir(exist_ok=True)
    destination = folder/(before["sha256"] + "-" + format(before["mode"], "o"))
    if not destination.exists():
        temporary = destination.with_name(destination.name + ".writing")
        with Path(path).open("rb") as source, temporary.open("xb") as target:
            shutil.copyfileobj(source,target,1024*1024)
            os.fchmod(target.fileno(),before["mode"]);target.flush();os.fsync(target.fileno())
        temporary.replace(destination)
    retained = image(destination)
    assert {k:v for k,v in retained.items() if k != "path"} == {k:v for k,v in before.items() if k != "path"}, "retained executable changed"
    assert image(path) == before, "executable changed while retaining"
    return {"image":before, "retained":retained}

def sample(root, out, command, label, progress, lookup=None):
    row = {"state":"capturing", "cwd":str(root), "environment":{k:os.environ.get(k) for k in ENV},
           "routes":{}, "selections":{}, "errors":[], "scope":"executables and routes only; no dynamic libraries or full toolchain image identity"}
    progress(row)
    lookup = lookup or (lambda name:shutil.which(name,path=os.environ.get("PATH")))
    for name in NAMES:
        try:
            selected = lookup(name); assert selected, "PATH route absent: " + name
            entry = route(selected); entry.update(retain(entry["resolved"],out)); row["routes"][name] = entry
        except BaseException as error: row["errors"].append({"scope":"PATH:"+name,"message":str(error)})
        progress(row)
    if "rustup" in row["routes"]:
        for name in ("rustc","cargo"):
            for selection in ("source-cwd","explicit-1.100.0"):
                key = name+":"+selection
                try:
                    argv = [row["routes"]["rustup"]["requested"],"which"]
                    if selection != "source-cwd": argv += ["--toolchain","1.100.0"]
                    argv += [name]
                    output = command(label+"-"+name+"-"+selection,argv,cwd=root,timeout=30).decode("utf8")
                    lines = output.splitlines(); assert len(lines)==1 and output in (lines[0],lines[0]+"\n"), "ambiguous rustup selection"
                    entry = route(lines[0]); entry.update(retain(entry["resolved"],out)); row["selections"][key] = entry
                except BaseException as error: row["errors"].append({"scope":key,"message":str(error)})
                progress(row)
    row["state"] = "captured"; progress(row)
    return row

def admit(row):
    assert not row["errors"], "compiler executable discovery refused: " + repr(row["errors"])
    assert set(row["routes"]) == set(NAMES) and len(row["selections"]) == 4
    for name in ("rustc","cargo"):
        selected = row["selections"][name+":source-cwd"]
        assert selected == row["selections"][name+":explicit-1.100.0"], "source-selected toolchain differs from1.100.0"
        path = row["routes"][name]
        shim = path["image"]["sha256"] == row["routes"]["rustup"]["image"]["sha256"]
        direct = path["resolved"] == selected["resolved"] and path["image"] == selected["image"]
        assert shim or direct, "PATH executable does not route to selected toolchain: " + name

def before(root, out, manifest, command, lookup=None):
    row = sample(root,out,command,"compiler-executable-before",lambda value:C.checkpoint(out,manifest,"compilerExecutableBefore",value),lookup)
    admit(row); row["state"] = "admitted"; C.checkpoint(out,manifest,"compilerExecutableBefore",row)
    return row

def after(root, out, manifest, command, lookup=None):
    previous = manifest.get("compilerExecutableBefore")
    if previous is None: return {"state":"not-reached"}
    generation = manifest.get("compilerExecutableAfterGeneration",0) + 1
    C.checkpoint(out,manifest,"compilerExecutableAfterGeneration",generation)
    key = "compilerExecutableAfter" + str(generation)
    row = sample(root,out,command,"compiler-executable-after-"+str(generation),lambda value:C.checkpoint(out,manifest,key,value),lookup)
    try:
        admit(row); assert previous["state"] == "admitted", "compiler executable before custody incomplete"
        for field in ("cwd","environment","routes","selections"):
            assert row[field] == previous[field], "compiler executable/selection changed: " + field
        row["state"] = "verified"
    except BaseException as error:
        row["state"] = "refused"; row["errors"].append({"scope":"final-custody","message":str(error)})
    C.checkpoint(out,manifest,key,row)
    C.atomic_json(out/("compiler-executables-after-"+str(generation)+".json"),row)
    assert row["state"] == "verified", "compiler executable finally custody refused: " + repr(row["errors"])
    return row
