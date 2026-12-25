//! Qualify the installed SDK once when a mapper project opens.
//!
//! The snapshot is generated from the native consumer list and TypeScript's
//! module exports, including conditional entry points and private dependencies.
//! Comparing the complete declaration closure avoids parsing SDK types per SFC
//! and prevents ignored scaffold diagnostics from turning a missing type into any.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use vize_shared_lib::{FxHashMap, String as CompactString, append};
use vize_typechecker_generator::virtual_ts::SHARED_VIRTUAL_TYPE_EXPORTS;

use super::file_digest::file_digest;

#[derive(Default)]
pub(super) struct HelperCapability {
    pub core_types: bool,
    pub virtual_module: bool,
    pub watched_files: Vec<CompactString>,
    pub fingerprint: CompactString,
    pub resolution_error: Option<CompactString>,
    /// Where a source file's own lookups reach both admitted packages.
    pub scope: Option<HelperScope>,
}

/// How long a directory's installs stand: a burst of transforms asks the
/// filesystem once per directory, and a nearer install that appears is seen
/// by the next transform after this.
pub(super) const INSTALLS_MAX_AGE: Duration = Duration::from_secs(1);

/// The admitted packages, as a source file's own lookups must find them.
/// Every transform of the project shares them.
#[expect(
    clippy::disallowed_types,
    reason = "a queued transform outlives the registry entry it was admitted under"
)]
#[derive(Clone, Debug)]
pub(super) struct HelperScope(std::sync::Arc<AdmittedPackages>);

#[derive(Debug)]
struct AdmittedPackages {
    /// `vize`, then `vue`.
    packages: [InstalledPackage; 2],
    /// TypeScript then identifies a package by the path that reached it.
    preserve_symlinks: bool,
    /// What directories install, and when the filesystem was asked.
    installs: Mutex<FxHashMap<PathBuf, (Instant, Installs)>>,
}

/// Whether a directory's own install of each package is the admitted one, or
/// `None` where it has none and the lookup goes on to the parent directory.
type Installs = [Option<bool>; 2];

#[derive(Debug)]
struct InstalledPackage {
    name: &'static str,
    /// The `node_modules/<name>` directory the tsconfig's lookup found.
    logical: PathBuf,
    canonical: PathBuf,
}

impl HelperScope {
    fn new(packages: [InstalledPackage; 2], preserve_symlinks: bool) -> Self {
        let mut installs = FxHashMap::default();
        // The tsconfig's own lookup has just answered for this directory.
        let [sdk, vue] = &packages;
        if sdk.logical.parent() == vue.logical.parent()
            && let Some(owner) = sdk.logical.parent().and_then(Path::parent)
            && is_probed(owner)
        {
            installs.insert(owner.to_path_buf(), (Instant::now(), [Some(true); 2]));
        }
        let packages = AdmittedPackages {
            packages,
            preserve_symlinks,
            installs: Mutex::new(installs),
        };
        Self(packages.into())
    }

    /// Whether TypeScript resolves `vize` and `vue` from `file` to the
    /// admitted packages. It resolves a generated import from the SFC, so
    /// the nearest install above the file decides, not the tsconfig's.
    pub fn admits(&self, file: &Path) -> bool {
        self.admits_at(file, Instant::now())
    }

    pub(super) fn admits_at(&self, file: &Path, now: Instant) -> bool {
        let Some(directory) = file.parent().filter(|_| file.is_absolute()) else {
            return false;
        };
        let mut nearest: Installs = [None; 2];
        for ancestor in directory.ancestors() {
            let installs = self.0.installs_of(ancestor, now);
            for (nearest, installed) in nearest.iter_mut().zip(installs) {
                *nearest = nearest.or(installed);
            }
            if nearest.iter().all(Option::is_some) {
                break;
            }
        }
        nearest == [Some(true); 2]
    }
}

