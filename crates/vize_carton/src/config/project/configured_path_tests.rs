use std::path::{Path, PathBuf};

use super::{ProjectModel, TypeCheckerConfig};

#[derive(Debug)]
struct OriginalProjectModel {
    root: Option<PathBuf>,
    config_source: Option<PathBuf>,
    tsconfig: Option<PathBuf>,
}

impl OriginalProjectModel {
    // The complete constructor method is copied from 609a688ae09c01a52a3c2ffa22c2acef742691d1,
    // crates/vize_carton/src/config/project.rs. `Self` names this test-only carrier.
    pub fn new(
        root: Option<&Path>,
        config_source: Option<&Path>,
        checker: &TypeCheckerConfig,
    ) -> Self {
        let base = config_source.and_then(Path::parent).or(root);
        let tsconfig = checker.tsconfig.as_deref().map(|path| {
            let path = Path::new(path);
            if path.is_absolute() {
                path.to_path_buf()
            } else {
                base.map_or_else(|| path.to_path_buf(), |base| base.join(path))
            }
        });
        Self {
            root: root.map(Path::to_path_buf),
            config_source: config_source.map(Path::to_path_buf),
            tsconfig,
        }
    }
}

fn original_admission(base: &Path, checker: &TypeCheckerConfig) -> Option<PathBuf> {
    // Reconstructed receiver carrier for the selected expression in 609a688ae09c01a52a3c2ffa22c2acef742691d1,
    // crates/vize_maestro/src/server/state/config/project.rs: `checker` replaces
    // `loaded.config.type_checker`; the original path materialization is unchanged.
    checker.tsconfig.as_deref().map(|path| base.join(path))
}

fn assert_exact_path(actual: Option<&Path>, expected: Option<&Path>) {
    // Path equality normalizes some spelling. Compare the entire native string,
    // including trailing separators and authored `.` / `..` components.
    assert_eq!(actual.map(Path::as_os_str), expected.map(Path::as_os_str));
}

fn checker(configured: Option<&str>) -> TypeCheckerConfig {
    TypeCheckerConfig {
        tsconfig: configured.map(Into::into),
        ..Default::default()
    }
}

fn contrast_constructor(
    roots: &[Option<&str>],
    sources: &[Option<&str>],
    configured_paths: &[Option<&str>],
) {
    for &root in roots {
        for &source in sources {
            for &configured in configured_paths {
                let root = root.map(Path::new);
                let source = source.map(Path::new);
                let checker = checker(configured);
                let original = OriginalProjectModel::new(root, source, &checker);
                let actual = ProjectModel::new(root, source, &checker);
                assert_exact_path(actual.root(), original.root.as_deref());
                assert_exact_path(actual.config_source(), original.config_source.as_deref());
                assert_exact_path(actual.tsconfig(), original.tsconfig.as_deref());
                assert_exact_path(
                    ProjectModel::configured_tsconfig_path(root, source, &checker).as_deref(),
                    original.tsconfig.as_deref(),
                );
            }
        }
    }
}

fn contrast_admission(bases: &[&str], configured_paths: &[Option<&str>]) {
    for base in bases {
        for &configured in configured_paths {
            let base = Path::new(base);
            let checker = checker(configured);
            assert_exact_path(
                ProjectModel::configured_tsconfig_path_from_base(base, &checker).as_deref(),
                original_admission(base, &checker).as_deref(),
            );
        }
    }
}

const CONFIGURED_PATHS: &[Option<&str>] = &[
    None,
    Some(""),
    Some("tsconfig.app.json"),
    Some("./tsconfig.app.json"),
    Some("nested/../tsconfig.app.json"),
    Some("../tsconfig.app.json"),
    Some("/external/tsconfig.app.json"),
    Some("/"),
];

#[test]
fn constructor_matches_original_full_paths_for_all_root_and_source_combinations() {
    contrast_constructor(
        &[
            None,
            Some(""),
            Some("work"),
            Some("./work/../root"),
            Some("/work"),
        ],
        &[
            None,
            Some(""),
            Some("vize.config.json"),
            Some("settings/vize.config.json"),
            Some("./settings/../config/vize.config.json"),
            Some("/settings/vize.config.json"),
            Some("/"),
        ],
        CONFIGURED_PATHS,
    );
}

#[test]
fn known_base_admission_matches_original_full_paths() {
    contrast_admission(
        &["", "work", "./work/../root", "/work/settings", "/"],
        CONFIGURED_PATHS,
    );
}

#[test]
fn configured_selection_borrows_the_complete_authored_path() {
    for &configured in CONFIGURED_PATHS {
        let checker = checker(configured);
        let actual = ProjectModel::configured_tsconfig(&checker);
        assert_exact_path(actual, configured.map(Path::new));
        if let (Some(actual), Some(authored)) = (actual, checker.tsconfig.as_deref()) {
            assert!(std::ptr::eq(actual, Path::new(authored)));
        }
    }
}

#[cfg(unix)]
#[test]
fn unix_admission_preserves_complete_join_spelling() {
    let base = Path::new("/work/settings");
    for (configured, expected) in [
        ("", "/work/settings/"),
        ("./tsconfig.app.json", "/work/settings/./tsconfig.app.json"),
        (
            "nested/../tsconfig.app.json",
            "/work/settings/nested/../tsconfig.app.json",
        ),
        ("/external/tsconfig.app.json", "/external/tsconfig.app.json"),
        ("/", "/"),
    ] {
        let checker = checker(Some(configured));
        assert_exact_path(
            ProjectModel::configured_tsconfig_path_from_base(base, &checker).as_deref(),
            Some(Path::new(expected)),
        );
    }
    contrast_admission(
        &["relative/base", "/", "/work//settings/"],
        CONFIGURED_PATHS,
    );
}

#[cfg(windows)]
#[test]
fn windows_constructor_and_admission_preserve_their_original_path_policies() {
    let configured = &[
        None,
        Some(""),
        Some(r"tsconfig.app.json"),
        Some(r".\nested\..\tsconfig.app.json"),
        Some(r"C:tsconfig.app.json"),
        Some(r"C:\external\tsconfig.app.json"),
        Some(r"\external\tsconfig.app.json"),
        Some(r"\\server\share\tsconfig.app.json"),
        Some(r"\\?\C:\external\tsconfig.app.json"),
        Some(r"\\?\UNC\server\share\tsconfig.app.json"),
        Some(r"\\.\C:\external\tsconfig.app.json"),
        Some("/"),
    ];
    contrast_constructor(
        &[
            None,
            Some(""),
            Some(r"C:\work"),
            Some(r"C:work"),
            Some(r"\work"),
            Some(r"\\server\share\work"),
            Some(r"\\?\C:\work"),
            Some(r"\\?\UNC\server\share\work"),
        ],
        &[
            None,
            Some(""),
            Some(r"C:\settings\vize.config.json"),
            Some(r"C:settings\vize.config.json"),
            Some(r"\settings\vize.config.json"),
            Some(r"\\server\share\settings\vize.config.json"),
            Some(r"\\?\C:\settings\vize.config.json"),
            Some(r"\\?\UNC\server\share\settings\vize.config.json"),
        ],
        configured,
    );
    contrast_admission(
        &[
            "",
            r"C:\work\settings",
            r"C:work\settings",
            r"\work\settings",
            r"\\server\share\settings",
            r"\\?\C:\work\settings",
            r"\\?\UNC\server\share\settings",
        ],
        configured,
    );
}
