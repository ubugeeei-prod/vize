//! Included authored ambient modules retain their own native type identity.

use std::{
    borrow::Cow,
    path::{Path, PathBuf},
};

use oxc_allocator::Allocator;
use oxc_ast::ast::{Statement, TSModuleDeclarationName, TSModuleReference};
use oxc_span::SourceType;
use vize_carton::{FxHashMap, FxHashSet, String, ToCompactString, cstr};

use super::{
    VirtualProject,
    tsconfig_gen::{TsconfigOwnershipCache, TsconfigSourceKind},
};

pub(super) type AmbientBindings = FxHashMap<PathBuf, FxHashSet<String>>;

impl VirtualProject {
    /// One graph's retained authored bytes and effective ownership are the
    /// authority. No generated stub, filesystem search, or persistent cache
    /// contributes ambient module declarations.
    fn authored_vue_ambient_patterns(&self) -> Vec<String> {
        // This path qualifies configured Bundler batches. Admitted editor
        // snapshots retain their existing, separate projection authority.
        if self.compiler_configuration.is_some() || self.editor_document_options.is_some() {
            return Vec::new();
        }
        let Some(roots) = self.declaration_roots.as_ref() else {
            return Vec::new();
        };
        let declarations = self
            .virtual_files
            .values()
            .filter_map(|file| {
                let name = file.original_path.file_name()?.to_str()?;
                let canonical = &self
                    .source_artifacts
                    .get(&file.original_path)?
                    .canonical_original;
                if !name.ends_with(".d.ts")
                    || !roots.contains(canonical)
                    || !canonical.starts_with(&self.project_root)
                {
                    return None;
                }
                let source = self.original_content_for_virtual(&file.virtual_path)?;
                (source.contains("module") && (source.contains(".vue") || source.contains('*')))
                    .then_some((file, source))
            })
            .collect::<Vec<_>>();
        if declarations.is_empty() {
            return Vec::new();
        }
        let Some(config) = self.effective_tsconfig_path() else {
            return Vec::new();
        };
        let Ok(options) = self.load_compiler_options(Some(&config)) else {
            return Vec::new();
        };
        if !options
            .get("moduleResolution")
            .and_then(serde_json::Value::as_str)
            .is_some_and(|value| value.eq_ignore_ascii_case("bundler"))
        {
            return Vec::new();
        }
        // The physical probe does not yet cover rootDirs or moduleSuffixes alternatives.
        // Without that complete absence witness a native wildcard could
        // hide a real declaration in another authored root.
        if options.contains_key("moduleSuffixes")
            || options.get("rootDirs").is_some_and(|value| {
                value
                    .as_array()
                    .is_none_or(|directories| !directories.is_empty())
            })
        {
            return Vec::new();
        }
        let mut ownership = TsconfigOwnershipCache::default();
        let mut patterns = Vec::new();
        for (file, source) in declarations {
            if !ownership.project_owns_source(
                &config,
                &file.original_path,
                TsconfigSourceKind::Typed,
            ) {
                continue;
            }
            patterns.extend(global_ambient_patterns(source));
        }
        patterns.sort_unstable();
        patterns.dedup();
        patterns
    }

    /// Preserve only edges with a matching authored declaration and a complete
    /// physical absence witness. Repeated edges share one graph-local probe.
    pub(super) fn authored_vue_fallback_bindings(&self) -> AmbientBindings {
        self.collect_authored_vue_fallback_bindings(|| {})
    }

