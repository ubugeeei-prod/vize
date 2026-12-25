//! The repository's `<script setup>` corpus observed by `SetupObserver`.

use std::path::{Path, PathBuf};

use vize_ir_l1::container::{
    Vue,
    vue::{DescriptorOptions, ScriptRole},
};
use vize_ir_l1::embed::{
    EmbedSource,
    syntax::{ProgramOptions, parse_program_once},
};
use vize_ir_l1::markup::SurfaceParseOptions;
use vize_ir_l2::framework::vue::{SetupAnalysis, SetupAnalysisIncomplete, SetupObserver};
use vize_ir_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};
use vize_shared_lib::{
    Allocator, String,
    config::{VueDialect, VueVersion},
};

/// Repository trees holding `.vue` files, relative to the workspace root.
const CORPUS: &[&str] = &[
    "tests/_fixtures",
    "tests/fixtures",
    // `shared/lib` came from `davinci/`, which this corpus never walked.
    "shared/carton",
    "shared/corsa",
    "shared/i18n",
    "shared/incremental",
    "compiler",
    "semantic",
    "content_mapper",
    "compose",
    "typechecker",
    "linter",
    "formatter",
    "language_tools/server",
    "gallery/core",
    "gallery/adapters/nuxt",
    "gallery/adapters/vite-plugin",
    "tui",
    "ui",
    "inspector",
    "builders",
    "ffi",
    "cli",
    "playground",
    "examples",
];
const SKIPPED_DIRECTORIES: &[&str] = &["node_modules", "target", "dist", ".git"];

fn collect(directory: &Path, files: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name();
        if path.is_dir() {
            // Source archives repeat files already compared at their authored paths.
            // They are generated and ignored: the CLI's registry test emits the UI and
            // composable ones into this checkout when it runs before this walk.
            let source_archive = name == "registry"
                && (directory.ends_with("ui/core")
                    || directory.ends_with("compose/core")
                    || directory
                        .parent()
                        .is_some_and(|group| group.ends_with("ui/lib")));
            if !source_archive && !SKIPPED_DIRECTORIES.iter().any(|skip| name == *skip) {
                collect(&path, files);
            }
        } else if path.extension().is_some_and(|extension| extension == "vue") {
            files.push(path);
        }
    }
}

/// The workspace root and every corpus `.vue` file, sorted.
pub fn corpus() -> (PathBuf, Vec<PathBuf>) {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut files = Vec::new();
    for tree in CORPUS {
        collect(&root.join(tree), &mut files);
    }
    // Tests in other crates run beside this walk and may write `.vue` files
    // into these trees; only the committed corpus counts.
    let tracked = tracked_vue_files(&root);
    files.retain(|file| {
        file.strip_prefix(&root)
            .is_ok_and(|relative| tracked.contains(relative))
    });
    files.sort();
    (root, files)
}

fn tracked_vue_files(root: &Path) -> std::collections::HashSet<PathBuf> {
    let output = repository_git(root)
        .args(["ls-files", "-z", "--"])
        .args(CORPUS.iter().map(|tree| format!("{tree}/*.vue")))
        .output()
        .expect("the corpus is read from a git checkout");
    assert!(output.status.success(), "git ls-files failed");
    output
        .stdout
        .split(|byte| *byte == 0)
        .filter(|path| !path.is_empty())
        .map(|path| PathBuf::from(std::str::from_utf8(path).expect("UTF-8 corpus path")))
        .collect()
}

/// Explicit repository roots must not inherit another worktree or index.
fn repository_git(root: &Path) -> std::process::Command {
    let mut command = std::process::Command::new("git");
    command.arg("-C").arg(root);
    for name in [
        "GIT_DIR",
        "GIT_COMMON_DIR",
        "GIT_WORK_TREE",
        "GIT_INDEX_FILE",
        "GIT_OBJECT_DIRECTORY",
        "GIT_ALTERNATE_OBJECT_DIRECTORIES",
        "GIT_NAMESPACE",
    ] {
        command.env_remove(name);
    }
    command
}

pub fn slice(source: &str, base: u32, span: vize_shared_lib::Span) -> Option<String> {
    source
        .get((span.start - base) as usize..(span.end - base) as usize)
        .map(String::from)
}

pub fn text(value: &str) -> String {
    String::from(value)
}

