#![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
use std::path::{Path, PathBuf};

use vize_carton::path::canonicalize_non_verbatim;

fn unique_case_dir(name: &str) -> PathBuf {
    static NEXT_CASE_ID: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let case_id = NEXT_CASE_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("target")
        .join("vize-tests")
        .join(format!(
            "check-runner-{name}-{}-{case_id}",
            std::process::id()
        ))
}

fn write(root: &Path, rel: &str, content: &str) -> PathBuf {
    let path = root.join(rel);
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(&path, content).unwrap();
    path
}

#[test]
fn default_tsconfig_run_reports_transitive_imports_outside_include() {
    let project_root = unique_case_dir("default-transitive-imports");
    let _ = std::fs::remove_dir_all(&project_root);
    std::fs::create_dir_all(project_root.join("inside")).unwrap();
    std::fs::create_dir_all(project_root.join("outside")).unwrap();
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["inside/**/*.ts"]
}"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join("inside/use.ts"),
        r#"import { ITEMS } from '../outside/lib'

export const r = ITEMS.map(({ code, name }) => `${code}:${name}`)
"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join("outside/lib.ts"),
        "export const ITEMS = [{ code: 'en', name: 'English' }, { code: 'ru', name: 'Russian' }]\n",
    )
    .unwrap();

    let mut tsconfig_input_cache = super::TsconfigInputCache::default();
    let mut canonical_paths = super::CanonicalPathCache::default();
    let mut package_routes = vize_typechecker::PackageRouteResolver::default();
    let collected = super::collect_default_run_files(
        super::DefaultRunFileContext {
            project_root: &project_root,
            cwd: &project_root,
            tsconfig_path: Some(&project_root.join("tsconfig.json")),
            import_options: super::ImportFileOptions::default(),
            check_ignore_set: None,
        },
        &mut tsconfig_input_cache,
        &mut canonical_paths,
        &mut package_routes,
    );
    let files = collected.files;
    let inputs = collected.inputs;
    let reported_files = collected.reported;
    let package_routes = collected.package_routes;

    let included_file = canonicalize_non_verbatim(&project_root.join("inside/use.ts"));
    let transitive_file = canonicalize_non_verbatim(&project_root.join("outside/lib.ts"));

    assert!(files.contains(&included_file));
    assert!(files.contains(&transitive_file));
    assert!(inputs.contains(&included_file));
    assert!(!inputs.contains(&transitive_file));
    assert!(reported_files.contains(&included_file));
    assert!(
        reported_files.contains(&transitive_file),
        "authored imports outside include remain part of the checked program"
    );
    assert!(package_routes.is_empty());

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn default_tsconfig_run_registers_hidden_ambient_declarations_for_type_resolution() {
    let project_root = unique_case_dir("default-hidden-ambient");
    let _ = std::fs::remove_dir_all(&project_root);
    std::fs::create_dir_all(project_root.join(".nuxt/types")).unwrap();
    std::fs::create_dir_all(project_root.join("app/plugins")).unwrap();
    std::fs::write(
        project_root.join("tsconfig.json"),
        r#"{
  "extends": "./.nuxt/tsconfig.json"
}"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join(".nuxt/tsconfig.json"),
        r#"{
  "include": ["../app/**/*.ts", "./nuxt.d.ts"]
}"#,
    )
    .unwrap();
    std::fs::write(
        project_root.join(".nuxt/nuxt.d.ts"),
        "/// <reference path=\"types/import-meta.d.ts\" />\nexport {};\n",
    )
    .unwrap();
    std::fs::write(
        project_root.join(".nuxt/types/import-meta.d.ts"),
        "export {};\ndeclare global { interface ImportMeta { vitest: boolean; } }\n",
    )
    .unwrap();
    std::fs::write(
        project_root.join("app/plugins/auth.ts"),
        "export const runningUnderVitest = import.meta.vitest;\n",
    )
    .unwrap();

    let mut tsconfig_input_cache = super::TsconfigInputCache::default();
    let mut canonical_paths = super::CanonicalPathCache::default();
    let mut package_routes = vize_typechecker::PackageRouteResolver::default();
    let collected = super::collect_default_run_files(
        super::DefaultRunFileContext {
            project_root: &project_root,
            cwd: &project_root,
            tsconfig_path: Some(&project_root.join("tsconfig.json")),
            import_options: super::ImportFileOptions::default(),
            check_ignore_set: None,
        },
        &mut tsconfig_input_cache,
        &mut canonical_paths,
        &mut package_routes,
    );
    let files = collected.files;
    let inputs = collected.inputs;
    let reported_files = collected.reported;
    let package_routes = collected.package_routes;

    let app_file = canonicalize_non_verbatim(&project_root.join("app/plugins/auth.ts"));
    let ambient_file =
        canonicalize_non_verbatim(&project_root.join(".nuxt/types/import-meta.d.ts"));

    assert!(files.contains(&app_file));
    assert!(files.contains(&ambient_file));
    assert!(inputs.contains(&app_file));
    assert!(!inputs.contains(&ambient_file));
    assert!(reported_files.contains(&app_file));
    assert!(
        !reported_files.contains(&ambient_file),
        "hidden ambient declarations are registered for types, not reported"
    );
    assert!(package_routes.is_empty());

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn explicit_run_registers_discovered_global_component_declaration_imports() {
    let project_root = unique_case_dir("explicit-global-component-ambient-imports");
    let _ = std::fs::remove_dir_all(&project_root);
    let entry = write(
        &project_root,
        "src/App.vue",
        "<template><UiButton /></template>\n",
    );
    let ambient = write(
        &project_root,
        "docs/components.d.ts",
        r#"import "vue";
declare module "vue" {
  export interface GlobalComponents {
    UiButton: typeof import("../packages/ui/UiButton.vue")["default"]
  }
}
export {};
"#,
    );
    let imported = write(&project_root, "packages/ui/UiButton.vue", "<template />\n");
    write(
        &project_root,
        "tsconfig.json",
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["src/**/*.vue"]
}"#,
    );

    let project_root = project_root.canonicalize().unwrap();
    let mut files = vec![canonicalize_non_verbatim(&entry)];
    let mut tsconfig_input_cache = super::TsconfigInputCache::default();
    let mut canonical_paths = super::CanonicalPathCache::default();
    let mut package_routes = vize_typechecker::PackageRouteResolver::default();

    let discovered_package_routes = super::register_explicit_ambient_imports(
        &mut files,
        super::ExplicitAmbientImportContext::new(
            &project_root,
            &project_root,
            &project_root.join("tsconfig.json"),
            &project_root,
            &[canonicalize_non_verbatim(&ambient)],
            super::ImportFileOptions::default(),
        ),
        &mut tsconfig_input_cache,
        &mut canonical_paths,
        &mut package_routes,
    );

    let ambient = canonicalize_non_verbatim(&ambient);
    let imported = canonicalize_non_verbatim(&imported);
    assert!(
        files.contains(&ambient),
        "missing ambient declaration: {files:?}"
    );
    assert!(
        files.contains(&imported),
        "missing ambient import: {files:?}"
    );
    assert!(discovered_package_routes.is_empty());

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn explicit_run_discovers_imports_from_non_module_vue_ambient_without_registering_it() {
    let project_root = unique_case_dir("explicit-global-component-non-module-ambient");
    let _ = std::fs::remove_dir_all(&project_root);
    let entry = write(
        &project_root,
        "src/App.vue",
        "<template><UiButton /></template>\n",
    );
    let ambient = write(
        &project_root,
        "src/shims.d.ts",
        r#"declare module "*.css";
declare module "vue" {
  export interface GlobalComponents {
    UiButton: typeof import("../packages/ui/UiButton.vue")["default"]
  }
}
"#,
    );
    let imported = write(&project_root, "packages/ui/UiButton.vue", "<template />\n");
    write(
        &project_root,
        "tsconfig.json",
        r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "include": ["src/**/*.d.ts", "src/**/*.vue"]
}"#,
    );

    let project_root = project_root.canonicalize().unwrap();
    let mut files = vec![canonicalize_non_verbatim(&entry)];
    let mut tsconfig_input_cache = super::TsconfigInputCache::default();
    let mut canonical_paths = super::CanonicalPathCache::default();
    let mut package_routes = vize_typechecker::PackageRouteResolver::default();

    let discovered_package_routes = super::register_explicit_ambient_imports(
        &mut files,
        super::ExplicitAmbientImportContext::new(
            &project_root,
            &project_root,
            &project_root.join("tsconfig.json"),
            &project_root,
            &[canonicalize_non_verbatim(&ambient)],
            super::ImportFileOptions::default(),
        ),
        &mut tsconfig_input_cache,
        &mut canonical_paths,
        &mut package_routes,
    );

    let ambient = canonicalize_non_verbatim(&ambient);
    let imported = canonicalize_non_verbatim(&imported);
    assert!(
        !files.contains(&ambient),
        "non-module vue declarations must not become program roots: {files:?}"
    );
    assert!(
        files.contains(&imported),
        "missing global component import: {files:?}"
    );
    assert!(discovered_package_routes.is_empty());

    let _ = std::fs::remove_dir_all(&project_root);
}

