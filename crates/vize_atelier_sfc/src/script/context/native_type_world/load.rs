//! The host captures bytes/paths; the owning L1/frontend makes original syntax.
use super::super::type_world::resolve_original_module_targets;
use super::{Dependency, NativeTypeModuleFailure, NativeTypeSnapshot, OriginalDependency};
use oxc_span::SourceType;
use std::{path::Path, rc::Rc, sync::Arc};
use vize_carton::FxHashSet;
use vize_l0::{
    SourceRoot,
    config::{VueDialect, VueVersion},
};
use vize_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_l1_to_l2::{
    native_file::lower_sfc_native,
    script_type_world::{OriginalTypeDeclarations, RetainedSfcTypeModule},
};
use vize_l2::analysis::type_world::TypeModule;

impl<'a> NativeTypeSnapshot<'_, 'a> {
    pub(super) fn load_dependency(&self, path: &Path) -> Dependency<'a> {
        let Some(source) = self.sources.read_identity(path.to_path_buf()) else {
            return unavailable(None, NativeTypeModuleFailure::MissingSource);
        };
        // Own the parser's actual arena source independently of the Arc cache.
        // This extra full source copy is intentional and not performance proof.
        let arena = self.arena;
        let text: &'a str = arena.alloc_str(&source);
        let Ok(root) = SourceRoot::new(text) else {
            return unavailable(Some(source), NativeTypeModuleFailure::SourceFrame);
        };
        let original = if path.extension().is_some_and(|extension| extension == "vue") {
            let original = Rc::new(lower_sfc_native(
                self.arena,
                text,
                DescriptorOptions {
                    version: VueVersion::V3,
                    dialect: VueDialect::Vue,
                    template: SurfaceParseOptions::default(),
                },
            ));
            let facts = RetainedSfcTypeModule::observe(Rc::clone(&original));
            OriginalDependency::Sfc { original, facts }
        } else {
            // File-profile selection stays at the actual original grammar
            // frontend boundary; no upper consumer classifies AST node kinds.
            let Ok(profile) = SourceType::from_path(path) else {
                return unavailable(Some(source), NativeTypeModuleFailure::UnsupportedProfile);
            };
            let original = vize_l1::embed::authored_program::AuthoredProgram::parse(
                self.arena,
                root.whole_block(),
                profile,
            );
            let facts = OriginalTypeDeclarations::observe(&original);
            OriginalDependency::Script { original, facts }
        };
        let (rows, follow) = match &original {
            OriginalDependency::Script {
                facts: Ok(facts), ..
            } => resolve_original_module_targets(
                (*facts.compatibility_rows()).clone(),
                facts.needed_imports(),
                path,
                self.sources,
            ),
            OriginalDependency::Sfc {
                facts: Ok(facts), ..
            } => resolve_original_module_targets(
                (*facts.compatibility_rows()).clone(),
                facts.needed_imports(),
                path,
                self.sources,
            ),
            _ => resolve_original_module_targets(
                TypeModule::default(),
                &FxHashSet::default(),
                path,
                self.sources,
            ),
        };
        Dependency {
            source: Some(source),
            original,
            rows,
            follow,
        }
    }
}
fn unavailable<'a>(source: Option<Arc<str>>, failure: NativeTypeModuleFailure) -> Dependency<'a> {
    Dependency {
        source,
        original: OriginalDependency::Unavailable(failure),
        rows: Arc::new(TypeModule::default()),
        follow: Vec::new(),
    }
}
