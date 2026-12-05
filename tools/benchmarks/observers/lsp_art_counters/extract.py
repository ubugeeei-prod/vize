"""Validate every immutable ZIP member and extract only reviewed retained inputs."""
import json,os,pathlib,stat,sys,zipfile
archive,destination,inventory,binding=map(pathlib.Path,sys.argv[1:])
pins=json.loads(binding.read_text())["entries"]
assert not destination.exists();destination.mkdir()
rows=[]
try:
 with zipfile.ZipFile(archive) as bundle:
  assert len(bundle.namelist())==len(set(bundle.namelist()))
  prefix=None;selected=set()
  for entry in bundle.infolist():
   member=pathlib.PurePosixPath(entry.filename)
   assert not member.is_absolute() and ".." not in member.parts and "\\" not in entry.filename
   assert not stat.S_ISLNK(entry.external_attr>>16)
   # The actual producer upload uses exactly one owning artifact directory.
   assert member.parts[0]=="lsp-virtual-warm-custody" or entry.filename=="virtual-warm-custody-self-test.log"
   name=str(pathlib.PurePosixPath(*member.parts[1:])) if member.parts[0]=="lsp-virtual-warm-custody" else entry.filename
   target=destination.joinpath(*member.parts[1:])
   assert os.path.commonpath([str(destination.resolve()),str(target.resolve())])==str(destination.resolve())
   count=0
   if not entry.is_dir():
    output=None
    try:
     if name in pins:
      target.parent.mkdir(parents=True,exist_ok=True);output=target.open("xb");selected.add(name)
     with bundle.open(entry) as source:
      while block:=source.read(1024*1024):
       count+=len(block)
       if output:output.write(block)
    finally:
     if output:output.close()
    assert count==entry.file_size
   rows.append({"file":entry.filename,"bytes":entry.file_size,"crc32":f"{entry.CRC:08x}","extracted":name in pins})
  assert selected==set(pins)
finally:inventory.write_text(json.dumps(rows,indent=2)+"\n")
