//! Original host-observation reference plus causal marker lifecycle checks.

use super::super::{DirectoryMarkerCache, document_root_with_markers, uncached_directory_markers};
use std::path::{Path, PathBuf};

// Byte-frozen production function at96a067b03dae28c6ffdd7aec7d90b604a9a16219;
// only the function identifier changes. Readers/caches/counters stay original.
fn original_document_root_with_markers<'a>(
    path: &'a Path,
    workspace: &'a Path,
    cache: Option<&DirectoryMarkerCache>,
) -> &'a Path {
    vize_l0::micro_span!("maestro.project.document_root", {
        let mut directory = path.parent().unwrap_or(workspace);
        let mut package_root = None;
        let mut vite_root = None;
        while directory.starts_with(workspace) {
            vize_l0::micro_count!("fs.directory_scan.calls", 1);
            let markers = cache.map_or_else(
                || uncached_directory_markers(directory).unwrap_or_default(),
                |cache| cache.markers(directory),
            );
            if markers.typescript {
                if package_root.is_some()
                    && let Some(vite_root) = vite_root
                {
                    return vite_root;
                }
                return directory;
            }
            if vite_root.is_none() && package_root.is_none() && markers.vite {
                vite_root = Some(directory);
            }
            if package_root.is_none() && markers.package {
                package_root = Some(directory);
            }
            if directory == workspace {
                break;
            }
            let Some(parent) = directory.parent() else {
                break;
            };
            directory = parent;
        }
        vite_root.or(package_root).unwrap_or(workspace)
    })
}

#[derive(Default)]
struct PairedMarkers {
    original: DirectoryMarkerCache,
    candidate: DirectoryMarkerCache,
}

impl PairedMarkers {
    fn assert_packet(&self, source: &Path, workspace: &Path, expected: &Path) {
        // Each lane has its own unchanged cache, fed by the same actual disk
        // state. Root bytes and host scan transitions are both authoritative.
        let before = [
            original_document_root_with_markers(source, workspace, None).to_path_buf(),
            original_document_root_with_markers(source, workspace, Some(&self.original))
                .to_path_buf(),
        ];
        let after = [
            document_root_with_markers(source, workspace, None).to_path_buf(),
            document_root_with_markers(source, workspace, Some(&self.candidate)).to_path_buf(),
        ];
        assert_eq!(before, [expected.to_path_buf(), expected.to_path_buf()]);
        assert_eq!(after, before, "complete root packet, source {source:?}");
        #[cfg(target_os = "linux")]
        assert_eq!(
            self.candidate.scans(),
            self.original.scans(),
            "same marker-cache scan transitions, source {source:?}"
        );
    }
}

