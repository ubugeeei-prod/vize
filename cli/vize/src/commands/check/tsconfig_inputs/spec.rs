//! Data types describing the resolved `tsconfig.json` input configuration.

use std::path::{Path, PathBuf};

use vize_typechecker::batch::{TsconfigWildcard, TsconfigWildcardUsage};

#[derive(Debug, Clone, Default)]
pub(super) struct TsconfigInputSpec {
    pub(super) files: Vec<RelativePathSpec>,
    pub(super) includes: Vec<GlobSpec>,
    pub(super) excludes: Vec<GlobSpec>,
    pub(super) has_files: bool,
    pub(super) has_includes: bool,
    pub(super) has_excludes: bool,
    /// The merged `compilerOptions.allowJs` value for this project.
    pub(super) allow_js: Option<bool>,
    /// The merged `compilerOptions.checkJs` value for this project.
    pub(super) check_js: Option<bool>,
    /// `compilerOptions.outDir`, as a glob over the directory it resolves to.
    pub(super) out_dir_exclude: Option<GlobSpec>,
    /// `compilerOptions.declarationDir`, likewise.
    pub(super) declaration_dir_exclude: Option<GlobSpec>,
    /// The config itself lists project `references`. Never inherited
    /// through `extends`; it only steers how much work a walk does.
    pub(super) declares_references: bool,
}

impl TsconfigInputSpec {
    pub(super) fn apply_extended(&mut self, extended: Self) {
        if extended.has_files {
            self.files = extended.files;
            self.has_files = true;
        }
        if extended.has_includes {
            self.includes = extended.includes;
            self.has_includes = true;
        }
        if extended.has_excludes {
            self.excludes = extended.excludes;
            self.has_excludes = true;
        }
        // Both are ordinary compiler options, so an extending config that does
        // not restate them keeps the base's value.
        if extended.out_dir_exclude.is_some() {
            self.out_dir_exclude = extended.out_dir_exclude;
        }
        if extended.declaration_dir_exclude.is_some() {
            self.declaration_dir_exclude = extended.declaration_dir_exclude;
        }
        if extended.allow_js.is_some() {
            self.allow_js = extended.allow_js;
        }
        if extended.check_js.is_some() {
            self.check_js = extended.check_js;
        }
    }

    /// Whether `tsc` reads JavaScript here: `checkJs` implies `allowJs`.
    pub(super) fn allows_javascript(&self) -> bool {
        self.allow_js.or(self.check_js).unwrap_or(false)
    }

    /// The `exclude` specs in force for this project.
    ///
    /// `tsc` has no `node_modules` / `bower_components` / `jspm_packages`
    /// default `exclude`: it rejects those three names from *wildcard* `include`
    /// segments instead (see [`super::implicit_exclude`]), which is why a
    /// literal include segment naming one of them stays a program root. The real
    /// default is `[outDir, declarationDir]`, applied only when neither the
    /// config nor anything it extends declares an `exclude` of its own — an
    /// explicit `exclude`, including `[]`, replaces it wholesale (#3395).
    pub(super) fn effective_excludes(&self) -> Vec<GlobSpec> {
        if self.has_excludes {
            return self.excludes.clone();
        }
        self.out_dir_exclude
            .iter()
            .chain(self.declaration_dir_exclude.iter())
            .cloned()
            .collect()
    }
}

#[derive(Debug, Clone, Default)]
pub(crate) struct TsconfigDeclarationOptions {
    pub(crate) declaration_dir: Option<PathBuf>,
    pub(crate) out_dir: Option<PathBuf>,
    pub(crate) declaration_map: Option<bool>,
}

impl TsconfigDeclarationOptions {
    pub(super) fn apply_extended(&mut self, extended: Self) {
        if extended.declaration_dir.is_some() {
            self.declaration_dir = extended.declaration_dir;
        }
        if extended.out_dir.is_some() {
            self.out_dir = extended.out_dir;
        }
        if extended.declaration_map.is_some() {
            self.declaration_map = extended.declaration_map;
        }
    }

    pub(crate) fn output_dir(&self) -> Option<&Path> {
        self.declaration_dir.as_deref().or(self.out_dir.as_deref())
    }
}

#[derive(Debug, Clone)]
pub(super) struct RelativePathSpec {
    base_dir: PathBuf,
    value: std::string::String,
}

impl RelativePathSpec {
    pub(super) fn new(base_dir: &Path, value: &str) -> Self {
        Self {
            base_dir: base_dir.to_path_buf(),
            value: value.replace('\\', "/"),
        }
    }

    pub(super) fn resolve(&self) -> PathBuf {
        self.base_dir.join(&self.value)
    }
}