#[test]
fn append_local_imports_keeps_relative_dependencies_outside_explicit_root() {
    let root = PathBuf::from("/workspace");
    let existing = root.join("src/existing.ts");
    let added = root.join("src/added.ts");
    let nested = root.join("src/nested.ts");
    let outside = root.join("outside.ts");
    let mut files = vec![existing.clone()];

    let appended = super::append_local_imports(
        &mut files,
        vec![
            existing.clone(),
            added.clone(),
            added.clone(),
            outside.clone(),
            nested.clone(),
        ],
    );

    assert_eq!(appended, [added.clone(), outside.clone(), nested.clone()]);
    assert_eq!(files, [outside, added, existing, nested]);
}

mod explicit_ambient {
    #![expect(clippy::disallowed_macros, reason = "fixtures use std strings")]
    use std::path::{Path, PathBuf};

    use vize_carton::path::canonicalize_non_verbatim;

    /// Per-test scratch directory under `target/vize-tests`, unique per process and case.
    fn unique_case_dir(name: &str) -> PathBuf {
        static NEXT_CASE_ID: std::sync::atomic::AtomicUsize =
            std::sync::atomic::AtomicUsize::new(0);
        let case_id = NEXT_CASE_ID.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("vize-tests")
            .join(format!(
                "check-runner-{name}-{}-{case_id}",
                std::process::id()
            ))
    }