#[test]
fn original_cached_and_uncached_packets_survive_unannounced_marker_lifecycle() {
    let fixture = tempfile::tempdir().unwrap();
    let workspace = fixture.path();
    let package = workspace.join("packages/a");
    let source_dir = package.join("src");
    let sibling = workspace.join("packages/b/src");
    std::fs::create_dir_all(&source_dir).unwrap();
    std::fs::create_dir_all(&sibling).unwrap();
    let document = source_dir.join("Unsaved.vue");
    let other = sibling.join("Sibling.vue");
    let root_config = workspace.join("tsconfig.json");
    let package_manifest = package.join("package.json");
    let vite = package.join("vite.config.arbitrary");
    let generated = source_dir.join("tsconfig.generated.𐐀.json");
    let ignored = source_dir.join("tsconfig.generated.json.txt");
    let javascript = source_dir.join("jsconfig.json");
    std::fs::write(&root_config, "{}").unwrap();
    let pair = PairedMarkers::default();
    pair.assert_packet(&document, workspace, workspace);
    pair.assert_packet(&document, workspace, workspace);
    pair.assert_packet(&other, workspace, workspace);

    std::fs::write(&package_manifest, "{}").unwrap();
    std::fs::write(&vite, "export default {};").unwrap();
    pair.assert_packet(&document, workspace, &package);
    pair.assert_packet(&other, workspace, workspace);

    // Names, including arbitrary/Unicode suffixes, are the historical LSP
    // contract. The shared decision must not replace them with is_file checks.
    std::fs::write(&generated, "{}").unwrap();
    pair.assert_packet(&document, workspace, &source_dir);
    std::fs::rename(&generated, &ignored).unwrap();
    pair.assert_packet(&document, workspace, &package);
    std::fs::rename(&ignored, &javascript).unwrap();
    pair.assert_packet(&document, workspace, &source_dir);
    std::fs::remove_file(&javascript).unwrap();
    std::fs::create_dir(&javascript).unwrap();
    pair.assert_packet(&document, workspace, &source_dir);
    std::fs::remove_dir(&javascript).unwrap();
    pair.assert_packet(&document, workspace, &package);

    let ordinary = source_dir.join("ordinary.txt");
    std::fs::write(&ordinary, "one").unwrap();
    pair.assert_packet(&document, workspace, &package);
    std::fs::write(&ordinary, "two").unwrap();
    pair.assert_packet(&document, workspace, &package);

    #[cfg(target_os = "linux")]
    let modified = std::fs::metadata(&source_dir).unwrap().modified().unwrap();
    std::fs::write(&generated, "{}").unwrap();
    #[cfg(target_os = "linux")]
    std::fs::File::open(&source_dir)
        .unwrap()
        .set_times(std::fs::FileTimes::new().set_modified(modified))
        .unwrap();
    pair.assert_packet(&document, workspace, &source_dir);
    std::fs::remove_file(&generated).unwrap();
    pair.assert_packet(&document, workspace, &package);

    std::fs::remove_file(&vite).unwrap();
    pair.assert_packet(&document, workspace, workspace);
    std::fs::remove_file(&root_config).unwrap();
    pair.assert_packet(&document, workspace, &package);
    pair.assert_packet(&other, workspace, workspace);
    std::fs::remove_file(&package_manifest).unwrap();
    pair.assert_packet(&document, workspace, workspace);
}

#[cfg(unix)]
#[test]
fn original_packets_keep_alias_spelling_and_dangling_marker_names() {
    let fixture = tempfile::tempdir().unwrap();
    let physical = fixture.path().join("actual");
    let authored = fixture.path().join("editor");
    let package = physical.join("package");
    let source_dir = package.join("src");
    std::fs::create_dir_all(&source_dir).unwrap();
    std::fs::write(physical.join("tsconfig.json"), "{}").unwrap();
    std::fs::write(package.join("package.json"), "{}").unwrap();
    std::fs::write(package.join("vite.config.mjs"), "export default {};").unwrap();
    std::os::unix::fs::symlink(&physical, &authored).unwrap();
    let document = authored.join("package/src/Unsaved.vue");
    let pair = PairedMarkers::default();
    pair.assert_packet(&document, &authored, &authored.join("package"));
    let target = fixture.path().join("outside.json");
    let marker = source_dir.join("tsconfig.link.json");
    std::fs::write(&target, "{}").unwrap();
    std::os::unix::fs::symlink(&target, &marker).unwrap();
    pair.assert_packet(&document, &authored, &authored.join("package/src"));
    std::fs::remove_file(&target).unwrap();
    pair.assert_packet(&document, &authored, &authored.join("package/src"));
    std::fs::remove_file(&marker).unwrap();
    pair.assert_packet(&document, &authored, &authored.join("package"));
}

#[test]
fn original_packets_keep_parentless_outside_missing_and_nondirectory_inputs() {
    let fixture = tempfile::tempdir().unwrap();
    let workspace = fixture.path();
    std::fs::write(workspace.join("tsconfig.json"), "{}").unwrap();
    let pair = PairedMarkers::default();
    for source in [
        PathBuf::new(),
        PathBuf::from("/"),
        workspace.join("missing/Unsaved.vue"),
    ] {
        pair.assert_packet(&source, workspace, workspace);
    }
    let file = workspace.join("not-a-directory");
    std::fs::write(&file, "plain").unwrap();
    pair.assert_packet(&file.join("Unsaved.vue"), workspace, workspace);
    pair.assert_packet(
        &workspace.with_file_name("outside").join("Unsaved.vue"),
        workspace,
        workspace,
    );
}
