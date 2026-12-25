use super::{Additions, DIRECTORY, Manifest, Walk};
use crate::support::vue_setup::{observe, slice};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use vize_ir_l2::framework::vue::{ReactiveSource, SetupBindingKind};
use vize_semantic::reactivity::ReactiveKind;
use vize_shared_lib::cstr;

const PATH: &str = "Added.vue";
const SOURCE: &str = "<script setup>import Child from './Child.vue'; import { ref } from 'vue'; const fresh = ref(1);</script><template><Child /></template>";
const MANIFEST: &str = r#"{
  "schemaVersion": 1,
  "files": [{
    "path": "Added.vue",
    "sha256": "aac778156a50da9b66772be0d797a073cd7c35bf7c5914b4732237ecbaa68d58",
    "differences": [{"name":"ref","native":"Some(SetupConst)","oracle":"Some(SetupMaybeRef)"}],
    "reactiveSources": [{"name":"fresh","native":"Some(Ref)","oracle":"Some(Ref)"}]
  }]
}"#;

struct Fixture(PathBuf);

impl Fixture {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let root = std::env::temp_dir().join(
            cstr!(
                "vize-setup-additions-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            )
            .as_str(),
        );
        std::fs::create_dir(&root).expect("owned test root");
        std::fs::create_dir_all(root.join(DIRECTORY)).expect("registry directory");
        std::fs::write(root.join(PATH), SOURCE).expect("original SFC");
        std::fs::write(root.join(DIRECTORY).join("feature.json"), MANIFEST).expect("witness");
        Self(root)
    }

    fn load(&self, walk: Walk) -> Additions {
        Additions::load(&self.0, &[self.0.join(PATH)], walk)
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        std::fs::remove_dir_all(&self.0).expect("remove only the owned test root");
    }
}

fn rejected(action: impl FnOnce()) {
    assert!(std::panic::catch_unwind(std::panic::AssertUnwindSafe(action)).is_err());
}

#[test]
fn registry_consumes_the_actual_native_and_croquis_observations() {
    let fixture = Fixture::new();
    let (content, base, facts) = observe(SOURCE).expect("original setup script");
    let facts = facts.expect("admitted native setup analysis");
    let oracle = vize_semantic::script_parser::parse_script_setup(&content);
    let binding = |name| {
        facts
            .bindings()
            .iter()
            .find(|binding| slice(&content, base, binding.name).as_deref() == Some(name))
            .expect("actual native binding")
    };
    let mut differences = fixture.load(Walk::Differences);
    differences.source(Path::new(PATH), SOURCE);
    assert_eq!(
        oracle.bindings.get("ref"),
        Some(vize_ast::BindingType::SetupMaybeRef)
    );
    assert!(differences.difference(
        Path::new(PATH),
        "ref",
        Some(crate::croquis_view(binding("ref").kind)),
        oracle.bindings.get("ref").and_then(crate::croquis_kind)
    ));
    differences.finish();

    let mut reactive = fixture.load(Walk::Reactive);
    reactive.source(Path::new(PATH), SOURCE);
    let expected = oracle
        .reactivity
        .sources()
        .iter()
        .find(|source| source.name == "fresh")
        .expect("actual Croquis source");
    assert!(reactive.reactive(
        Path::new(PATH),
        "fresh",
        binding("fresh").source,
        Some(expected.kind)
    ));
    reactive.finish();
}

#[test]
fn unregistered_observations_stay_in_the_original_bucket() {
    let fixture = Fixture::new();
    let mut additions = fixture.load(Walk::Differences);
    additions.source(Path::new(PATH), SOURCE);
    assert!(!additions.difference(
        Path::new(PATH),
        "notRegistered",
        Some(SetupBindingKind::SetupConst),
        Some(SetupBindingKind::SetupMaybeRef)
    ));
    assert!(additions.difference(
        Path::new(PATH),
        "ref",
        Some(SetupBindingKind::SetupConst),
        Some(SetupBindingKind::SetupMaybeRef)
    ));
    additions.finish();
}

