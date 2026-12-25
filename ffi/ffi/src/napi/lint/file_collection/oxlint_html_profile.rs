//! Private original HTML selection, not a wrapper or installed acceptance path.
//!
//! Ordering/defaults follow OXC's MIT-licensed `apps/oxlint/src/{lint,walk}.rs`
//! and `crates/oxc_config/src/walk.rs` at c42d6397eab5b2d5bb2bd6746c57bc2a9cad21bd
//! (1.78.0), 0b4e2e67f4193e7ebfcc64982275eb583ae82c83 (1.81.0),
//! 2ae2939bb2fd98796393658b21556b2a2467e047 (1.86.0), and
//! 0601085d91bc88dc2427cac98de5947d074a9ca7 (1.96.0), whose walkers are
//! byte-identical to 1.86.0.
//! Upstream copyright and permission notice: `oxlint_html_profile/OXC_LICENSE`.
//! Matching is performed by the same locked ignore 0.4.33, not copied glob logic.
//! Sorted paths are this internal contract, not Oxlint's parallel report order.

use std::path::{Path, PathBuf};
use vize_shared_lib::{String, ToCompactString};

mod envelope;
mod git_metadata;
mod override_scope;
mod policy;
#[cfg(test)]
mod tests;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) enum HostProfile {
    Oxlint178,
    Oxlint181,
    Oxlint186,
    Oxlint196,
}

impl HostProfile {
    /// 1.96.0 keeps the 1.86.0 walker, ignore matcher and root-config walk.
    pub(crate) fn walks_like_186(self) -> bool {
        matches!(self, Self::Oxlint186 | Self::Oxlint196)
    }

    #[cfg(test)]
    pub(crate) fn source_commit(self) -> &'static str {
        match self {
            Self::Oxlint178 => "c42d6397eab5b2d5bb2bd6746c57bc2a9cad21bd",
            Self::Oxlint181 => "0b4e2e67f4193e7ebfcc64982275eb583ae82c83",
            Self::Oxlint186 => "2ae2939bb2fd98796393658b21556b2a2467e047",
            Self::Oxlint196 => "0601085d91bc88dc2427cac98de5947d074a9ca7",
        }
    }
}

#[derive(Debug)]
pub(crate) struct Request<'a> {
    pub cwd: &'a Path,
    pub literal_target: &'a str,
    pub root_json: &'a Path,
    pub host: HostProfile,
    pub no_ignore: bool,
    /// Original CLI strings in their original order; no glob rewriting here.
    pub cli_ignore_patterns: &'a [String],
    /// A single filename, default `.eslintignore`, as in add_custom_ignore_filename.
    pub custom_ignore_filename: &'a str,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) enum Origin {
    ExplicitFile,
    DirectoryDiscovery,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) enum RootDecision {
    Eligible,
    CliOrCustomExcluded,
    VcsExcluded,
}

#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) struct Original {
    pub path: PathBuf,
    pub cwd_relative: PathBuf,
    pub origin: Origin,
    pub bytes: Vec<u8>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) enum SourceRole {
    RootJson,
    GitIgnore,
    GitInfoExclude,
    CustomIgnore,
    GitMetadata,
}

#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) struct SourceCustody {
    pub path: PathBuf,
    pub role: SourceRole,
    /// None records an absent source, rather than silently dropping authority.
    pub bytes: Option<Vec<u8>>,
}

#[derive(Debug)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) struct Selection {
    pub host: HostProfile,
    /// The exact 1.81 walker also admits targets outside a VCS boundary.
    /// Keep the original 1.78/1.86/1.96 complete serialized packets unchanged.
    #[cfg_attr(test, serde(skip))]
    pub has_vcs_boundary: bool,
    pub cwd: PathBuf,
    pub literal_target: String,
    pub target: PathBuf,
    pub repository: PathBuf,
    pub root_json: PathBuf,
    pub no_ignore: bool,
    pub cli_ignore_patterns: Vec<String>,
    pub custom_ignore_filename: String,
    pub root_decision: RootDecision,
    pub originals: Vec<Original>,
    pub sources: Vec<SourceCustody>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) enum RefusalKind {
    NonPosix,
    InvalidCwd,
    NonLiteralTarget,
    OutsideCwd,
    MissingTarget,
    UnsupportedFileType,
    Symlink,
    MissingGitBoundary,
    LinkedGitMetadata,
    JujutsuMetadata,
    NestedVcs,
    CustomIgnoreFilename,
    ExternalCustomIgnore,
    RootJsonLocation,
    RootJsonSyntax,
    ConfigIdentity,
    ConfigProjection,
    ConfigInheritance,
    ConfigOverrides,
    NestedConfig,
    SuppressionState,
    IgnoreSyntax,
    Io,
    Internal,
    SourceEncoding,
}

#[derive(Debug)]
#[cfg_attr(test, derive(serde::Serialize))]
pub(crate) struct Refusal {
    pub kind: RefusalKind,
    pub path: PathBuf,
    pub details: String,
    /// Preserve bytes of a malformed original authority, when readable.
    pub original_bytes: Option<Vec<u8>>,
}

