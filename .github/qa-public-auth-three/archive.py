"""Fail-closed extraction of already digest-authenticated hosted ZIP/tar inputs."""
import hashlib
import json
import pathlib
import stat
import sys
import tarfile
import zipfile

MAX_TOTAL = 768 * 1024 * 1024
MAX_MEMBER = 160 * 1024 * 1024

def member_path(name, directory=False):
    assert isinstance(name, str) and name and '\\' not in name and '\x00' not in name
    value = name[:-1] if directory and name.endswith('/') else name
    assert value and not value.startswith('/')
    parts = value.split('/')
    assert all(p and p not in ['.', '..'] and ':' not in p for p in parts), name
    assert pathlib.PurePosixPath(value).as_posix() == value
    return value

def inspect(kind, archive):
    rows, seen, total = [], set(), 0
    items = archive.infolist() if kind == 'zip' else archive.getmembers()
    assert 0 < len(items) <= 10000
    for item in items:
        if kind == 'zip':
            assert item.orig_filename == item.filename, 'ZIP member name was normalized'
            mode = item.external_attr >> 16
            directory = item.is_dir()
            assert not item.flag_bits & 1, 'encrypted member'
            assert stat.S_IFMT(mode) in [0, stat.S_IFREG, stat.S_IFDIR], 'nonregular ZIP member'
            assert not directory or stat.S_IFMT(mode) in [0, stat.S_IFDIR]
            assert directory or stat.S_IFMT(mode) in [0, stat.S_IFREG]
            name, size = item.orig_filename, item.file_size
        else:
            assert item.isdir() or item.isreg(), 'links/devices/other TAR types rejected'
            directory, name, size, mode = item.isdir(), item.name, item.size, item.mode
        name = member_path(name, directory)
        assert name not in seen, 'duplicate or ambiguous member'
        seen.add(name)
        assert 0 <= size <= MAX_MEMBER
        total += size
        assert total <= MAX_TOTAL
        assert not mode & (stat.S_ISUID | stat.S_ISGID | stat.S_ISVTX)
        rows.append({'path': name, 'directory': directory, 'bytes': size, 'mode': mode & 0o777, '_item': item})
    files = {r['path'] for r in rows if not r['directory']}
    for row in rows:
        parents = pathlib.PurePosixPath(row['path']).parents
        assert not any(str(p) in files for p in parents), 'file/directory ancestor collision'
    return rows

def extract(kind, source, destination):
    assert kind in ['zip', 'tar']
    root = pathlib.Path(destination)
    assert not root.exists(), 'new extraction directory required'
    archive = zipfile.ZipFile(source) if kind == 'zip' else tarfile.open(source, 'r:*')
    with archive:
        rows = inspect(kind, archive)
        root.mkdir(parents=True)
        for row in rows:
            target = root / row['path']
            if row['directory']:
                target.mkdir(parents=True, exist_ok=True)
            else:
                data = archive.read(row['_item']) if kind == 'zip' else archive.extractfile(row['_item']).read()
                assert len(data) == row['bytes']
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open('xb') as stream: stream.write(data)
                target.chmod(row['mode'] or 0o644)
                row['sha256'] = hashlib.sha256(data).hexdigest()
            del row['_item']
    return rows

if __name__ == '__main__':
    assert len(sys.argv) == 5
    rows = extract(sys.argv[1], sys.argv[2], sys.argv[3])
    pathlib.Path(sys.argv[4]).write_text(json.dumps(rows, indent=2)+'\n')
