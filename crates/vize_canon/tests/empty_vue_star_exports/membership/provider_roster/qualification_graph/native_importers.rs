//! Exact native importer predecessor edges; ordinary provider admission is unchanged.
use super::{Checked, Value};

pub(super) fn authorize(
    previous: &Value,
    lock: &[u8],
    package: &[u8],
) -> Option<Checked<Option<Value>>> {
    if let Some(previous_lock) =
        crate::package_task_history::before_native_runtime_importer("pnpm-lock.yaml", lock)
    {
        return Some((|| {
            let predecessor = super::authorize(previous, &previous_lock, package)?
                .ok_or("the native runtime importer requires a qualified predecessor")?;
            let successor = crate::package_task_history::native_runtime_qualification_successor;
            successor(&predecessor, &previous_lock, lock).map(Some)
        })());
    }
    if let Some(previous_lock) =
        crate::package_task_history::before_native_host_importer("pnpm-lock.yaml", lock)
    {
        return Some((|| {
            let predecessor = super::authorize(previous, &previous_lock, package)?
                .ok_or("the native host importer requires a qualified predecessor")?;
            let successor = crate::package_task_history::native_host_qualification_successor;
            successor(&predecessor, &previous_lock, lock).map(Some)
        })());
    }
    None
}
