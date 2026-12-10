//! Replacing a cache leaf must never truncate another hardlink to its inode.

use std::fs::Metadata;
use std::io::{self, Write};
use std::path::Path;

use vize_carton::profiler::global_profiler;

pub(in crate::batch) fn must_replace(metadata: &Metadata) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        metadata.nlink() > 1
    }
    #[cfg(not(unix))]
    {
        // Stable Windows metadata does not expose the hardlink count. Only
        // changed, existing files reach here; cold files and unchanged writes
        // retain their existing fast path on every platform.
        let _ = metadata;
        true
    }
}

pub(in crate::batch) fn replace(path: &Path, content: &[u8]) -> io::Result<()> {
    let result = (|| {
        let parent = path.parent().ok_or_else(|| {
            io::Error::new(io::ErrorKind::InvalidInput, "cache file has no parent")
        })?;
        // tempfile passes paths directly to Win32 when persisting. Keep the
        // extended-length prefix on both its temporary and destination paths,
        // without resolving the leaf (which may be a hardlink to detach).
        #[cfg(windows)]
        let parent = std::fs::canonicalize(if parent.as_os_str().is_empty() {
            Path::new(".")
        } else {
            parent
        })?;
        #[cfg(windows)]
        let destination = parent.join(path.file_name().ok_or_else(|| {
            io::Error::new(io::ErrorKind::InvalidInput, "cache file has no name")
        })?);
        #[cfg(windows)]
        let path = destination.as_path();
        let mut temporary = tempfile::NamedTempFile::new_in(parent)?;
        temporary.write_all(content)?;
        temporary.persist(path).map_err(|error| error.error)?;
        Ok(())
    })();
    match result {
        Ok(()) => {
            global_profiler().record_fs_write(content.len());
            Ok(())
        }
        Err(error) => {
            global_profiler().record_fs_write_failure(content.len());
            Err(crate::batch::error::io_error_at("replace", path, error))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::super::write_if_changed;

    #[test]
    fn replacing_a_hardlinked_cache_leaf_keeps_original_bytes_and_mtime() {
        let directory = tempfile::tempdir().unwrap();
        let original = directory.path().join("installed.ts");
        let cache = directory.path().join("owned.ts");
        std::fs::write(&original, b"export const original = 1;\n").unwrap();
        std::fs::hard_link(&original, &cache).unwrap();
        let modified = std::fs::metadata(&original).unwrap().modified().unwrap();
        write_if_changed(&cache, b"export const replacement = 'new';\n").unwrap();
        assert_eq!(
            std::fs::read(&original).unwrap(),
            b"export const original = 1;\n"
        );
        assert_eq!(
            std::fs::metadata(&original).unwrap().modified().unwrap(),
            modified
        );
        assert_eq!(
            std::fs::read(&cache).unwrap(),
            b"export const replacement = 'new';\n"
        );
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use super::{super::write_if_changed, replace};
    use std::os::windows::ffi::OsStrExt;

    #[test]
    fn long_build_info_receipt_replacement_detaches_the_leaf() {
        let directory = tempfile::tempdir().unwrap();
        let mut parent = directory.path().to_path_buf();
        // Use the reporter's private-cache shape and a plain DOS path. std
        // accepts it for I/O, while tempfile's raw Win32 persist needs \\?\.
        for part in [
            "vize",
            "canon",
            "private-batch-v1",
            &"f".repeat(64),
            "canon",
            "projects",
            &"c".repeat(64),
            ".vize-buildinfo",
        ] {
            parent.push(part);
        }
        std::fs::create_dir_all(&parent).unwrap();
        let original = directory.path().join("installed.tsbuildinfo");
        let receipt = parent
            .join(vize_carton::cstr!("tsconfig.{}.receipt.tsbuildinfo", "0".repeat(64)).as_str());
        assert!(receipt.as_os_str().encode_wide().count() > 260);
        assert!(!receipt.to_string_lossy().starts_with(r"\\?\"));
        std::fs::write(&original, b"original external build info").unwrap();
        std::fs::hard_link(&original, &receipt).unwrap();
        let modified = std::fs::metadata(&original).unwrap().modified().unwrap();
        // Persistent namespace preparation replaces even unchanged build info
        // to detach an unknown Windows hardlink before the checker writes it.
        replace(&receipt, b"original external build info").unwrap();
        std::fs::write(&receipt, b"checker output").unwrap();
        assert_eq!(
            std::fs::read(&original).unwrap(),
            b"original external build info"
        );
        assert_eq!(
            std::fs::metadata(&original).unwrap().modified().unwrap(),
            modified
        );
        write_if_changed(&receipt, b"new receipt").unwrap();
        assert_eq!(std::fs::read(&receipt).unwrap(), b"new receipt");
        assert_eq!(
            std::fs::read_dir(&parent).unwrap().count(),
            1,
            "no temporary file remains"
        );
    }
}