impl AdmittedPackages {
    fn installs_of(&self, directory: &Path, now: Instant) -> Installs {
        let known = self.lock().get(directory).copied();
        if let Some((asked, installs)) = known
            && now.saturating_duration_since(asked) < INSTALLS_MAX_AGE
        {
            return installs;
        }
        let installs = self.read_installs(directory);
        self.lock().insert(directory.to_path_buf(), (now, installs));
        installs
    }

    fn lock(&self) -> MutexGuard<'_, FxHashMap<PathBuf, (Instant, Installs)>> {
        self.installs.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn read_installs(&self, directory: &Path) -> Installs {
        if !is_probed(directory) {
            return [None; 2];
        }
        let node_modules = directory.join("node_modules");
        if std::fs::symlink_metadata(&node_modules).is_err() {
            return [None; 2];
        }
        self.packages.each_ref().map(|package| {
            let installed = node_modules.join(package.name);
            std::fs::symlink_metadata(&installed).ok()?;
            // A nearer directory without a manifest can still supply a subpath
            // declaration, so it ends the search instead of deferring to an ancestor.
            Some(
                std::fs::metadata(installed.join("package.json")).is_ok()
                    && package.is_at(&installed, self.preserve_symlinks),
            )
        })
    }
}

impl InstalledPackage {
    fn is_at(&self, installed: &Path, preserve_symlinks: bool) -> bool {
        if preserve_symlinks {
            installed == self.logical
        } else {
            std::fs::canonicalize(installed).ok().as_ref() == Some(&self.canonical)
        }
    }
}

/// TypeScript does not probe `node_modules/node_modules`.
fn is_probed(directory: &Path) -> bool {
    directory
        .file_name()
        .is_none_or(|last| last != "node_modules")
}

#[derive(Deserialize)]
struct Contract {
    schema: u32,
    consumers: Vec<CompactString>,
    modules: Vec<Module>,
}

#[derive(Deserialize)]
struct Module {
    subpath: CompactString,
    exports: Value,
    files: Vec<Declaration>,
}

#[derive(Deserialize)]
struct Declaration {
    path: CompactString,
    sha256: CompactString,
}

fn contract() -> Option<&'static Contract> {
    static CONTRACT: OnceLock<Option<Contract>> = OnceLock::new();
    CONTRACT
        .get_or_init(|| {
            let contract: Contract = serde_json::from_str(include_str!("helper-abi.json")).ok()?;
            let consumers_match = contract.consumers.len() == SHARED_VIRTUAL_TYPE_EXPORTS.len()
                && SHARED_VIRTUAL_TYPE_EXPORTS.iter().all(|name| {
                    contract
                        .consumers
                        .iter()
                        .any(|consumer| consumer.as_str() == *name)
                });
            (contract.schema == 1 && consumers_match).then_some(contract)
        })
        .as_ref()
}

