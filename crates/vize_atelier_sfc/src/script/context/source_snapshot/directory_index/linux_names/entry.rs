use std::ffi::CStr;

/// Borrow only the NUL-terminated name, not the imaginary fixed-size array.
///
/// # Safety
/// `entry` must point through the first byte of a valid, NUL-terminated name.
/// Its stream must keep those bytes alive and unchanged for the returned borrow.
pub(super) unsafe fn entry_name<'stream>(entry: *const libc::dirent) -> &'stream CStr {
    // SAFETY: the caller supplies the live name. A dirent allocation may be
    // shorter than its declared d_name array; raw field projection borrows
    // neither that whole array nor the whole dirent.
    unsafe { CStr::from_ptr((&raw const (*entry).d_name).cast()) }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_short_directory_record_does_not_borrow_the_declared_array() {
        let name = b"x\xff.ts\0";
        let offset = std::mem::offset_of!(libc::dirent, d_name);
        let words = (offset + name.len()).div_ceil(std::mem::size_of::<u64>());
        let mut storage = vec![0_u64; words];
        assert!(std::mem::size_of_val(storage.as_slice()) < std::mem::size_of::<libc::dirent>());
        assert!(std::mem::align_of::<libc::dirent>() <= std::mem::align_of::<u64>());
        let entry = storage.as_mut_ptr().cast::<libc::dirent>();
        // SAFETY: the aligned allocation has exactly the prefix and name,
        // including NUL, but intentionally lacks the full declared array.
        unsafe {
            std::ptr::copy_nonoverlapping(
                name.as_ptr(),
                entry.cast::<u8>().add(offset),
                name.len(),
            );
            assert_eq!(super::entry_name(entry).to_bytes(), &name[..name.len() - 1]);
        }
    }
}
