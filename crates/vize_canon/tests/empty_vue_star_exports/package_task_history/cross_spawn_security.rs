//! Preserve only the exact cross-spawn 7.1.1 security transition.
use crate::support;

const OLD_INTEGRITY: &str = "sha512-/PHUIV1x/hZLpJN8KmyV2aYkT8pll4RjQ59TmhwkL/9B4HdOtlBQ2pos6iB2cfVRzpGHk3HXlRa8sdVYrPjIYw==";
const NEW_INTEGRITY: &str = "sha512-5C1f5EJPk6MZcJQRmWrfv8T5Vo+9H/OIZTOJdrTAZlmQDeMdmZxMQD6IHJMkvmF253SajbDvJ8UHJy3xjj9tyA==";

fn identities(path: &str) -> Option<(&'static str, &'static str)> {
    match path {
        "pnpm-lock.yaml" => Some((
            "d53a15ef158744160800d893106f006081232a832beaa18cb79f02d09c43dfe0",
            "90b83e6b5324aa048614ab3b4eb5eba6de5e91a5589e778f96c4d5ebd472e6cf",
        )),
        "pnpm-workspace.yaml" => Some((
            "11ee813dd06c7e16b0a0369d2b9fe6583b146610bb12892c244bca1b9d8115d0",
            "e46a17b41faf7b2ee5c42f883e0bb77977365e6d7470c716bfb51faac32664ea",
        )),
        _ => None,
    }
}

fn inverse(path: &str, current: &[u8]) -> Option<Vec<u8>> {
    let mut original = std::str::from_utf8(current).ok()?.to_owned();
    let mut edits = vec![(
        "  cross-spawn@>=7.0.0 <7.1.1: 7.1.1\n",
        "  cross-spawn@>=7.0.0 <7.1.0: 7.1.0\n",
        1,
    )];
    if path == "pnpm-lock.yaml" {
        edits.extend([
            ("  cross-spawn@7.1.1:\n", "  cross-spawn@7.1.0:\n", 2),
            (
                "      cross-spawn: 7.1.1\n",
                "      cross-spawn: 7.1.0\n",
                6,
            ),
            (NEW_INTEGRITY, OLD_INTEGRITY, 1),
        ]);
    } else if path != "pnpm-workspace.yaml" {
        return None;
    }
    for (after, before, count) in edits {
        if original.matches(after).count() != count {
            return None;
        }
        original = original.replace(after, before);
    }
    Some(original.into_bytes())
}

pub(super) fn before_cross_spawn_security(path: &str, current: &[u8]) -> Option<Vec<u8>> {
    let successor = before_forge_private_key_security(path, current);
    let current = successor.as_deref().unwrap_or(current);
    let (after, before) = identities(path)?;
    if support::hash(current) != after {
        return None;
    }
    let original = inverse(path, current)?;
    (support::hash(&original) == before).then_some(original)
}

#[test]
fn exact_security_update_preserves_both_complete_historical_dependency_owners() {
    for path in ["pnpm-lock.yaml", "pnpm-workspace.yaml"] {
        let current = std::fs::read(support::repository().join(path)).unwrap();
        let (_, before) = identities(path).unwrap();
        let original = before_cross_spawn_security(path, &current).unwrap();
        assert_eq!(support::hash(&original), before);
        assert_eq!(
            super::source_distribution::before_source_distribution(path, &current),
            super::source_distribution::before_source_distribution(path, &original)
        );
        assert_eq!(
            super::source_distribution::read_dependency_owner(path).unwrap(),
            super::source_distribution::before_source_distribution(path, &original).unwrap()
        );
        assert!(super::source_distribution::before_source_distribution(path, &current).is_some());
        assert!(before_cross_spawn_security(path, &original).is_none());
        assert!(before_cross_spawn_security("foreign", &current).is_none());
        let mut changed = current.clone();
        changed.push(b'\n');
        assert!(before_cross_spawn_security(path, &changed).is_none());
        changed = current;
        changed[0] ^= 1;
        assert!(before_cross_spawn_security(path, &changed).is_none());
    }
}

