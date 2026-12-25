//! Owned filesystem buffers must survive the real builders, not a later swap.

#![expect(
    clippy::disallowed_types,
    reason = "exercise std filesystem read buffers"
)]
#![expect(
    clippy::disallowed_macros,
    reason = "compare complete debug observations"
)]

use std::borrow::Cow;
use std::collections::HashMap;
use std::fmt::Debug;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use vize_carton::String as CompactString;

use super::super::build::{RegisteredFile, build_registered_file, retain_source_content};
use super::VirtualProject;

// Only explicitly leased fixture paths are observed, including rayon workers.
type ReadAllocation = (usize, usize, usize);
static READ_ALLOCATIONS: OnceLock<Mutex<HashMap<PathBuf, Vec<ReadAllocation>>>> = OnceLock::new();

pub(super) fn record_filesystem_read(
    path: &Path,
    source: std::string::String,
) -> std::string::String {
    if let Some(allocations) = READ_ALLOCATIONS.get() {
        if let Some(reads) = allocations.lock().unwrap().get_mut(path) {
            reads.push((source.as_ptr() as usize, source.len(), source.capacity()));
        }
    }
    source
}

struct ReadCapture(Vec<PathBuf>);

impl ReadCapture {
    pub fn new(paths: &[PathBuf]) -> Self {
        let mut allocations = READ_ALLOCATIONS
            .get_or_init(|| Mutex::new(HashMap::new()))
            .lock()
            .unwrap();
        for path in paths {
            assert!(allocations.insert(path.clone(), Vec::new()).is_none());
        }
        Self(paths.to_vec())
    }

    fn assert_retention_policy(&self, project: &VirtualProject) {
        let snapshots = {
            let allocations = READ_ALLOCATIONS.get().unwrap().lock().unwrap();
            self.0
                .iter()
                .map(|path| (path.clone(), allocations[path].clone()))
                .collect::<Vec<_>>()
        };
        // Assertions may unwind; never hold the shared observation lock here.
        for (path, reads) in snapshots {
            assert_eq!(reads.len(), 1, "one filesystem allocation per fixture path");
            let file = project.find_by_original(&path).unwrap();
            if let Some(source) = project.original_contents.get(&file.virtual_path) {
                assert_eq!(
                    (source.as_ptr() as usize, source.len(), source.capacity()),
                    reads[0],
                    "non-identity sources retain their filesystem allocation: {}",
                    path.display(),
                );
            } else {
                assert!(file.source_map.is_authored_identity());
                assert_eq!(
                    project.original_content_for_virtual(&file.virtual_path),
                    Some(file.content.as_str())
                );
                assert_ne!(file.content.as_ptr() as usize, reads[0].0);
            }
        }
    }
}

impl Drop for ReadCapture {
    fn drop(&mut self) {
        let mut allocations = READ_ALLOCATIONS
            .get()
            .unwrap()
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        for path in &self.0 {
            allocations.remove(path);
        }
    }
}

fn assert_debug_equal(left: &impl Debug, right: &impl Debug) {
    assert_eq!(format!("{left:?}"), format!("{right:?}"));
}

fn assert_registered_equal(left: &RegisteredFile, right: &RegisteredFile) {
    // Exhaustive destructuring makes a new output field require an explicit check.
    let RegisteredFile {
        diagnostic_route,
        file,
        extra_virtual_files,
        original_content,
        pre_rewrite_code,
        authored_vue_ts_specifiers,
        passthrough_files,
        diagnostics,
        unchecked_javascript,
        observes_javascript_twins,
        typed_router_import,
        empty_module_exports,
        module_exports,
        star_projection,
        dependency_syntax_facts,
        rewrite_syntax,
        props_fallback,
    } = left;
    assert_eq!(diagnostic_route, &right.diagnostic_route);
    assert_debug_equal(file, &right.file);
    assert_debug_equal(extra_virtual_files, &right.extra_virtual_files);
    assert_eq!(original_content, &right.original_content);
    assert_eq!(pre_rewrite_code, &right.pre_rewrite_code);
    assert_eq!(
        authored_vue_ts_specifiers,
        &right.authored_vue_ts_specifiers
    );
    assert_eq!(passthrough_files, &right.passthrough_files);
    assert_debug_equal(diagnostics, &right.diagnostics);
    assert_eq!(unchecked_javascript, &right.unchecked_javascript);
    assert_eq!(observes_javascript_twins, &right.observes_javascript_twins);
    assert_eq!(typed_router_import, &right.typed_router_import);
    assert_eq!(empty_module_exports, &right.empty_module_exports);
    assert_eq!(module_exports, &right.module_exports);
    assert_eq!(dependency_syntax_facts, &right.dependency_syntax_facts);
    assert_debug_equal(rewrite_syntax, &right.rewrite_syntax);
    assert_eq!(props_fallback, &right.props_fallback);
    let star = |value: &Option<super::super::star_exports::StarProjection>| {
        value
            .as_ref()
            .map(|value| format!("{:?}", (&value.code, &value.source_map, &value.stars)))
    };
    assert_eq!(star(star_projection), star(&right.star_projection));
}