/// The facts of the file's `<script setup>` with its content and start, or
/// `None` when the native levels refuse the file first.
pub fn observe(
    source: &str,
) -> Option<(String, u32, Result<SetupAnalysis, SetupAnalysisIncomplete>)> {
    let arena = Allocator::default();
    let descriptor = Vue.observe_descriptor(
        &arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let view = descriptor.admitted().ok()?;
    let script = view.setup()?;
    assert_eq!(script.role(), ScriptRole::Setup);
    let block = script.block();
    let syntax = parse_program_once(
        &arena,
        EmbedSource::authored(source, block.span()).ok()?,
        ProgramOptions::module(script.lang()),
    );
    let admitted = syntax.admitted_program()?;
    let mut producer = L2IrProducer::new(&arena, descriptor.source()).ok()?;
    let mut observer = SetupObserver::new();
    producer
        .program_observed(
            ProgramInput::checked(admitted, block, script.container_index()).ok()?,
            ProgramScope::Nested,
            &mut observer,
        )
        .ok()?;
    let facts = observer.finish();
    let content = source.get(block.span().start as usize..block.span().end as usize)?;
    Some((String::from(content), block.span().start, facts))
}

#[test]
fn tracked_corpus_excludes_hydrated_gitlink_contents_and_untracked_files() {
    struct Directory(PathBuf);
    impl Directory {
        fn new() -> Self {
            static NEXT: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
            let root = std::env::temp_dir().join(format!(
                "vize-setup-corpus-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
            ));
            // Exclusive creation refuses a pre-existing directory or symlink.
            std::fs::create_dir(&root).unwrap();
            Self(root)
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }
    impl Drop for Directory {
        fn drop(&mut self) {
            std::fs::remove_dir_all(&self.0).unwrap();
        }
    }
    let directory = Directory::new();
    let root = directory.path();
    let git = |args: &[&str]| {
        let output = repository_git(root).args(args).output().unwrap();
        assert!(output.status.success(), "{output:?}");
    };
    git(&["init", "--quiet"]);
    let tracked = PathBuf::from("tests/_fixtures/Tracked.vue");
    std::fs::create_dir_all(root.join("tests/_fixtures/_git/hydrated")).unwrap();
    std::fs::write(root.join(&tracked), "<template />").unwrap();
    git(&["add", "tests/_fixtures/Tracked.vue"]);
    git(&[
        "update-index",
        "--add",
        "--cacheinfo",
        "160000,1111111111111111111111111111111111111111,tests/_fixtures/_git/hydrated",
    ]);
    let expected = std::collections::HashSet::from([tracked]);
    assert_eq!(tracked_vue_files(root), expected);
    std::fs::write(
        root.join("tests/_fixtures/_git/hydrated/Excluded.vue"),
        "<script setup>defineProps(['hydrated'])</script>",
    )
    .unwrap();
    std::fs::write(root.join("tests/_fixtures/Untracked.vue"), "<template />").unwrap();
    assert_eq!(tracked_vue_files(root), expected);

    const CONTROL: &str = "VIZE_TEST_CORPUS_FOREIGN_GIT_CONTROL";
    if std::env::var_os(CONTROL).is_none() {
        let foreign = Directory::new();
        let foreign_root = foreign.path();
        assert!(
            repository_git(foreign_root)
                .args(["init", "--quiet"])
                .status()
                .unwrap()
                .success()
        );
        std::fs::write(foreign_root.join("preserved.txt"), "caller index").unwrap();
        assert!(
            repository_git(foreign_root)
                .args(["add", "preserved.txt"])
                .status()
                .unwrap()
                .success()
        );
        let foreign_git = foreign_root.join(".git");
        let index = foreign_git.join("index");
        let before = std::fs::read(&index).unwrap();
        let thread = std::thread::current();
        let output = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", thread.name().unwrap()])
            .env(CONTROL, "1")
            .env("GIT_DIR", &foreign_git)
            .env("GIT_COMMON_DIR", &foreign_git)
            .env("GIT_WORK_TREE", foreign_root)
            .env("GIT_INDEX_FILE", &index)
            .env("GIT_OBJECT_DIRECTORY", foreign_git.join("objects"))
            .output()
            .unwrap();
        assert!(output.status.success(), "{output:?}");
        assert_eq!(
            std::fs::read(index).unwrap(),
            before,
            "caller index changed"
        );
    }
}
