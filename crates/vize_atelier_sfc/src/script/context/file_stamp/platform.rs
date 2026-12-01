//! Windows stamps: the volume and file id, the size, the last write time and
//! the change time, which Windows updates on every write.
//!
//! A probe opens the file for no access (attributes only) and reads none of
//! its contents. A file system that reports no change time (FAT) gives no
//! stamp, so its files are read every time.

use std::os::windows::fs::{MetadataExt, OpenOptionsExt};
use std::os::windows::io::AsRawHandle;
use std::path::Path;

use windows_sys::Win32::Foundation::HANDLE;
use windows_sys::Win32::Storage::FileSystem::{
    FILE_BASIC_INFO, FILE_FLAG_BACKUP_SEMANTICS, FILE_ID_INFO, FILE_SHARE_DELETE, FILE_SHARE_READ,
    FILE_SHARE_WRITE, FileBasicInfo, FileIdInfo, GetFileInformationByHandleEx,
};

use super::FileStamp;

/// 100-nanosecond intervals between 1601-01-01 and the Unix epoch.
const UNIX_EPOCH_IN_FILETIME: i64 = 116_444_736_000_000_000;

fn nanos(filetime: i64) -> i128 {
    (i128::from(filetime) - i128::from(UNIX_EPOCH_IN_FILETIME)) * 100
}

/// The basic information (times and attributes) of the file `handle` names.
fn basic_info(handle: HANDLE) -> Option<FILE_BASIC_INFO> {
    let mut info = FILE_BASIC_INFO::default();
    let size = u32::try_from(size_of::<FILE_BASIC_INFO>()).ok()?;
    // SAFETY: `GetFileInformationByHandleEx` (Win32 fileapi.h) with the
    // `FileBasicInfo` class writes at most `size` bytes, one
    // `FILE_BASIC_INFO`, through its third argument, which points to the
    // live local `info` of exactly that type and size. The handle is borrowed
    // from an open `File` for the call; an unusable handle makes the call
    // fail without touching our memory.
    let ok = unsafe {
        GetFileInformationByHandleEx(handle, FileBasicInfo, (&raw mut info).cast(), size)
    };
    (ok != 0).then_some(info)
}

/// The volume serial number and 128-bit file id of the file `handle` names.
fn id_info(handle: HANDLE) -> Option<FILE_ID_INFO> {
    let mut info = FILE_ID_INFO::default();
    let size = u32::try_from(size_of::<FILE_ID_INFO>()).ok()?;
    // SAFETY: `GetFileInformationByHandleEx` (Win32 fileapi.h) with the
    // `FileIdInfo` class writes at most `size` bytes, one `FILE_ID_INFO`,
    // through its third argument, which points to the live local `info` of
    // exactly that type and size. The handle is borrowed from an open `File`
    // for the call; an unusable handle makes the call fail without touching
    // our memory.
    let ok =
        unsafe { GetFileInformationByHandleEx(handle, FileIdInfo, (&raw mut info).cast(), size) };
    (ok != 0).then_some(info)
}

pub(super) fn of_open(file: &std::fs::File) -> Option<FileStamp> {
    let handle: HANDLE = file.as_raw_handle();
    let basic = basic_info(handle)?;
    // FAT reports no change time; a write time alone is no stamp.
    if basic.ChangeTime == 0 {
        return None;
    }
    let id = id_info(handle)?;
    Some(FileStamp {
        device: id.VolumeSerialNumber,
        file: u128::from_le_bytes(id.FileId.Identifier),
        size: file.metadata().ok()?.file_size(),
        modified: nanos(basic.LastWriteTime),
        changed: nanos(basic.ChangeTime),
    })
}

pub(super) fn probe(path: &Path) -> Option<FileStamp> {
    let file = std::fs::OpenOptions::new()
        .access_mode(0)
        .share_mode(FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS)
        .open(path)
        .ok()?;
    of_open(&file)
}
