//! Private lifetime owner for editor Canon mirrors and their in-memory cache.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime};

use super::types::CorsaBridgeError;
use super::vue_dependencies_alias::{SessionCache, recover_lock};

/// One native TypeScript session owns this private mirror and its live overlay cache.
pub(crate) struct EditorMirrorSession {
    #[cfg(feature = "ambient-project-declarations")]
    pub(super) ambient_declarations: std::sync::OnceLock<()>,
    storage: Result<EditorStorage, vize_carton::String>,
    cache: Mutex<SessionCache>,
    /// The workspace preparation in flight, shared by equal requests.
    preparing: Mutex<Option<Preparation>>,
    /// Wakes the disk sweep thread when the client cannot watch files.
    pub(super) sweeper: Mutex<Option<std::sync::mpsc::SyncSender<()>>>,
    #[expect(
        clippy::disallowed_types,
        reason = "immutable snapshots are shared by editor owners"
    )]
    compiler_configuration: Option<std::sync::Arc<crate::CompilerConfigurationSnapshot>>,
}

struct EditorStorage {
    // Remove the directory before releasing its lifetime lock.
    directory: Option<tempfile::TempDir>,
    _lifetime_lock: File,
    retain_after_failure: AtomicBool,
    retention_armed: AtomicBool,
}

/// One preparation identity and the signal its worker thread resolves.
pub(in crate::corsa_bridge) type Preparation = (
    u64,
    futures::future::Shared<futures::channel::oneshot::Receiver<()>>,
);

impl EditorMirrorSession {
    pub(crate) fn new() -> Self {
        Self::with_compiler_configuration(None)
    }

    #[expect(
        clippy::disallowed_types,
        reason = "immutable snapshots are shared by editor owners"
    )]
    pub(crate) fn with_compiler_configuration(
        compiler_configuration: Option<std::sync::Arc<crate::CompilerConfigurationSnapshot>>,
    ) -> Self {
        let storage = create_storage().map_err(|error| {
            vize_carton::cstr!("failed to create private editor mirror storage: {error}")
        });
        Self {
            #[cfg(feature = "ambient-project-declarations")]
            ambient_declarations: std::sync::OnceLock::new(),
            storage,
            cache: Mutex::new(SessionCache::default()),
            preparing: Mutex::new(None),
            sweeper: Mutex::new(None),
            compiler_configuration,
        }
    }

    /// Immutable compiler settings belong to the admitted editor owner.
    #[expect(clippy::disallowed_types, reason = "shared compiler configuration")]
    pub(crate) fn compiler_configuration(
        &self,
    ) -> Option<&std::sync::Arc<crate::CompilerConfigurationSnapshot>> {
        self.compiler_configuration.as_ref()
    }

    pub(crate) fn root(&self) -> Result<&Path, CorsaBridgeError> {
        let storage = self
            .storage
            .as_ref()
            .map_err(|error| CorsaBridgeError::CommunicationError(error.clone()))?;
        storage
            .directory
            .as_ref()
            .map(tempfile::TempDir::path)
            .ok_or_else(|| {
                CorsaBridgeError::CommunicationError("editor mirror storage was retired".into())
            })
    }

    /// An incomplete native retirement can still be reading these exact files.
    /// This flag is sticky even if a later cleanup attempt appears successful.
    pub(in crate::corsa_bridge) fn retain_after_failed_shutdown(&self) {
        // Both physical bridge entrypoints must arm first. An unarmed mirror
        // is still pre-native (or has completed normal cleanup), so it must not
        // acquire an invented unknown-live retention claim.
        if let Ok(storage) = &self.storage
            && storage.retention_armed.load(Ordering::Acquire)
        {
            storage.retain_after_failure.store(true, Ordering::Release);
        }
    }

    /// Both bridge factories call this on their owning worker before physical
    /// startup. Failure is still an unstarted admission, never unknown-live.
    pub(in crate::corsa_bridge) fn arm_retention_before_startup(
        &self,
    ) -> Result<(), CorsaBridgeError> {
        let storage = self
            .storage
            .as_ref()
            .map_err(|error| CorsaBridgeError::CommunicationError(error.clone()))?;
        if storage.retention_armed.load(Ordering::Acquire) {
            return Ok(());
        }
        let root = self.root()?;
        let outcome = (|| -> std::io::Result<()> {
            let mut marker = OpenOptions::new()
                .create_new(true)
                .write(true)
                .open(root.join(RETAINED_FAILURE))?;
            marker.write_all(b"unknown native retirement\n")?;
            marker.sync_all()?;
            #[cfg(unix)]
            File::open(root)?.sync_all()?;
            Ok(())
        })();
        outcome.map_err(|error| {
            CorsaBridgeError::CommunicationError(vize_carton::cstr!(
                "Failed to arm editor mirror retention: {error}"
            ))
        })?;
        storage.retention_armed.store(true, Ordering::Release);
        Ok(())
    }

    pub(in crate::corsa_bridge) fn cache(&self) -> MutexGuard<'_, SessionCache> {
        recover_lock(&self.cache)
    }

    pub(in crate::corsa_bridge) fn preparing(&self) -> MutexGuard<'_, Option<Preparation>> {
        recover_lock(&self.preparing)
    }

    pub(in crate::corsa_bridge) fn trust_watched_disk_inputs(&self) {
        self.cache().trust_watched_disk_inputs();
    }

    pub(in crate::corsa_bridge) fn invalidate_disk_inputs(&self) {
        self.cache().invalidate_disk_inputs();
    }

    pub(crate) fn clear(&self) {
        if self
            .storage
            .as_ref()
            .is_ok_and(|storage| storage.retain_after_failure.load(Ordering::Acquire))
        {
            return;
        }
        self.cache().clear();
        let Ok(root) = self.root() else {
            return;
        };
        let Ok(entries) = std::fs::read_dir(root) else {
            return;
        };
        for entry in entries.flatten() {
            if entry.file_name() == ".session.lock" {
                continue;
            }
            let path = entry.path();
            if entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                let _ = std::fs::remove_dir_all(path);
            } else {
                let _ = std::fs::remove_file(path);
            }
        }
        if let Ok(storage) = &self.storage {
            storage.retention_armed.store(false, Ordering::Release);
        }
    }
}