fn project_observation(project: &VirtualProject) -> std::string::String {
    let mut originals = project.original_contents.iter().collect::<Vec<_>>();
    originals.sort_by_key(|(path, _)| *path);
    let mut pre_rewrite = project
        .virtual_files
        .iter()
        .filter_map(|(path, file)| {
            project
                .pre_rewrite_code(file)
                .map(|code| (path.clone(), code.into_owned()))
        })
        .collect::<Vec<_>>();
    pre_rewrite.sort_by(|left, right| left.0.cmp(&right.0));
    let mut passthrough = project.passthrough_files.iter().collect::<Vec<_>>();
    passthrough.sort_by_key(|(path, _)| *path);
    format!(
        "{:?}",
        (
            project.virtual_files_sorted(),
            originals,
            pre_rewrite,
            passthrough,
            project.diagnostics(),
        )
    )
}

fn source_for(extension: &str, comment_repetitions: usize) -> std::string::String {
    let comment = "雪🌸 authored bytes\r\n".repeat(comment_repetitions);
    match extension {
        "vue" => format!(
            "<script setup lang=\"ts\">\r\nconst label: string = '雪🌸'\r\n</script>\r\n<template><div>{{{{ label }}}}</div></template>\r\n<!--{comment}-->\r\n"
        ),
        "tsx" | "jsx" => format!(
            "/*{comment}*/\r\nexport default function App() {{ return <div>{{'雪🌸'}}</div> }}\r\n"
        ),
        "d.ts" => format!("/*{comment}*/\r\nexport declare const label: string;\r\n"),
        _ => format!("/*{comment}*/\r\nexport const label = '雪🌸';\r\n"),
    }
}

#[test]
fn owned_source_read_capture_failure_releases_only_its_fixture_lease() {
    let fixture = tempfile::TempDir::new().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(fixture.path());
    let paths = [root.join("Unreached.ts")];
    let failure = std::panic::catch_unwind(|| {
        let capture = ReadCapture::new(&paths);
        let project = VirtualProject::new(&root).unwrap();
        // No read occurred: retain the first assertion failure, including cleanup.
        capture.assert_retention_policy(&project);
    });
    assert!(failure.is_err());
    let _next_lease = ReadCapture::new(&paths);
}

#[test]
fn owned_source_conversion_reuses_long_buffers_and_inlines_short_capacity() {
    for length in [64, 64 * 1024, 4 * 1024 * 1024] {
        let mut source = std::string::String::with_capacity(length + 4096);
        source.extend(std::iter::repeat_n('x', length));
        let (pointer, capacity) = (source.as_ptr(), source.capacity());
        let retained = retain_source_content(Cow::Owned(source));
        assert_eq!(retained.as_ptr(), pointer);
        assert_eq!(retained.len(), length);
        assert_eq!(retained.capacity(), capacity);
        assert!(retained.bytes().all(|byte| byte == b'x'));
    }
    for text in ["", "a", "雪🌸"] {
        let mut source = std::string::String::with_capacity(1024 * 1024);
        source.push_str(text);
        let retained = retain_source_content(Cow::Owned(source));
        assert_eq!(retained.as_str(), text);
        assert_eq!(retained.capacity(), CompactString::new(text).capacity());
        assert!(retained.capacity() < 1024 * 1024);
    }
}