/// One tsconfig `include` or `exclude` entry, matched with Canon's
/// TypeScript semantics so collection and ownership agree (#10819).
#[derive(Debug, Clone)]
pub(super) struct GlobSpec(TsconfigWildcard, bool);

/// The CLI keeps its platform policy: only Windows folds case.
const CASE_SENSITIVE: bool = !cfg!(windows);

impl GlobSpec {
    pub(super) fn include(config_dir: &Path, value: &str) -> Option<Self> {
        TsconfigWildcard::new(config_dir, value, TsconfigWildcardUsage::Include)
            .map(|wildcard| Self(wildcard, names_hidden_segment_after_wildcard(value)))
    }

    pub(super) fn exclude(config_dir: &Path, value: &str) -> Option<Self> {
        TsconfigWildcard::new(config_dir, value, TsconfigWildcardUsage::Exclude)
            .map(|wildcard| Self(wildcard, false))
    }

    /// Whether a literal dot-directory segment follows a wildcard segment
    /// (`apps/*/.nuxt/**/*.d.ts`), so the hidden directories it reaches are
    /// found only by walking the wildcard part.
    pub(super) fn names_hidden_segment_after_wildcard(&self) -> bool {
        self.1
    }

    /// The literal directory `tsc` starts walking this entry from.
    pub(super) fn base_dir(&self) -> &Path {
        self.0.base()
    }

    /// The directory `tsc` walks for this entry, or `None` when the entry is
    /// rooted at the filesystem root with no literal directory (`"/**/*.vue"`):
    /// `tsc` then walks only the project. See [`TsconfigWildcard::walk_base`].
    pub(super) fn walk_base(&self) -> Option<&Path> {
        self.0.walk_base()
    }

    /// The literal directories the entry spells out below its config.
    pub(super) fn literal_directories(&self) -> &Path {
        self.0.literal_directories()
    }

    pub(super) fn names_literal_segment(&self, name: &str) -> bool {
        self.0.names_literal_segment(name, CASE_SENSITIVE)
    }

    pub(super) fn may_include_directory(&self, path: &Path) -> bool {
        self.0.may_include_directory(path, CASE_SENSITIVE)
    }

    /// Membership under this entry's own include or exclude rules. See
    /// [`super::implicit_exclude`] for why the two differ.
    pub(super) fn matches(&self, path: &Path) -> bool {
        self.0.matches(path, CASE_SENSITIVE)
    }
}

fn names_hidden_segment_after_wildcard(spec: &str) -> bool {
    let is_wildcard = |segment: &str| segment.contains(['*', '?']);
    spec.split(['/', '\\'])
        .skip_while(|segment| !is_wildcard(segment))
        .any(|segment| {
            !is_wildcard(segment) && segment.starts_with('.') && !matches!(segment, "." | "..")
        })
}

#[derive(Debug, Clone, Copy, Default)]
pub(super) struct FileCollectionOptions {
    /// Filesystem ignore files belong to unconfigured discovery. A tsconfig's
    /// input set is instead controlled by its include/exclude specifications.
    pub(super) respect_ignore_files: bool,
    pub(super) include_hidden: bool,
    pub(super) include_hidden_declarations: bool,
    pub(super) include_js: bool,
    pub(super) selection: InputSelection,
}

/// Which of a program's inputs a collection returns.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub(super) enum InputSelection {
    /// Every input.
    #[default]
    All,
    /// Only declaration files. The walk rejects any other entry by its
    /// directory-entry name, before it is matched, normalized, or stat'd, so
    /// the cost does not grow with the program's ordinary inputs.
    Declarations,
    /// [`Self::Declarations`], while the same walk also notes whether it
    /// passes an input [`Self::Any`] would return. Only a found input is
    /// noted; a walk that notes none decides nothing.
    DeclarationsNotingAny,
    /// At most one input: whether the program selects any input at all. The
    /// walk stops at the first match.
    Any,
}

impl InputSelection {
    /// Whether only declaration files are returned.
    pub(super) const fn declarations_only(self) -> bool {
        matches!(self, Self::Declarations | Self::DeclarationsNotingAny)
    }
}

/// How one tsconfig program's inputs are collected.
#[derive(Debug, Clone, Copy, Default)]
pub(super) struct ProgramInputOptions<'walk> {
    /// Also collect below hidden directories the tsconfig's location or an
    /// include names, as ambient declaration collection needs.
    pub(super) include_hidden_tsconfig_roots: bool,
    pub(super) selection: InputSelection,
    /// The program's include-root walk, when other readers of the same
    /// program share it (see [`super::ProgramInputWalk`]).
    pub(super) include_walk: Option<&'walk super::ProgramInputWalk>,
}