    /// Write `content` at `root/rel`, creating parent directories, and return the path.
    fn write(root: &Path, rel: &str, content: &str) -> PathBuf {
        let path = root.join(rel);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, content).unwrap();
        path
    }

    /// Explicit runs (`vize check src/a.ts`) collect ambient declarations through
    /// `register_explicit_ambient_imports`. A tsconfig `files` entry that lives
    /// outside the nearest package root is still a program member, exactly as it
    /// is for default runs (#5629).
    #[test]
    fn explicit_run_keeps_tsconfig_files_entry_outside_nearest_package_root() {
        let workspace = unique_case_dir("explicit-ambient-outside-package");
        let _ = std::fs::remove_dir_all(&workspace);
        write(&workspace, "package.json", r#"{ "private": true }"#);
        write(&workspace, "app/package.json", r#"{ "private": true }"#);
        write(
            &workspace,
            "app/tsconfig.json",
            r#"{
  "compilerOptions": {
    "strict": true,
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "noEmit": true
  },
  "files": ["../shared/globals.d.ts"],
  "include": ["src/**/*"]
}"#,
        );
        let shared = write(
            &workspace,
            "shared/globals.d.ts",
            r#"interface AmbientPayload {
  label: string;
}

declare const ambientPayload: AmbientPayload;
"#,
        );
        let entry = write(
            &workspace,
            "app/src/a.ts",
            "const label: string = ambientPayload.label;\nexport {};\n",
        );

        let project_root = workspace.join("app").canonicalize().unwrap();
        let mut files = vec![canonicalize_non_verbatim(&entry)];
        let mut tsconfig_input_cache = super::super::TsconfigInputCache::default();
        let mut canonical_paths = super::super::CanonicalPathCache::default();
        let mut package_routes = vize_typechecker::PackageRouteResolver::default();

        super::super::register_explicit_ambient_imports(
            &mut files,
            super::super::ExplicitAmbientImportContext::new(
                &project_root,
                &project_root,
                &project_root.join("tsconfig.json"),
                &project_root,
                &[],
                super::super::ImportFileOptions::default(),
            ),
            &mut tsconfig_input_cache,
            &mut canonical_paths,
            &mut package_routes,
        );

        let shared = canonicalize_non_verbatim(&shared);
        assert!(
            files.contains(&shared),
            "tsconfig `files` entry outside the package root must stay a program member: {files:?}"
        );

        let _ = std::fs::remove_dir_all(&workspace);
    }
}

mod relative {
    use super::*;

    #[test]
    fn explicit_subset_registers_relative_import_above_tsconfig() {
        let root = unique_case_dir("explicit-relative-outside-tsconfig");
        let _ = std::fs::remove_dir_all(&root);
        let app = root.join("app");
        let main = write(
            &root,
            "app/src/main.ts",
            "import { VALUE } from '../../shared/data'; export const doubled = VALUE * 2;\n",
        );
        let shared = write(&root, "shared/data.ts", "export const VALUE: number = 1;\n");
        let tsconfig = write(
            &root,
            "app/tsconfig.json",
            r#"{"compilerOptions":{"module":"ESNext","moduleResolution":"Bundler"},"include":["src/**/*.ts"]}"#,
        );
        let mut files = vec![canonicalize_non_verbatim(&main)];
        let mut canonical_paths = super::super::CanonicalPathCache::default();
        let mut resolver = vize_typechecker::PackageRouteResolver::default();
        let mut session = super::super::LocalImportSession::new(&mut resolver);
        super::super::register_transitive_local_imports_with_session(
            &mut files,
            super::super::LocalImportContext {
                cwd: &app,
                tsconfig_path: Some(&tsconfig),
                import_options: super::super::ImportFileOptions::default(),
            },
            &mut canonical_paths,
            &mut resolver,
            &mut session,
        );
        assert!(files.contains(&canonicalize_non_verbatim(&shared)));
        let _ = std::fs::remove_dir_all(&root);
    }
}
