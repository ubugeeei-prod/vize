//! The complete h() diagnostic successor; original inputs and pack remain frozen.
use super::super::fix_history_contract::{Case, Diagnostic, Pack};
use super::super::fix_history_observation::digest;
use std::path::Path;

pub(super) fn expected(fixtures: &Path, frozen_pack: &[u8], case: &Case) -> Vec<Diagnostic> {
    assert_eq!(
        digest(frozen_pack),
        "9e5bb91fd64abba40ee30ad3555af02d3b06c521f5ae09eee780f67f0caa4819"
    );
    for (path, hash) in [
        (
            "tsconfig.json.txt",
            "e36b280dce185f4be85cbff1838c0ee06d8d7a46b38b3e63df995c0decd7b13b",
        ),
        (
            "src/Counter.vue.txt",
            "683ecf26044730e8ed0007636d810fd1306d33fd68dad675f26ef44e0f51d852",
        ),
        (
            "src/render.ts.txt",
            "56b3c17668215a27a6fd32a5f6914bb403413db366e5ceb7393bf2d7e4b95940",
        ),
    ] {
        assert_eq!(digest(&std::fs::read(fixtures.join(path)).unwrap()), hash);
    }
    let bytes = std::fs::read(fixtures.join("public-props-14332.json")).unwrap();
    assert_eq!(
        digest(&bytes),
        "dc978c842639c7809f52be38d22adde8b7b7b55feec3ecfdd8c48ef0caafe34e"
    );
    let current: Pack = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(
        current.source_revision,
        "e3562683a2a13c1dcaa8103d670e9023f6fc2249"
    );
    assert_eq!(current.cases.len(), 1);
    let selected = current.cases.into_iter().next().unwrap();
    assert_eq!(selected.id, case.id);
    assert_eq!(selected.id, "missing-and-wrong-props");
    assert_eq!(
        selected
            .inputs
            .iter()
            .map(|i| (&i.file, &i.source))
            .collect::<Vec<_>>(),
        case.inputs
            .iter()
            .map(|i| (&i.file, &i.source))
            .collect::<Vec<_>>()
    );
    assert_eq!(case.diagnostics.len(), 2);
    assert_eq!(selected.diagnostics.len(), 2);
    for (previous, current) in case.diagnostics.iter().zip(&selected.diagnostics) {
        assert_eq!(previous.file, current.file);
        assert_eq!(previous.line, current.line);
        assert_eq!(previous.severity, current.severity);
        assert_eq!(previous.code, current.code);
        assert_eq!(current.code, Some(2769));
    }
    assert_eq!(selected.diagnostics[0].column, case.diagnostics[0].column);
    assert_eq!(
        selected.diagnostics[0].message,
        case.diagnostics[0].message.replacen(
            " & ComponentCustomProperties",
            " & Readonly<...> & ComponentCustomProperties",
            1,
        )
    );
    assert_eq!(
        (case.diagnostics[1].column, selected.diagnostics[1].column),
        (33, 35)
    );
    assert_eq!(
        selected.diagnostics[1].message,
        "No overload matches this call.\nThe last overload gave the following error.\nType 'string' is not assignable to type 'number'."
    );
    selected.diagnostics
}