#[test]
fn source_and_binding_witness_mutants_are_refused() {
    let fixture = Fixture::new();
    rejected(|| fixture.load(Walk::Differences).finish());
    rejected(|| {
        let mut additions = fixture.load(Walk::Differences);
        additions.source(Path::new(PATH), SOURCE);
        additions.finish();
    });
    rejected(|| {
        fixture
            .load(Walk::Differences)
            .source(Path::new(PATH), "changed bytes")
    });
    rejected(|| {
        let mut additions = fixture.load(Walk::Differences);
        additions.source(Path::new(PATH), SOURCE);
        additions.difference(
            Path::new(PATH),
            "ref",
            Some(SetupBindingKind::SetupLet),
            Some(SetupBindingKind::SetupMaybeRef),
        );
    });
    rejected(|| {
        let mut additions = fixture.load(Walk::Differences);
        additions.source(Path::new(PATH), SOURCE);
        additions.difference(
            Path::new(PATH),
            "ref",
            Some(SetupBindingKind::SetupConst),
            Some(SetupBindingKind::SetupConst),
        );
    });
    rejected(|| {
        let mut additions = fixture.load(Walk::Reactive);
        additions.source(Path::new(PATH), SOURCE);
        additions.reactive(
            Path::new(PATH),
            "fresh",
            Some(ReactiveSource::Computed),
            Some(ReactiveKind::Ref),
        );
    });
    rejected(|| {
        let mut additions = fixture.load(Walk::Reactive);
        additions.source(Path::new(PATH), SOURCE);
        additions.reactive(
            Path::new(PATH),
            "fresh",
            Some(ReactiveSource::Ref),
            Some(ReactiveKind::Computed),
        );
    });
    rejected(|| {
        let mut additions = fixture.load(Walk::Reactive);
        additions.source(Path::new(PATH), SOURCE);
        for _ in 0..2 {
            additions.reactive(
                Path::new(PATH),
                "fresh",
                Some(ReactiveSource::Ref),
                Some(ReactiveKind::Ref),
            );
        }
    });
}

#[test]
fn manifests_refuse_unknown_missing_duplicate_and_foreign_sources() {
    for input in [
        MANIFEST.replace(
            "\"schemaVersion\": 1,",
            "\"schemaVersion\": 1, \"unknown\": true,",
        ),
        MANIFEST.replace("\"schemaVersion\": 1,", ""),
        MANIFEST.replace(
            "\"schemaVersion\": 1,",
            "\"schemaVersion\": 1, \"schemaVersion\": 1,",
        ),
        MANIFEST.replace("\"name\":\"ref\",", ""),
        MANIFEST.replace("\"name\":\"ref\",", "\"name\":\"ref\",\"extra\":true,"),
    ] {
        assert!(serde_json::from_str::<Manifest>(&input).is_err());
    }
    let fixture = Fixture::new();
    let registry = fixture.0.join(DIRECTORY).join("feature.json");
    std::fs::write(&registry, MANIFEST.replace("Added.vue", "Missing.vue"))
        .expect("missing source mutant");
    rejected(|| {
        fixture.load(Walk::Differences);
    });
    std::fs::write(&registry, MANIFEST.replace("Added.vue", "../Added.vue"))
        .expect("foreign path mutant");
    rejected(|| {
        fixture.load(Walk::Differences);
    });
    std::fs::write(&registry, MANIFEST).expect("restore original witness");
    let mut duplicate: serde_json::Value = serde_json::from_str(MANIFEST).expect("original JSON");
    let bindings = duplicate["files"][0]["differences"]
        .as_array_mut()
        .expect("binding list");
    bindings.push(bindings.first().expect("original binding").clone());
    std::fs::write(
        &registry,
        serde_json::to_vec(&duplicate).expect("duplicate JSON"),
    )
    .expect("duplicate binding mutant");
    rejected(|| {
        fixture.load(Walk::Differences);
    });
    std::fs::write(&registry, MANIFEST).expect("restore original witness");
    std::fs::write(fixture.0.join(DIRECTORY).join("duplicate.json"), MANIFEST)
        .expect("duplicate source mutant");
    rejected(|| {
        fixture.load(Walk::Differences);
    });
}