#[test]
fn changed_leaf_counts_integrity_and_source_boundaries_cannot_create_history() {
    let path = "pnpm-lock.yaml";
    let current = std::fs::read(support::repository().join(path)).unwrap();
    let text = std::str::from_utf8(&current).unwrap();
    for (after, changed) in [
        ("cross-spawn@>=7.0.0 <7.1.1: 7.1.1", "cross-spawn: 7.1.1"),
        ("  cross-spawn@7.1.1:\n", "  cross-spawn@7.1.2:\n"),
        ("      cross-spawn: 7.1.1\n", "      cross-spawn: 7.1.2\n"),
        (NEW_INTEGRITY, OLD_INTEGRITY),
    ] {
        let changed = text.replacen(after, changed, 1);
        assert!(inverse(path, changed.as_bytes()).is_none());
        assert!(before_cross_spawn_security(path, changed.as_bytes()).is_none());
    }
    // A valid leaf inverse is insufficient: unrelated bytes still bind the
    // entire new and reconstructed old files, including unrelated consumers.
    let changed = text.replacen("lockfileVersion: '9.0'", "lockfileVersion: '8.0'", 1);
    assert!(inverse(path, changed.as_bytes()).is_some());
    assert!(before_cross_spawn_security(path, changed.as_bytes()).is_none());
    assert!(inverse("foreign", &current).is_none());
    assert!(inverse(path, &[0xff]).is_none());
}

// Forge's separate installed-source and real consumer laws grant current-graph
// acceptance. This inverse preserves history only and changes no older digest.
fn inverse_forge(path: &str, current: &[u8]) -> Option<Vec<u8>> {
    let mut text = std::str::from_utf8(current).ok()?.to_owned();
    let edits = match path {
        "pnpm-lock.yaml" => vec![
            ("  node-forge: 1.4.4\n", "  node-forge: 1.4.3\n", 2),
            ("  node-forge@1.4.4:", "  node-forge@1.4.3:", 2),
            (
                "sha512-T6VRRpF3+czIGcXW/LOeoD7Ej28d8CF1UMEAbJyJRUtYMvyXAgxUPW2kbUibumvV9LiUQAznJOFyeYclzSJMMg==",
                "sha512-P6wzfh6t70avmV8FrVEAd/36sOPJQ+hkaJVX1Laap9J/77m7M0eyozDvc8SwnDf4P7MP94gwbAAo0rg3YVXT+g==",
                1,
            ),
        ],
        "pnpm-workspace.yaml" => {
            vec![("  node-forge: \"1.4.4\"\n", "  node-forge: \"1.4.3\"\n", 1)]
        }
        _ => return None,
    };
    for (after, before, count) in edits {
        if text.matches(after).count() != count {
            return None;
        }
        text = text.replace(after, before);
    }
    Some(text.into_bytes())
}

fn before_forge_private_key_security(path: &str, current: &[u8]) -> Option<Vec<u8>> {
    let after = match path {
        "pnpm-lock.yaml" => "fe1740be58a6a1905d462a6633ab7fec67a7f76defc7a40e4348fd0879f6b36b",
        "pnpm-workspace.yaml" => "6ecbb26bd8806e89d0dc8e72586cbb1de04261978c0710ad9da9bb1dfd078cb6",
        _ => return None,
    };
    if support::hash(current) != after {
        return None;
    }
    let previous = inverse_forge(path, current)?;
    (support::hash(&previous) == identities(path)?.0).then_some(previous)
}

#[test]
fn exact_forge_security_update_preserves_every_older_dependency_byte() {
    for path in ["pnpm-lock.yaml", "pnpm-workspace.yaml"] {
        let current = std::fs::read(support::repository().join(path)).unwrap();
        let previous = before_forge_private_key_security(path, &current).unwrap();
        assert_eq!(support::hash(&previous), identities(path).unwrap().0);
        assert_eq!(
            before_cross_spawn_security(path, &current),
            before_cross_spawn_security(path, &previous)
        );
        assert!(before_forge_private_key_security(path, &previous).is_none());
        assert!(before_forge_private_key_security("foreign", &current).is_none());
        for leaf in if path == "pnpm-lock.yaml" {
            vec![
                "  node-forge: 1.4.4\n",
                "  node-forge@1.4.4:",
                "sha512-T6VRRpF3+czIGcXW/LOeoD7Ej28d8CF1UMEAbJyJRUtYMvyXAgxUPW2kbUibumvV9LiUQAznJOFyeYclzSJMMg==",
            ]
        } else {
            vec!["  node-forge: \"1.4.4\"\n"]
        } {
            let text = std::str::from_utf8(&current).unwrap();
            for changed in [
                text.replacen(leaf, "", 1),
                text.replacen(leaf, &leaf.repeat(2), 1),
            ] {
                assert!(inverse_forge(path, changed.as_bytes()).is_none());
                assert!(before_forge_private_key_security(path, changed.as_bytes()).is_none());
            }
        }
        let changed = [current.as_slice(), b"\n"].concat();
        assert!(inverse_forge(path, &changed).is_some());
        assert!(before_forge_private_key_security(path, &changed).is_none());
        let mut changed = current;
        changed[0] ^= 1;
        assert!(before_forge_private_key_security(path, &changed).is_none());
        assert!(inverse_forge(path, &[0xff]).is_none());
    }
}