pub(super) fn installed_helpers(
    config_file_name: &Path,
    compiler_options: &Value,
) -> HelperCapability {
    let mut capability = HelperCapability::default();
    let Some(project_directory) = config_file_name.parent() else {
        return capability;
    };
    let mut fingerprint = Sha256::new();
    if !supports_sdk_resolution(
        config_file_name,
        compiler_options,
        &mut capability.watched_files,
        &mut fingerprint,
    ) {
        capability.fingerprint = digest_hex(&fingerprint.finalize());
        return capability;
    }
    let Some((manifest_path, package_identity)) = locate_node_package(
        project_directory,
        "vize",
        &mut capability.watched_files,
        &mut fingerprint,
    ) else {
        capability.fingerprint = digest_hex(&fingerprint.finalize());
        return capability;
    };
    let Some(package) = manifest_path.parent() else {
        return capability;
    };
    let Some(contract) = contract() else {
        return capability;
    };
    let manifest_bytes = std::fs::read(&manifest_path).ok();
    fingerprint.update(package_identity.to_string_lossy().as_bytes());
    fingerprint.update(manifest_bytes.as_deref().unwrap_or_default());
    // Watch missing declarations too: repairing an incomplete install must
    // invalidate the project settings, rather than retain an earlier fallback.
    let declarations = verify_declarations(
        contract,
        package,
        &mut capability.watched_files,
        &mut fingerprint,
    );
    // TypeScript normally resolves package imports through their real path.
    // A pnpm package's peer dependencies belong to that physical package, not
    // to the project's logical node_modules symlink. preserveSymlinks opts in
    // to the latter authority for both TypeScript and this capability gate.
    let preserve_symlinks = compiler_options.get("preserveSymlinks") == Some(&Value::Bool(true));
    let helper_root = if preserve_symlinks {
        package
    } else {
        package_identity.as_path()
    };
    let project_vue = locate_node_package(
        project_directory,
        "vue",
        &mut capability.watched_files,
        &mut fingerprint,
    );
    let helper_vue = resolve_node_package(
        helper_root,
        "vue",
        &mut capability.watched_files,
        &mut fingerprint,
    );
    let same_vue = project_vue
        .as_ref()
        .zip(helper_vue.as_ref())
        .is_some_and(|((_, project_vue), helper_vue)| project_vue == helper_vue);
    let manifest =
        manifest_bytes.and_then(|contents| serde_json::from_slice::<Value>(&contents).ok());
    let qualified = |subpath: &str| {
        manifest
            .as_ref()
            .is_some_and(|manifest| manifest.get("typesVersions").is_none())
            && contract.modules.iter().any(|module| {
                module.subpath == subpath
                    && manifest.as_ref().and_then(|manifest| {
                        manifest
                            .get("exports")
                            .and_then(|exports| exports.get(subpath))
                    }) == Some(&module.exports)
                    && module
                        .files
                        .iter()
                        .all(|file| declarations.get(file.path.as_str()) == Some(&true))
            })
    };
    if project_vue.is_some() && helper_vue.is_none() && qualified("./content-mapper-helpers") {
        capability.resolution_error = Some(vize_shared_lib::cstr!(
            "Cannot resolve vue from the installed Vize SDK at {}. Install vue alongside vize, or install vize in the project being checked. The Vize SDK declarations cannot be loaded safely from this installation.",
            helper_root.display()
        ));
    }
    capability.core_types = same_vue && qualified("./content-mapper-helpers");
    capability.virtual_module = capability.core_types
        && qualified("./virtual-ts")
        && qualified("./virtual-ts-checker")
        && qualified("./virtual-ts-checker-strict");
    capability.scope = capability
        .core_types
        .then(|| {
            let (vue_manifest, vue) = project_vue.as_ref()?;
            let sdk = InstalledPackage {
                name: "vize",
                logical: package.to_path_buf(),
                canonical: package_identity.clone(),
            };
            let vue = InstalledPackage {
                name: "vue",
                logical: vue_manifest.parent()?.to_path_buf(),
                canonical: vue.clone(),
            };
            Some(HelperScope::new([sdk, vue], preserve_symlinks))
        })
        .flatten();
    if capability.scope.is_none() {
        capability.core_types = false;
        capability.virtual_module = false;
    }
    fingerprint.update([
        u8::from(capability.core_types),
        u8::from(capability.virtual_module),
    ]);
    capability.fingerprint = digest_hex(&fingerprint.finalize());
    capability
}

fn digest_hex(bytes: &[u8]) -> CompactString {
    let mut hex = CompactString::with_capacity(bytes.len() * 2);
    for byte in bytes {
        append!(hex, "{byte:02x}");
    }
    hex
}

