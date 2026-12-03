//! The old four-case oracle has a closed source-defined facade context.
//! This does not establish historical CI use or substitute for the real-Vue successor.
#![expect(
    clippy::disallowed_macros,
    reason = "fixture path and digest assertions use std strings"
)]

use std::path::{Path, PathBuf};

use serde::Serialize;

use super::super::fix_history_observation::digest;

const PACK: &str = "library-generic-props-fallback-13021";
const TEST: &str =
    "library_generic_props_fallback::old_library_generic_props_follow_the_unknown_props_policy";
const PACK_SHA: &str = "c749f3fbc0a338e6f72a12b5686547962e8e7cd68a9d653626c63543b7a10bb6";
const CONTEXT_SHA: &str = "88102d0fd339e7d74101eb5795542c7fc08cf10418b80c4481e480cd462a8a51";
const CASES: &[&str] = &[
    "loose-fallthrough-valid",
    "declared-generic-prop-stays-inferred",
    "reported-default-loose",
    "reported-strict",
];
const INPUTS: &[(&str, &str)] = &[
    (
        "reported/src/App.vue.txt",
        "f2ce77e4bcdabdb187a94d11ab49eb31d1f591d0995df2fe525a871e7f637024",
    ),
    (
        "reported/src/MissingRequired.vue.txt",
        "e5d64323b7ac0830c3ac379042331cf08ef1caf13a9fb81229bb7eabdfe146e1",
    ),
    (
        "reported/src/Wrong.vue.txt",
        "55c7122a99cab74e34950e98cd4d416375387feb64bad380b184d622176fedc1",
    ),
    (
        "reported/src/libs.ts.txt",
        "6ab74c4afe8577dc5cc3685e4d421956ad4d3d474abb36e88b3db6d4497f0be7",
    ),
    (
        "reported/tsconfig.json.txt",
        "8280441d912b4f9ebdaa3b500f4493f81faa044ee712c9b996a23e1fe4bae2af",
    ),
    (
        "reported/tsconfig.strict.json.txt",
        "f5cd675998737d23a36eae24ef34ea1554ddf857638c76318cdba4014f7b551f",
    ),
    (
        "src/App.vue.txt",
        "a5df76e910a3c1d6d53868e0bab67e871a5c565f1e4e9c9c9414065d5803456a",
    ),
    (
        "src/Wrong.vue.txt",
        "f4adfe6b720f8d460c1ade297af6d1f8e168db2b5cb0388179c33f7523907579",
    ),
    (
        "src/libs.ts.txt",
        "1a03ac72d1bd04f1df514099135d7d5295e506835b092c5a5d6db38be0856ec1",
    ),
    (
        "tsconfig.json.txt",
        "696b818eccc4e1c15b2e4bd38a0baa9717e330f7444da3acb40cee49569bae56",
    ),
];
// Paths come from code, never from the context document being authenticated.
const FILES: &[(&str, usize, &str)] = &[
    (
        "vue/package.json",
        45,
        "a5f9083db5d369ace07dda95920a7ec1e4cde21e6fbda31fa8cfe1b80e131881",
    ),
    (
        "vue/index.d.ts",
        34,
        "b4602cbb11eccb755460d625d1d41e99c9f500b3e0b4fe6413c78f0d76a470ac",
    ),
    (
        "vue/jsx-runtime.d.ts",
        690,
        "0ccb288c891da71baed5a2f270270eafb9267558eec4c76e8670d4919fe145b9",
    ),
    (
        "vue/jsx.d.ts",
        449,
        "91aed3b0c96da34adfb39f5365d65f04c7697c0c79a5397631f596fb65ad69a3",
    ),
    (
        "@vue/runtime-dom/package.json",
        58,
        "543156f9c8e4492a749138d9a1312b77cbfca4a7d9e9673f4b1327ad2072d795",
    ),
    (
        "@vue/runtime-dom/index.d.ts",
        6635,
        "1d29eb7f22210f9cabb5593306e0f5acec66845e3687c8c59a607138468e1765",
    ),
    (
        "@vue/runtime-core/package.json",
        59,
        "bd10b0442ea1e89bb77305f0b16a19d46fbbfc8083bb340474b4668746cd2097",
    ),
    (
        "@vue/runtime-core/index.d.ts",
        41,
        "ee6e709463e780f31c5d5161cf979794443d0401aae10b304c47b5b051e4055a",
    ),
];

#[derive(Serialize)]
pub(crate) struct ProviderFile {
    file: String,
    bytes: usize,
    sha256: String,
}