const RETAINED_FAILURE: &str = ".retained-after-failed-shutdown";
const LIFETIME_LOCK: &str = ".session.lock";

impl Drop for EditorStorage {
    fn drop(&mut self) {
        let Some(directory) = self.directory.take() else {
            return;
        };
        // A stopping server waits for a removal in progress, so process exit
        // cannot cut it short.
        let _owned = idle_retirement::unregister(directory.path());
        if self.retain_after_failure.load(Ordering::Acquire) {
            // The marker was created and flushed before either physical
            // factory could enter. Drop performs no fallible marker write.
            let retained = directory.keep();
            tracing::warn!(path = %retained.display(), "retaining editor mirror after incomplete native shutdown");
        } else {
            drop(directory);
        }
    }
}

mod idle_retirement;
#[cfg(test)]
mod idle_retirement_tests;
#[cfg(test)]
mod owner_process_tests;
#[cfg(test)]
mod retained_tests;
mod storage_root;
pub(crate) use storage_root::create_user_temporary_root;
use storage_root::sessions_base;

impl Default for EditorMirrorSession {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
pub(crate) fn fallback_editor_session() -> &'static EditorMirrorSession {
    thread_local! {
        static SESSION: &'static EditorMirrorSession =
            Box::leak(Box::new(EditorMirrorSession::new()));
    }
    SESSION.with(|session| *session)
}

/// Remove this process's editor sessions that shutdown left empty. Call it
/// once the server has stopped; a session still in use or kept after a failed
/// native shutdown is never touched.
pub fn retire_idle_editor_sessions() {
    idle_retirement::retire_idle_in(&sessions_base());
}

/// True for a file in any editor session's private mirror tree. Those files
/// are generated checker inputs, never a location an editor client can open.
pub fn is_editor_mirror_path(path: &Path) -> bool {
    static BASE: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();
    let base = BASE.get_or_init(sessions_base);
    path.starts_with(base) || vize_carton::path::canonicalize_non_verbatim(path).starts_with(base)
}

fn create_storage() -> std::io::Result<EditorStorage> {
    create_storage_in(&storage_root::create_sessions_base()?)
}

fn create_storage_in(base: &Path) -> std::io::Result<EditorStorage> {
    // Held until the new session holds its own lifetime lock.
    let gc = GcLock::acquire(base)?;
    gc.reap_abandoned_sessions();
    let directory = tempfile::Builder::new()
        .prefix("session-")
        .tempdir_in(base)?;
    let lifetime_lock = open_lock(&directory.path().join(LIFETIME_LOCK))?;
    lifetime_lock.lock()?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(directory.path(), std::fs::Permissions::from_mode(0o700))?;
    }
    idle_retirement::register(directory.path());
    Ok(EditorStorage {
        directory: Some(directory),
        _lifetime_lock: lifetime_lock,
        retain_after_failure: AtomicBool::new(false),
        retention_armed: AtomicBool::new(false),
    })
}

fn open_lock(path: &Path) -> std::io::Result<File> {
    let mut options = OpenOptions::new();
    options.create(true).read(true).truncate(false).write(true);
    // A lock is a file of this storage, never a link out of it.
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600).custom_flags(libc::O_NOFOLLOW);
    }
    options.open(path)
}

// A stale directory entry must never recreate a lock during owner cleanup.
fn open_existing_session_lock(path: &Path) -> std::io::Result<File> {
    OpenOptions::new().read(true).write(true).open(path)
}

