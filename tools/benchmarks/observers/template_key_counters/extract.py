"""Extract the immutable producer archive; no source generation or execution."""
import json,os,pathlib,stat,sys,zipfile
archive=pathlib.Path(sys.argv[1]);destination=pathlib.Path(sys.argv[2]);inventory=pathlib.Path(sys.argv[3])
assert not destination.exists();destination.mkdir()
rows=[]
try:
 with zipfile.ZipFile(archive) as bundle:
  assert len(bundle.namelist())==len(set(bundle.namelist()))
  for entry in bundle.infolist():
   path=pathlib.PurePosixPath(entry.filename)
   assert not path.is_absolute() and '..' not in path.parts and '\\' not in entry.filename
   assert not stat.S_ISLNK(entry.external_attr>>16)
   target=destination.joinpath(*path.parts)
   assert os.path.commonpath([str(destination.resolve()),str(target.resolve())])==str(destination.resolve())
   if entry.is_dir():target.mkdir(parents=True,exist_ok=True)
   else:
    target.parent.mkdir(parents=True,exist_ok=True)
    with bundle.open(entry) as source,target.open('xb') as output:
     while block:=source.read(1024*1024):output.write(block)
   rows.append({'file':entry.filename,'bytes':entry.file_size,'compressed_bytes':entry.compress_size,'crc32':f'{entry.CRC:08x}'})
finally:inventory.write_text(json.dumps(rows,indent=2)+'\n')