    fn collect_authored_vue_fallback_bindings(
        &self,
        mut on_probe: impl FnMut(),
    ) -> AmbientBindings {
        let patterns = self.authored_vue_ambient_patterns();
        if patterns.is_empty() {
            return AmbientBindings::default();
        }
        let aliases = self.dependency_alias_map();
        let mut bindings = AmbientBindings::default();
        let mut absence = FxHashMap::default();
        let mut decoded = FxHashMap::default();
        for file in self.virtual_files.values() {
            let mut candidates = self
                .authored_vue_ambient_bindings
                .get(&file.original_path)
                .cloned()
                .unwrap_or_default();
            for literal in file.source_map.import_map.quoted_original_literals() {
                // Ordinary non-Vue imports borrow their spelling and leave no
                // cache entry or owned candidate. Only escaped literals need
                // parser decoding, once per unique graph literal.
                let value = if literal.contains('\\') {
                    decoded
                        .entry(literal)
                        .or_insert_with(|| decode_module_literal(literal))
                        .as_deref()
                } else {
                    literal.get(1..literal.len().saturating_sub(1))
                };
                if let Some(value) = value.filter(|value| value.ends_with(".vue")) {
                    candidates.insert(value.to_compact_string());
                }
            }
            for specifier in candidates {
                if !specifier.ends_with(".vue")
                    // Alias candidate probes do not prove package or private
                    // import absence. Keep those importer-scoped native routes
                    // outside this bounded fallback authority.
                    || specifier.starts_with('#')
                    || crate::package_route::is_package_request(&specifier)
                    || !patterns
                        .iter()
                        .any(|pattern| ambient_pattern_matches(pattern, &specifier))
                {
                    continue;
                }
                let relative = specifier.starts_with("./") || specifier.starts_with("../");
                let directory = if relative {
                    file.original_path.parent().unwrap_or(&self.project_root)
                } else {
                    &self.project_root
                };
                let key = (directory.to_path_buf(), specifier.clone());
                let missing = *absence.entry(key).or_insert_with(|| {
                    on_probe();
                    vize_carton::micro_count!("canon.authored_ambient.absence_probes", 1);
                    let (resolved, inputs) =
                        self.resolve_file_dependency_with_inputs(file, &specifier, &aliases, false);
                    resolved.is_none()
                        && !inputs.is_empty()
                        && inputs.iter().all(|path| {
                            matches!(path.try_exists(), Ok(false))
                                && (!path.extension().is_some_and(|extension| extension == "vue")
                                    || matches!(
                                        path.with_extension("d.vue.ts").try_exists(),
                                        Ok(false)
                                    ))
                        })
                });
                if missing {
                    bindings
                        .entry(file.original_path.clone())
                        .or_default()
                        .insert(specifier);
                }
            }
        }
        bindings
    }
}

fn global_ambient_patterns(source: &str) -> Vec<String> {
    if !source.contains("module") || (!source.contains(".vue") && !source.contains('*')) {
        return Vec::new();
    }
    vize_carton::micro_count!("canon.authored_ambient.declaration_parses", 1);
    let allocator = Allocator::default();
    let parsed = vize_semantic::script_parser::parse_program_for_analysis(
        &allocator,
        source,
        SourceType::ts(),
    );
    if parsed.panicked
        || !parsed.diagnostics.is_empty()
        || parsed.module_record.has_module_syntax
        || parsed.program.body.iter().any(|statement| match statement {
            Statement::TSImportEqualsDeclaration(import) => matches!(
                import.module_reference,
                TSModuleReference::ExternalModuleReference(_)
            ),
            Statement::TSExportAssignment(_) => true,
            _ => false,
        })
    {
        return Vec::new();
    }
    parsed
        .program
        .body
        .iter()
        .filter_map(|statement| {
            let Statement::TSModuleDeclaration(declaration) = statement else {
                return None;
            };
            let TSModuleDeclarationName::StringLiteral(name) = &declaration.id else {
                return None;
            };
            let value = name.value.as_str();
            (!value.starts_with("./")
                && !value.starts_with("../")
                && !Path::new(value).is_absolute()
                && (value.ends_with(".vue") || value.contains('*')))
            .then(|| value.to_compact_string())
        })
        .collect()
}

fn ambient_pattern_matches(pattern: &str, specifier: &str) -> bool {
    match pattern.split_once('*') {
        Some((prefix, suffix)) if !suffix.contains('*') => specifier
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.ends_with(suffix)),
        Some(_) => false,
        None => pattern == specifier,
    }
}

