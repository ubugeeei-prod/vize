//! getSourceFile packets and getNodeId results from tsrs 7.1.0-beta.tsrs9
//! and 7.1.0-rc.5 on the script from #14936. Both encode source file ID 146.
use super::{Syntax, locations};
use corsa::api::NodeHandle;

const SOURCE: &str = include_str!(
    "../../../../../../../tests/_fixtures/differential/linter/native-tsrs-handles-14936/app.ts.txt"
);
const RC: &[u8] = include_bytes!(
    "../../../../../../../tests/_fixtures/differential/linter/native-tsrs-handles-14936/app-rc5.bin"
);
const BETA: &[u8] = include_bytes!(
    "../../../../../../../tests/_fixtures/differential/linter/native-tsrs-handles-14936/app-beta9.bin"
);

fn call(data: &[u8]) -> corsa::Result<NodeHandle> {
    assert_eq!(&SOURCE[54..60], "load()");
    Ok(locations(data, SOURCE, &[(54, 60)])?.remove(0))
}

#[test]
fn protocol_nine_keys_rc_nodes_but_preserves_beta_paths() {
    let handle = call(RC).unwrap();
    assert_eq!(
        handle.as_str(),
        "17.214.#146./private/tmp/vize-14936/src/app.ts"
    );
    assert_eq!(
        call(BETA).unwrap().as_str(),
        "17.215./private/tmp/vize-14936/src/app.ts"
    );
    let syntax = Syntax::read(RC).unwrap();
    assert_eq!(syntax.handle(17), Some(handle.clone()));
    assert_eq!(syntax.index_of(&handle), Some(17));
    let unkeyed = NodeHandle::from("17.214./private/tmp/vize-14936/src/app.ts");
    assert_eq!(syntax.index_of(&unkeyed), None);
}

#[test]
fn declarations_must_match_the_entire_source_file_id() {
    let mut changed = RC.to_vec();
    changed[44..52].copy_from_slice(&((1_u64 << 32) + 146).to_le_bytes());
    let syntax = Syntax::read(&changed).unwrap();
    assert_eq!(syntax.index_of(&call(RC).unwrap()), None);
    assert_eq!(syntax.index_of(&call(&changed).unwrap()), Some(17));
    changed[44..52].fill(0);
    assert!(call(&changed).is_err());
    assert!(Syntax::read(&changed).is_err());
}

/// TypeScript 7.1.2, target ESNext, same authored source as the RC.
/// getSymbolsAtLocations on both 6.#146 and 18.#146 resolves to declaration 3.
#[test]
fn protocol_ten_keys_calls_and_symbol_declarations_14946() {
    const STABLE: &[u8] = include_bytes!(
        "../../../../../../../tests/_fixtures/differential/linter/native-tsrs-handles-14936/app-ts712.bin"
    );
    let syntax = Syntax::read(STABLE).unwrap();
    let handle = call(STABLE).unwrap();
    assert_eq!(
        handle.as_str(),
        "17.214.#146./private/tmp/vize-14946/src/app.ts"
    );
    assert_eq!(syntax.index_of(&handle), Some(17));
    let declaration = NodeHandle::from("3.263.#146./private/tmp/vize-14946/src/app.ts");
    assert_eq!(syntax.index_of(&declaration), Some(3));
    assert_eq!(syntax.handle(3), Some(declaration));
    let stale = NodeHandle::from("3.263.#147./private/tmp/vize-14946/src/app.ts");
    assert_eq!(syntax.index_of(&stale), None);
    let nodes = super::word(STABLE, 40).unwrap() as usize;
    for (offset, value) in [
        (0, 11_u32 << 24),
        (44, 0),
        (60, 1),
        (nodes + super::NODE, 308),
    ] {
        let mut changed = STABLE.to_vec();
        changed[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
        assert!(call(&changed).is_err());
        assert!(Syntax::read(&changed).is_err());
    }
}