/// The sessions base's GC lock. Sweeping requires it, so a sweep can never
/// see a session between its directory and its locked lifetime lock (#11500).
struct GcLock<'base> {
    base: &'base Path,
    _lock: File,
}

impl<'base> GcLock<'base> {
    fn acquire(base: &'base Path) -> std::io::Result<Self> {
        let lock = open_lock(&base.join(".gc.lock"))?;
        lock.lock()?;
        Ok(Self { base, _lock: lock })
    }

    fn reap_abandoned_sessions(&self) {
        let base = self.base;
        const LEGACY_GRACE: Duration = Duration::from_secs(24 * 60 * 60);
        let Ok(entries) = std::fs::read_dir(base) else {
            return;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !entry.file_type().is_ok_and(|kind| kind.is_dir())
                || !entry.file_name().to_string_lossy().starts_with("session-")
            {
                continue;
            }
            // No lock/PID inference can prove an unknown native reader stopped.
            if path.join(RETAINED_FAILURE).exists() {
                continue;
            }
            let lock_path = path.join(".session.lock");
            if lock_path.exists() {
                if let Ok(lock) = open_existing_session_lock(&lock_path)
                    && lock.try_lock().is_ok()
                {
                    self.reap_unlocked_session(&path, lock);
                }
            } else if legacy_session_expired(&path, LEGACY_GRACE) {
                let _ = std::fs::remove_dir_all(path);
            }
        }
    }

    fn reap_unlocked_session(&self, path: &Path, _lifetime_lock: File) {
        // The owner can arm retention after the sweep's first marker check,
        // then release its lifetime lock after an incomplete native shutdown.
        // Recheck while holding that lock before removing any generated input.
        if !path.join(RETAINED_FAILURE).exists() {
            let _ = std::fs::remove_dir_all(path);
        }
    }
}

fn legacy_session_expired(path: &Path, grace: Duration) -> bool {
    std::fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|modified| SystemTime::now().duration_since(modified).ok())
        .is_some_and(|age| age >= grace)
}

#[cfg(test)]
mod tests {
    use super::{EditorMirrorSession, GcLock, is_editor_mirror_path, open_lock};

    #[test]
    fn mirror_paths_are_recognized_only_inside_session_storage() {
        let session = EditorMirrorSession::new();
        let mirrored = session.root().unwrap().join("projects/p/App.art.vue.ts");
        std::fs::create_dir_all(mirrored.parent().unwrap()).unwrap();
        std::fs::write(&mirrored, "export {}\n").unwrap();
        assert!(is_editor_mirror_path(&mirrored));
        let authored = tempfile::tempdir().unwrap();
        let authored = authored.path().join("App.art.vue.ts");
        std::fs::write(&authored, "export {}\n").unwrap();
        assert!(!is_editor_mirror_path(&authored));
    }

    #[test]
    fn sessions_own_distinct_private_roots() {
        let first = EditorMirrorSession::new();
        let second = EditorMirrorSession::new();
        assert_ne!(first.root().unwrap(), second.root().unwrap());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                std::fs::metadata(first.root().unwrap())
                    .unwrap()
                    .permissions()
                    .mode()
                    & 0o777,
                0o700
            );
        }

        let relative = std::path::Path::new("projects/same-config/src/Host.vue.ts");
        let first_host = first.root().unwrap().join(relative);
        let second_host = second.root().unwrap().join(relative);
        std::fs::create_dir_all(first_host.parent().unwrap()).unwrap();
        std::fs::create_dir_all(second_host.parent().unwrap()).unwrap();
        std::fs::write(&first_host, "export const overlay = 'first'\n").unwrap();
        std::fs::write(&second_host, "export const overlay = 'second'\n").unwrap();
        assert_eq!(
            std::fs::read_to_string(&first_host).unwrap(),
            "export const overlay = 'first'\n"
        );
        assert_eq!(
            std::fs::read_to_string(&second_host).unwrap(),
            "export const overlay = 'second'\n"
        );
    }

    #[test]
    fn startup_reaps_abandoned_sessions_but_keeps_live_owners() {
        let base = tempfile::tempdir().unwrap();
        let abandoned = base.path().join("session-abandoned");
        let live = base.path().join("session-live");
        std::fs::create_dir(&abandoned).unwrap();
        std::fs::create_dir(&live).unwrap();
        std::fs::write(abandoned.join("payload"), "stale").unwrap();
        std::fs::write(live.join("payload"), "live").unwrap();
        drop(open_lock(&abandoned.join(".session.lock")).unwrap());
        let live_lock = open_lock(&live.join(".session.lock")).unwrap();
        live_lock.lock().unwrap();

        GcLock::acquire(base.path())
            .unwrap()
            .reap_abandoned_sessions();

        assert!(!abandoned.exists());
        assert!(live.is_dir());
    }
}