#[derive(Serialize)]
struct Reference {
    path: String,
    sha256: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProviderObservation {
    kind: &'static str,
    reference: Reference,
    files: Vec<ProviderFile>,
    mirror_root: PathBuf,
    mirror_files: Vec<ProviderFile>,
}

pub(crate) struct HistoricalProvider {
    images: Vec<Vec<u8>>,
}

impl HistoricalProvider {
    pub(crate) fn load(
        root: &Path,
        name: &str,
        test: &str,
        fixture_pack: &[u8],
        case_ids: &[&str],
    ) -> Option<Self> {
        if name != PACK {
            return None;
        }
        assert_eq!(test, TEST);
        assert_eq!(case_ids, CASES);
        assert_eq!(digest(fixture_pack), PACK_SHA);
        let fixtures = root
            .join("tests/_fixtures/differential/typechecker")
            .join(PACK);
        for (source, sha) in INPUTS {
            let bytes =
                std::fs::read(fixtures.join(source)).expect("the original input must exist");
            assert_eq!(
                &digest(&bytes),
                sha,
                "all ten original source images stay frozen"
            );
        }
        let context = std::fs::read(fixtures.join("historical-provider/context.json"))
            .expect("the source-defined provider context must exist");
        assert_eq!(digest(&context), CONTEXT_SHA);
        let context: serde_json::Value =
            serde_json::from_slice(&context).expect("the pinned context must be JSON");
        let entries = context["files"]
            .as_array()
            .expect("the eight source images must be listed");
        assert_eq!(entries.len(), FILES.len());
        let images = FILES
            .iter()
            .zip(entries)
            .map(|(&(file, size, sha), entry)| {
                let source = format!("historical-provider/{file}.txt");
                assert_eq!(entry["file"], format!("node_modules/{file}"));
                assert_eq!(entry["source"], source);
                assert_eq!(entry["bytes"], size);
                assert_eq!(entry["sha256"], sha);
                let source = fixtures.join(source);
                assert!(
                    std::fs::symlink_metadata(&source)
                        .expect("source image metadata must exist")
                        .is_file()
                );
                let bytes = std::fs::read(source).expect("the exact source image must exist");
                assert_eq!(bytes.len(), size);
                assert_eq!(digest(&bytes), sha);
                bytes
            })
            .collect();
        Some(Self { images })
    }

    /// Runs before the ordinary real-Vue symlink branch, in a fresh project.
    pub(crate) fn install(&self, project: &Path) {
        assert!(!project.join("node_modules").exists());
        for ((file, _, _), bytes) in FILES.iter().zip(&self.images) {
            let destination = project.join("node_modules").join(file);
            std::fs::create_dir_all(
                destination
                    .parent()
                    .expect("provider file parent must exist"),
            )
            .expect("closed provider directories must be created");
            std::fs::write(destination, bytes).expect("exact provider bytes must be materialized");
        }
        self.verify_project(project);
    }

    /// Hash actual materialized bytes after native checking, before recording success.
    pub(crate) fn verify(&self, project: &Path, mirror: &Path, case: &str) -> ProviderObservation {
        assert!(CASES.contains(&case));
        let files = self.verify_project(project);
        let mirror_root =
            std::fs::canonicalize(mirror).expect("the actual checker mirror must exist");
        assert_ne!(
            mirror_root,
            std::fs::canonicalize(project).expect("the project must exist")
        );
        // The mirror may contain normal package symlinks and unrelated packages.
        // Only the closed eight Vue provider paths confer this context proof.
        let mirror_files = self.hash_files(&mirror_root);
        ProviderObservation {
            kind: "source-defined fixture facade",
            reference: Reference {
                path: format!("{PACK}/historical-provider/context.json"),
                sha256: CONTEXT_SHA,
            },
            files,
            mirror_root,
            mirror_files,
        }
    }

    fn verify_project(&self, project: &Path) -> Vec<ProviderFile> {
        let directory = project.join("node_modules");
        let mut actual_files = Vec::new();
        collect_files(&directory, &directory, &mut actual_files);
        actual_files.sort();
        let mut expected_files: Vec<_> = FILES
            .iter()
            .map(|(file, _, _)| PathBuf::from(file))
            .collect();
        expected_files.sort();
        assert_eq!(
            actual_files, expected_files,
            "the facade has exactly eight regular files"
        );
        self.hash_files(project)
    }

    fn hash_files(&self, root: &Path) -> Vec<ProviderFile> {
        FILES
            .iter()
            .zip(&self.images)
            .map(|(&(file, size, sha), expected)| {
                let file_path = root.join("node_modules").join(file);
                assert!(
                    std::fs::metadata(&file_path)
                        .expect("provider path must resolve")
                        .is_file()
                );
                let bytes = std::fs::read(file_path).expect("actual provider bytes must remain");
                assert_eq!(
                    &bytes, expected,
                    "actual provider bytes must match the copied image"
                );
                assert_eq!(bytes.len(), size);
                assert_eq!(digest(&bytes), sha);
                ProviderFile {
                    file: format!("node_modules/{file}"),
                    bytes: bytes.len(),
                    sha256: digest(&bytes),
                }
            })
            .collect()
    }
}

fn collect_files(root: &Path, directory: &Path, files: &mut Vec<PathBuf>) {
    assert!(
        std::fs::symlink_metadata(directory)
            .expect("provider directory metadata must exist")
            .is_dir()
    );
    for entry in std::fs::read_dir(directory).expect("provider directory must remain readable") {
        let entry = entry.expect("provider entry metadata must remain readable");
        let kind = entry
            .file_type()
            .expect("provider entry type must be available");
        if kind.is_dir() {
            collect_files(root, &entry.path(), files);
        } else {
            assert!(
                kind.is_file(),
                "provider symlinks and special files are forbidden"
            );
            files.push(
                entry
                    .path()
                    .strip_prefix(root)
                    .expect("provider file must stay inside root")
                    .to_path_buf(),
            );
        }
    }
}