/// Qualify only resolution profiles represented by the generated contract.
/// User aliases must not redirect generated imports to an unchecked module.
fn supports_sdk_resolution(
    config_file_name: &Path,
    compiler_options: &Value,
    watched_files: &mut Vec<CompactString>,
    fingerprint: &mut Sha256,
) -> bool {
    const IMPORTS: &[&str] = &[
        "vize/content-mapper-helpers",
        "vize/virtual-ts",
        "vize/virtual-ts-checker",
        "vize/virtual-ts-checker-strict",
    ];
    if compiler_options.get("noResolve") == Some(&Value::Bool(true)) {
        return false;
    }
    if let Some(suffixes) = compiler_options.get("moduleSuffixes")
        && suffixes != &serde_json::json!([""])
    {
        return false;
    }
    if compiler_options.get("paths").is_some() || compiler_options.get("baseUrl").is_some() {
        let Some(per_import) = vize_typechecker_input::imports_aliases::mapper_override_candidates(
            config_file_name,
            compiler_options,
            IMPORTS,
        ) else {
            return false;
        };
        for candidates in per_import {
            for candidate in candidates {
                let Some(parent) = candidate.parent() else {
                    return false;
                };
                watched_files.push(CompactString::from(candidate.to_string_lossy().as_ref()));
                watched_files.push(CompactString::from(parent.to_string_lossy().as_ref()));
                fingerprint.update(candidate.to_string_lossy().as_bytes());
                fingerprint.update(b"\0");
                // A missing parent excludes every TypeScript file/extension and
                // package condition. An existing parent remains unqualified;
                // this is a negative proof, not another module resolver.
                match std::fs::metadata(parent) {
                    Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
                        fingerprint.update(b"missing-parent\0");
                    }
                    _ => return false,
                }
            }
        }
    }
    true
}

/// Hash every contracted declaration once and record whether it matches.
fn verify_declarations<'a>(
    contract: &'a Contract,
    package: &Path,
    watched_files: &mut Vec<CompactString>,
    fingerprint: &mut Sha256,
) -> FxHashMap<&'a str, bool> {
    let mut declarations = FxHashMap::default();
    for module in &contract.modules {
        for declaration in &module.files {
            declarations
                .entry(declaration.path.as_str())
                .or_insert_with(|| {
                    fingerprint.update(declaration.path.as_bytes());
                    let path = package.join(declaration.path.as_str());
                    watched_files.push(CompactString::from(path.to_string_lossy().as_ref()));
                    match file_digest(&path) {
                        Some(digest) => {
                            fingerprint.update(digest);
                            digest_hex(&digest) == declaration.sha256
                        }
                        None => {
                            fingerprint.update(b"missing");
                            false
                        }
                    }
                });
        }
    }
    declarations
}

fn resolve_node_package(
    from: &Path,
    package: &str,
    watched_files: &mut Vec<CompactString>,
    fingerprint: &mut Sha256,
) -> Option<PathBuf> {
    locate_node_package(from, package, watched_files, fingerprint).map(|(_, canonical)| canonical)
}

/// Return the logical manifest path and the canonical package directory.
fn locate_node_package(
    from: &Path,
    package: &str,
    watched_files: &mut Vec<CompactString>,
    fingerprint: &mut Sha256,
) -> Option<(PathBuf, PathBuf)> {
    from.ancestors().find_map(|directory| {
        let candidate = directory
            .join("node_modules")
            .join(package)
            .join("package.json");
        watched_files.push(CompactString::from(candidate.to_string_lossy().as_ref()));
        fingerprint.update(candidate.to_string_lossy().as_bytes());
        fingerprint.update(b"\0");
        // A missing candidate costs one stat, not a realpath of every
        // ancestor; stat and realpath fail for the same unresolvable paths.
        let Some(manifest) = std::fs::metadata(&candidate)
            .ok()
            .and_then(|_| vize_typechecker_input::read_scope::canonicalize(&candidate).ok())
        else {
            fingerprint.update(b"missing\0");
            return None;
        };
        // The package directory owns relative type/dependency resolution. A
        // package.json file may itself be a symlink to unrelated metadata.
        let identity =
            vize_typechecker_input::read_scope::canonicalize(candidate.parent()?).ok()?;
        watched_files.push(CompactString::from(manifest.to_string_lossy().as_ref()));
        fingerprint.update(manifest.to_string_lossy().as_bytes());
        fingerprint.update(b"\0");
        fingerprint.update(identity.to_string_lossy().as_bytes());
        fingerprint.update(b"\0");
        if let Some(digest) = file_digest(&manifest) {
            fingerprint.update(digest);
        }
        Some((candidate, identity))
    })
}