#[test]
fn identity_source_moves_into_original_storage_only_when_rewritten() {
    let fixture = tempfile::TempDir::new().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(fixture.path());
    let path = root.join("identity.ts");
    let source = format!("/*{}*/\nexport const value = 1;\n", "x".repeat(1024));
    let mut project = VirtualProject::new(&root).unwrap();
    project.register_path_with_content(&path, &source).unwrap();
    let virtual_path = project
        .find_by_original(&path)
        .unwrap()
        .virtual_path
        .clone();
    let identity_pointer = project
        .find_by_virtual(&virtual_path)
        .unwrap()
        .content
        .as_ptr();

    assert!(!project.original_contents.contains_key(&virtual_path));
    assert_eq!(
        project.original_content_for_virtual(&virtual_path),
        Some(source.as_str())
    );

    project.replace_virtual_content(
        &virtual_path,
        "export const value = 2;\n".into(),
        crate::batch::ImportSourceMap::new(vec![crate::batch::OffsetAdjustment {
            original_offset: 21,
            adjustment: 0,
        }]),
    );

    let authored = &project.original_contents[&virtual_path];
    assert_eq!(authored.as_ptr(), identity_pointer);
    assert_eq!(authored, source.as_str());
    assert_eq!(
        project.original_content_for_virtual(&virtual_path),
        Some(source.as_str())
    );

    project.replace_virtual_content(
        &virtual_path,
        source.as_str().into(),
        crate::batch::ImportSourceMap::empty(),
    );
    assert!(!project.original_contents.contains_key(&virtual_path));
    assert_eq!(
        project.original_content_for_virtual(&virtual_path),
        Some(source.as_str())
    );
}

#[test]
fn owned_source_real_builders_share_identity_scripts_and_retain_generated_sources() {
    let fixture = tempfile::TempDir::new().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(fixture.path());
    for (extension, jsx) in [
        ("vue", false),
        ("ts", false),
        ("d.ts", false),
        ("mts", false),
        ("tsx", false),
        ("tsx", true),
        ("jsx", true),
    ] {
        for repetitions in [1, 4096, 65536] {
            let path = root.join(format!("App.{extension}"));
            fs::write(&path, source_for(extension, repetitions)).unwrap();
            let source = fs::read_to_string(&path).unwrap();
            let (pointer, length, capacity) = (source.as_ptr(), source.len(), source.capacity());
            let mut project = VirtualProject::new(&root).unwrap();
            project.set_jsx_typecheck(jsx);
            let borrowed = build_registered_file(
                &path,
                Cow::Borrowed(&source),
                project.path_build_context(&path, None),
            )
            .unwrap();
            if let Some(original) = &borrowed.original_content {
                assert_ne!(original.as_ptr(), pointer);
            } else {
                assert!(borrowed.file.source_map.is_authored_identity());
                assert_eq!(borrowed.file.content.as_str(), source);
            }
            let owned = build_registered_file(
                &path,
                Cow::Owned(source),
                project.path_build_context(&path, None),
            )
            .unwrap();
            if let Some(original) = &owned.original_content {
                assert_eq!(original.as_ptr(), pointer);
                assert_eq!(original.len(), length);
                assert_eq!(original.capacity(), capacity);
            } else {
                assert!(owned.file.source_map.is_authored_identity());
                assert_eq!(owned.file.content, borrowed.file.content);
            }
            assert_registered_equal(&borrowed, &owned);
            project.absorb_registered_file(owned).unwrap();
            let file = project.find_by_original(&path).unwrap();
            let retained = project.original_contents.get(&file.virtual_path);
            if let Some(retained) = retained {
                assert_eq!(retained.as_ptr(), pointer);
                assert_eq!(retained.len(), length);
            } else {
                assert!(file.source_map.is_authored_identity());
                assert_eq!(
                    project.original_content_for_virtual(&file.virtual_path),
                    Some(file.content.as_str())
                );
            }
            eprintln!(
                "owned-read-buffer extension={extension} jsx={jsx} source_bytes={length} capacity={capacity} retained_input_pointer={} identity_shared_bytes={}",
                retained.is_some(),
                if retained.is_none() { length } else { 0 }
            );
        }
    }
}