fn decode_module_literal(literal: &str) -> Option<Cow<'_, str>> {
    let value = literal.get(1..literal.len().checked_sub(1)?)?;
    if !value.contains('\\') {
        return Some(Cow::Borrowed(value));
    }
    // Reuse the language parser for rare escaped literals; decode each unique
    // literal once in the graph, without retaining new per-import metadata.
    vize_carton::micro_count!("canon.authored_ambient.escaped_literal_parses", 1);
    let source = cstr!("import {literal};");
    let allocator = Allocator::default();
    let parsed = vize_semantic::script_parser::parse_program_for_analysis(
        &allocator,
        &source,
        SourceType::ts(),
    );
    if parsed.panicked || !parsed.diagnostics.is_empty() {
        return None;
    }
    let Statement::ImportDeclaration(import) = parsed.program.body.first()? else {
        return None;
    };
    Some(Cow::Owned(import.source.value.as_str().to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_parsed_global_module_declarations_grant_fallback() {
        let body = "declare module '*.vue' { import type { DefineComponent } from 'vue'; const c: DefineComponent; export default c; }";
        assert_eq!(global_ambient_patterns(body), vec!["*.vue"]);
        assert!(global_ambient_patterns(&cstr!("export {{}}; {body}")).is_empty());
        assert!(global_ambient_patterns(&cstr!("import Vue = require('vue'); {body}")).is_empty());
        assert!(
            global_ambient_patterns(&cstr!(
                "declare const value: unknown; export = value; {body}"
            ))
            .is_empty()
        );
        assert_eq!(
            global_ambient_patterns(&cstr!(
                "declare namespace NS {{ interface Shape {{}} }} import Shape = NS.Shape; {body}"
            )),
            vec!["*.vue"]
        );
        assert!(global_ambient_patterns("// declare module '*.vue' {}\n").is_empty());
        assert!(global_ambient_patterns("declare module '*.vue' {").is_empty());
        assert!(global_ambient_patterns("declare module './Missing.vue' {}").is_empty());
        assert!(
            global_ambient_patterns("declare namespace Other { module '*.vue' {} }").is_empty()
        );
        assert!(ambient_pattern_matches("*.vue", "@/Missing.vue"));
        assert!(!ambient_pattern_matches("*.css", "@/Missing.vue"));
        assert!(!ambient_pattern_matches("a*b*c.vue", "abc.vue"));
    }

    #[test]
    fn module_literal_decoding_preserves_language_escapes() {
        assert_eq!(
            decode_module_literal("'@/Missing.vue'").as_deref(),
            Some("@/Missing.vue")
        );
        assert_eq!(
            decode_module_literal("'@/\\u004dissing.vue'").as_deref(),
            Some("@/Missing.vue")
        );
    }

    #[test]
    fn registered_declaration_requires_effective_program_ownership() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        std::fs::create_dir(root.join("src")).unwrap();
        std::fs::create_dir(root.join("outside")).unwrap();
        let entry = root.join("src/input.ts");
        let shim = root.join("outside/shims.d.ts");
        let config = root.join("tsconfig.json");
        std::fs::write(&entry, "import C from '@/Missing.vue'; void C;").unwrap();
        std::fs::write(
            &shim,
            "declare module '*.vue' { const C: unknown; export default C; }",
        )
        .unwrap();
        let options = r#""compilerOptions":{"module":"ESNext","moduleResolution":"bundler","paths":{"@/*":["src/*"]}}"#;
        std::fs::write(
            &config,
            cstr!("{{{options},\"include\":[\"src\"]}}").as_bytes(),
        )
        .unwrap();
        let mut project = VirtualProject::new(&root).unwrap();
        project.set_tsconfig_path(Some(config.clone()));
        project.register_path(&entry).unwrap();
        project.register_path(&shim).unwrap();
        assert!(
            project.authored_vue_fallback_bindings().is_empty(),
            "unproven root membership"
        );
        project.set_declaration_roots(&[entry.clone(), shim.clone()]);
        assert!(
            project.authored_vue_fallback_bindings().is_empty(),
            "registered but outside the selected program"
        );
        std::fs::write(
            &config,
            cstr!("{{{options},\"include\":[\"src\",\"outside\"]}}").as_bytes(),
        )
        .unwrap();
        project.set_tsconfig_path(Some(config));
        assert_eq!(project.authored_vue_fallback_bindings().len(), 1);
        for (specifier, alias) in [
            ("components/Missing.vue", "components/*"),
            ("@scope/components/Missing.vue", "@scope/components/*"),
            ("#components/Missing.vue", "#components/*"),
        ] {
            std::fs::write(
                &entry,
                cstr!("import C from '{specifier}'; void C;").as_bytes(),
            )
            .unwrap();
            std::fs::write(root.join("tsconfig.json"), cstr!("{{\"compilerOptions\":{{\"module\":\"ESNext\",\"moduleResolution\":\"bundler\",\"paths\":{{\"{alias}\":[\"src/*\"]}}}},\"include\":[\"src\",\"outside\"]}}").as_bytes()).unwrap();
            project.register_path(&entry).unwrap();
            project.set_tsconfig_path(Some(root.join("tsconfig.json")));
            assert!(
                project.authored_vue_fallback_bindings().is_empty(),
                "unproven package/private route {specifier}"
            );
        }
    }

    #[test]
    fn root_dirs_alternatives_cannot_grant_an_incomplete_absence_witness() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        std::fs::create_dir(root.join("src")).unwrap();
        std::fs::create_dir(root.join("generated")).unwrap();
        let entry = root.join("src/input.ts");
        let shim = root.join("src/shims.d.ts");
        let physical = root.join("generated/Child.d.vue.ts");
        let config = root.join("tsconfig.json");
        std::fs::write(
            &entry,
            "import { marker } from './Child.vue'; const value: string = marker; void value;",
        )
        .unwrap();
        std::fs::write(
            &shim,
            "declare module '*.vue' { export const marker: string; }",
        )
        .unwrap();
        std::fs::write(&physical, "export declare const marker: number;").unwrap();
        std::fs::write(&config, r#"{"compilerOptions":{"module":"ESNext","moduleResolution":"bundler","rootDirs":["src","generated"]},"include":["src","generated"]}"#).unwrap();
        let mut project = VirtualProject::new(&root).unwrap();
        project.set_tsconfig_path(Some(config));
        project.register_path(&entry).unwrap();
        project.register_path(&shim).unwrap();
        project.register_path(&physical).unwrap();
        project.set_declaration_roots(&[entry, shim, physical]);
        assert!(project.authored_vue_fallback_bindings().is_empty());
        let config = root.join("tsconfig.json");
        std::fs::write(&config, r#"{"compilerOptions":{"module":"ESNext","moduleResolution":"bundler","moduleSuffixes":[".native",""]},"include":["src","generated"]}"#).unwrap();
        project.set_tsconfig_path(Some(config));
        assert!(project.authored_vue_fallback_bindings().is_empty());
    }

    #[test]
    fn ambient_absence_probes_are_unique_per_graph_and_never_persist() {
        let directory = tempfile::tempdir().unwrap();
        let root = directory.path().canonicalize().unwrap();
        std::fs::create_dir(root.join("src")).unwrap();
        let config = root.join("tsconfig.json");
        let shim = root.join("src/shims.d.ts");
        std::fs::write(&config, r#"{"compilerOptions":{"module":"ESNext","moduleResolution":"bundler","paths":{"@/*":["src/*"]}},"include":["src"]}"#).unwrap();
        std::fs::write(
            &shim,
            "declare module '*.vue' { const C: unknown; export default C; }",
        )
        .unwrap();
        let mut roots = vec![shim.clone()];
        let mut project = VirtualProject::new(&root).unwrap();
        project.set_tsconfig_path(Some(config));
        project.register_path(&shim).unwrap();
        for index in 0..100 {
            let file = root.join(cstr!("src/input-{index}.ts").as_str());
            std::fs::write(&file, "import C from '@/Missing.vue'; void C;").unwrap();
            project.register_path(&file).unwrap();
            roots.push(file);
        }
        project.set_declaration_roots(&roots);
        let mut probes = 0;
        assert_eq!(
            project
                .collect_authored_vue_fallback_bindings(|| probes += 1)
                .len(),
            100
        );
        assert_eq!(probes, 1);
        let physical = root.join("src/Missing.vue");
        std::fs::write(&physical, "<template />").unwrap();
        assert!(project.authored_vue_fallback_bindings().is_empty());
        std::fs::remove_file(physical).unwrap();
        assert_eq!(project.authored_vue_fallback_bindings().len(), 100);
        std::fs::write(&shim, "export {}; declare module '*.vue' {}").unwrap();
        project.register_path(&shim).unwrap();
        assert!(project.authored_vue_fallback_bindings().is_empty());
    }
}
