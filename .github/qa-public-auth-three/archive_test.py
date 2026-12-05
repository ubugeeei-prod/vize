import io
import pathlib
import stat
import tarfile
import tempfile
import unittest
import zipfile
from archive import extract, inspect, member_path

class ArchiveControls(unittest.TestCase):
    def test_exact_regular_archive_bytes_and_modes(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            source = root/'source.tgz'
            with tarfile.open(source, 'w:gz') as stream:
                item = tarfile.TarInfo('package/vize'); item.size = 4; item.mode = 0o755
                stream.addfile(item, io.BytesIO(b'ELF!'))
            rows = extract('tar', source, root/'target')
            self.assertEqual(rows, [{'path': 'package/vize', 'directory': False, 'bytes': 4, 'mode': 0o755, 'sha256': 'dcd7b38166f2069a74c09490ca48888a632f512c4c7645df16ddc0c4188aa1e7'}])
            self.assertEqual((root/'target/package/vize').read_bytes(), b'ELF!')
            self.assertEqual((root/'target/package/vize').stat().st_mode & 0o777, 0o755)
            with self.assertRaises(AssertionError): extract('tar', source, root/'target')
    def test_paths_are_canonical_and_cannot_escape(self):
        self.assertEqual(member_path('provider/lib.es5.d.ts'), 'provider/lib.es5.d.ts')
        for value in ['/absolute', '../outside', 'a/../b', './file', 'a//b', 'a\\b', 'C:disk', 'a/./b', 'null\x00byte']:
            with self.subTest(value=value), self.assertRaises(AssertionError): member_path(value)
    def test_tar_links_devices_and_duplicates_rejected_before_extracting(self):
        for kind in [tarfile.SYMTYPE, tarfile.LNKTYPE, tarfile.CHRTYPE, tarfile.FIFOTYPE]:
            data = io.BytesIO()
            with tarfile.open(fileobj=data, mode='w') as stream:
                item = tarfile.TarInfo('provider/file'); item.type = kind; item.linkname = '../outside'; stream.addfile(item)
            data.seek(0)
            with tarfile.open(fileobj=data) as stream, self.assertRaises(AssertionError): inspect('tar', stream)
        data = io.BytesIO()
        with tarfile.open(fileobj=data, mode='w') as stream:
            for name in ['package/vize', 'package/vize']:
                item = tarfile.TarInfo(name); stream.addfile(item)
        data.seek(0)
        with tarfile.open(fileobj=data) as stream, self.assertRaises(AssertionError): inspect('tar', stream)
    def test_zip_symlink_and_file_parent_collision_rejected(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as stream:
            item = zipfile.ZipInfo('provider/link'); item.external_attr = (stat.S_IFLNK | 0o777) << 16; stream.writestr(item, '../outside')
        data.seek(0)
        with zipfile.ZipFile(data) as stream, self.assertRaises(AssertionError): inspect('zip', stream)
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as stream:
            stream.writestr('provider', b'x'); stream.writestr('provider/tsgo', b'y')
        data.seek(0)
        with zipfile.ZipFile(data) as stream, self.assertRaises(AssertionError): inspect('zip', stream)
    def test_regular_zip_and_oversized_tar(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as stream: stream.writestr('provider/libraries-receipt.json', b'{}')
        data.seek(0)
        with zipfile.ZipFile(data) as stream:
            rows = inspect('zip', stream); self.assertEqual([(r['path'], r['bytes']) for r in rows], [('provider/libraries-receipt.json', 2)])
        item = tarfile.TarInfo('large'); item.size = 200*1024*1024
        class Fake:
            def getmembers(self): return [item]
        with self.assertRaises(AssertionError): inspect('tar', Fake())
    def test_zip_source_name_cannot_differ_from_interpreted_name(self):
        # Plain parser metadata only: no malformed archive is constructed.
        class Member:
            external_attr = (stat.S_IFREG | 0o644) << 16
            flag_bits = 0
            orig_filename = 'provider/source.txt'
            filename = 'provider/normalized.txt'
            file_size = 4
            def is_dir(self): return False
        class Archive:
            def infolist(self): return [Member()]
        with self.assertRaises(AssertionError): inspect('zip', Archive())

if __name__ == '__main__': unittest.main()