impl Refusal {
    fn new(kind: RefusalKind, path: &Path, details: impl Into<String>) -> Self {
        Self {
            kind,
            path: path.to_path_buf(),
            details: details.into(),
            original_bytes: None,
        }
    }

    fn io(path: &Path, error: impl std::fmt::Display) -> Self {
        Self::new(RefusalKind::Io, path, error.to_compact_string())
    }
}

/// One existing literal target and explicit regular JSON in cwd. The 1.78/1.86/1.96
/// profiles require a regular Git marker; 1.81 also owns the no-VCS parent chain.
/// No config discovery, inherited or native-original override configs, symlinks, JJ/nested
/// repositories, outside-cwd roots, non-POSIX/non-UTF8 paths, or wildcard targets.
/// This returns HTML custody only; it does not produce any lint diagnostic packet.
pub(crate) fn select(request: Request<'_>) -> Result<Selection, Refusal> {
    select_with_root_decoder(request, |path, bytes| {
        serde_json::from_slice(bytes)
            .map(|value| (value, ()))
            .map_err(|error| Refusal {
                kind: RefusalKind::RootJsonSyntax,
                path: path.to_path_buf(),
                details: error.to_compact_string(),
                original_bytes: Some(bytes.to_vec()),
            })
    })
    .map(|(selection, ())| selection)
}

/// Decode already retained root bytes once for matching and private execution.
pub(crate) fn select_with_root_decoder<T>(
    request: Request<'_>,
    decode: impl FnOnce(&Path, &[u8]) -> Result<(serde_json::Value, T), Refusal>,
) -> Result<(Selection, T), Refusal> {
    select_with_extensions(request, decode, &["html", "htm"])
}

/// The same pinned original-path predicate, restricted to TSRX rather than HTML.
/// Every existing profile refusal remains in force; this does not project configs.
pub(crate) fn select_tsrx(request: Request<'_>, expected: &[u8]) -> Result<Selection, Refusal> {
    select_with_extensions(
        request,
        |path, bytes| {
            if bytes != expected {
                return Err(Refusal::new(
                    RefusalKind::ConfigIdentity,
                    path,
                    "root JSON differs from the original caller snapshot",
                ));
            }
            serde_json::from_slice(bytes)
                .map(|value| (value, ()))
                .map_err(|error| Refusal {
                    kind: RefusalKind::RootJsonSyntax,
                    path: path.to_path_buf(),
                    details: error.to_compact_string(),
                    original_bytes: Some(bytes.to_vec()),
                })
        },
        &["tsrx"],
    )
    .map(|(selection, ())| selection)
}

fn select_with_extensions<T>(
    request: Request<'_>,
    decode: impl FnOnce(&Path, &[u8]) -> Result<(serde_json::Value, T), Refusal>,
    extensions: &[&str],
) -> Result<(Selection, T), Refusal> {
    let admitted = envelope::admit(&request)?;
    let mut selection = Selection {
        host: request.host,
        has_vcs_boundary: admitted.has_vcs_boundary,
        cwd: request.cwd.to_path_buf(),
        literal_target: request.literal_target.to_compact_string(),
        target: admitted.target.clone(),
        repository: admitted.repository,
        root_json: request.root_json.to_path_buf(),
        no_ignore: request.no_ignore,
        cli_ignore_patterns: request.cli_ignore_patterns.to_vec(),
        custom_ignore_filename: request.custom_ignore_filename.to_compact_string(),
        root_decision: RootDecision::Eligible,
        originals: Vec::new(),
        sources: admitted.git_sources,
    };
    // The HTML bridge qualifies this closed subset. TSRX carrier overrides
    // retain their existing refusal until their own effective config is qualified.
    let (config, plan) = policy::root_config(
        &request,
        &mut selection,
        extensions == ["html", "htm"].as_slice(),
        decode,
    )?;
    envelope::record_ancestors(
        &request,
        &admitted.target,
        admitted.git_common.as_deref(),
        &mut selection,
    )?;
    let overrides = policy::cli_overrides(&request)?;
    if !admitted.is_dir
        && policy::explicit_custom_excluded(&request, &selection.target, &overrides)?
    {
        selection.root_decision = RootDecision::CliOrCustomExcluded;
    } else if (admitted.is_dir || request.host == HostProfile::Oxlint178)
        && policy::vcs_root_excluded(&selection)?
    {
        selection.root_decision = RootDecision::VcsExcluded;
    } else {
        policy::walk_originals(
            &request,
            &config,
            overrides,
            admitted.is_dir,
            extensions,
            &mut selection,
        )?;
    }
    selection
        .originals
        .sort_unstable_by(|left, right| left.path.cmp(&right.path));
    selection
        .sources
        .sort_unstable_by(|left, right| (&left.path, left.role).cmp(&(&right.path, right.role)));
    Ok((selection, plan))
}