#[test]
fn owned_source_all_four_filesystem_read_routes_match_borrowed_revision() {
    let fixture = tempfile::TempDir::new().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(fixture.path());
    let sources = ["vue", "ts", "d.ts", "tsx"].map(|extension| {
        (
            root.join(format!("App.{extension}")),
            source_for(extension, 32),
        )
    });
    let paths = sources
        .iter()
        .map(|(path, _)| path.clone())
        .collect::<Vec<_>>();
    for (path, content) in &sources {
        fs::write(path, content).unwrap();
    }
    for jsx in [false, true] {
        let mut borrowed = VirtualProject::new(&root).unwrap();
        borrowed.set_jsx_typecheck(jsx);
        borrowed
            .register_paths_with_content(
                sources
                    .iter()
                    .map(|(path, text)| (path.as_path(), text.as_str())),
            )
            .unwrap();
        let expected = project_observation(&borrowed);
        for route in 0..3 {
            let allocation_capture = ReadCapture::new(&paths);
            let mut project = VirtualProject::new(&root).unwrap();
            project.set_jsx_typecheck(jsx);
            match route {
                0 => {
                    for path in &paths {
                        project.register_path(path).unwrap();
                    }
                }
                1 => project.register_paths(&paths).unwrap(),
                _ => assert!(project.register_canonical_paths_lenient(&paths)),
            }
            assert_eq!(project_observation(&project), expected);
            allocation_capture.assert_retention_policy(&project);
        }
    }
    for extension in ["ts", "d.ts", "tsx"] {
        let path = root.join(format!("App.{extension}"));
        let content = fs::read_to_string(&path).unwrap();
        let mut borrowed = VirtualProject::new(&root).unwrap();
        let source_type = super::source_type_for_path(&path).unwrap();
        borrowed
            .register_script_file(&path, &content, source_type)
            .unwrap();
        let allocation_capture = ReadCapture::new(std::slice::from_ref(&path));
        let mut owned = VirtualProject::new(&root).unwrap();
        owned.register_ts_file(&path).unwrap();
        assert_eq!(project_observation(&owned), project_observation(&borrowed));
        allocation_capture.assert_retention_policy(&owned);
    }
}

#[test]
fn owned_source_borrowed_unsaved_text_and_replacement_remain_independent_of_disk() {
    let fixture = tempfile::TempDir::new().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(fixture.path());
    for extension in ["vue", "ts", "d.ts"] {
        let path = root.join(format!("App.{extension}"));
        fs::write(&path, source_for(extension, 1)).unwrap();
        let mut project = VirtualProject::new(&root).unwrap();
        project.register_path(&path).unwrap();
        let mut unsaved = source_for(extension, 5);
        let expected = unsaved.clone();
        match extension {
            "vue" => project.register_vue_file(&path, &unsaved).unwrap(),
            "d.ts" => project.register_declaration_file(&path, &unsaved).unwrap(),
            _ => project.register_path_with_content(&path, &unsaved).unwrap(),
        }
        unsaved.clear();
        let file = project.find_by_original(&path).unwrap();
        assert_eq!(
            project.original_content_for_virtual(&file.virtual_path),
            Some(expected.as_str())
        );
    }
}

#[test]
fn owned_source_failure_and_lenient_registration_preserve_borrowed_results() {
    let fixture = tempfile::TempDir::new().unwrap();
    let root = vize_carton::path::canonicalize_non_verbatim(fixture.path());
    let mut project = VirtualProject::new(&root).unwrap();
    for (name, content) in [
        ("Broken.vue", "<script setup lang=\"ts\">const =</script>"),
        ("Broken.tsx", "export default () => <div>"),
        ("Unsupported.txt", "雪🌸"),
    ] {
        let path = root.join(name);
        let borrowed = build_registered_file(
            &path,
            Cow::Borrowed(content),
            project.path_build_context(&path, None),
        );
        let owned = build_registered_file(
            &path,
            Cow::Owned(content.into()),
            project.path_build_context(&path, None),
        );
        match (borrowed, owned) {
            (Ok(left), Ok(right)) => assert_registered_equal(&left, &right),
            (Err(left), Err(right)) => assert_debug_equal(&left, &right),
            _ => panic!("ownership changed build acceptance"),
        }
    }
    let valid = root.join("Valid.ts");
    fs::write(&valid, "export const value = 1;\r\n").unwrap();
    let missing = root.join("Missing.ts");
    assert!(project.register_canonical_paths_lenient(&[missing.clone(), valid.clone()]));
    let mut expected = VirtualProject::new(&root).unwrap();
    expected
        .register_path_with_content(&valid, "export const value = 1;\r\n")
        .unwrap();
    assert_eq!(
        project_observation(&project),
        project_observation(&expected)
    );
    assert!(project.register_path(&missing).is_err());
    assert!(project.register_ts_file(&missing).is_err());
    assert_eq!(
        project_observation(&project),
        project_observation(&expected)
    );
}
