//! Relocate the six Vite Plus provider paths after the supported Vue 3.6
//! runtime moves to rc.17: the provider resolves to the Vite Plus store
//! directory without the `@tsdown/css` peer, and every body stays.
use super::{Checked, Value, roster_hash, support};
use serde_json::json;
use std::fs;

const UPDATE: &str = "malformed-membership/provider-vue-oracle-update-20261202.json";
const UPDATE_HASH: &str = "887179935d2da4beec2d94be3552574e73fbdbca5011bd2ce49be79e833de4dc";
const PREVIOUS: &str = "malformed-membership/provider-dependency-audit-update-20261202.json";
const PREVIOUS_BINDING: &str = "tests/_fixtures/differential/typechecker/empty-vue-star-exports/malformed-membership/provider-dependency-audit-update-20261202.json";
const BEFORE: &str = "@voidzero-dev+vite-plus-core@0.1.24_@tsdown+css@0.22.14_@types+node@25.9.2_esbuild@0.28_af4fb1042324888f7c78876caf4c59e5/node_modules/@voidzero-dev/vite-plus-core/";
const AFTER: &str = "@voidzero-dev+vite-plus-core@0.1.24_@types+node@25.9.2_esbuild@0.28.1_jiti@2.7.0_sass@1_c4e46a438b21a94fd3248b891dea416f/node_modules/@voidzero-dev/vite-plus-core/";
const ENTRIES: [usize; 6] = [76, 77, 78, 79, 80, 81];

fn bound(binding: &Value, path: &str, body: &[u8]) -> bool {
    binding["path"] == path
        && binding["bytes"] == json!(body.len())
        && binding["sha256"] == support::hash(body)
}

/// Every caller reads the same authenticated record; authenticate it once.
fn load() -> Value {
    static LOADED: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
    LOADED.get_or_init(load_uncached).clone()
}

fn load_uncached() -> Value {
    let bytes = fs::read(support::corpus().join(UPDATE)).unwrap();
    assert_eq!(support::hash(&bytes), UPDATE_HASH);
    let record: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(record["version"], 1);
    assert_eq!(record["kind"], "exact-provider-roster-vue-oracle-successor");
    assert_eq!(record["nativeAcceptanceCredit"], false);
    record
}

/// The same path under the relocated store directory, or `None` when `path`
/// is not under the predecessor directory.
fn relocated(path: &Value, prefix: &str) -> Option<String> {
    let tail = path.as_str()?.strip_prefix(prefix)?.strip_prefix(BEFORE)?;
    Some(std::format!("{prefix}{AFTER}{tail}"))
}

pub(super) fn successor(
    members: &[Value],
    previous: &Value,
    mut provider_record: Value,
) -> Checked<(Value, Vec<Value>, Value)> {
    let record = load();
    let previous_bytes = fs::read(support::corpus().join(PREVIOUS))
        .map_err(|_| "complete dependency refresh predecessor")?;
    let previous_record: Value = serde_json::from_slice(&previous_bytes)
        .map_err(|_| "complete dependency refresh predecessor")?;
    if previous != &previous_record
        || !bound(
            &record["previousProviderDependencyRecord"],
            PREVIOUS_BINDING,
            &previous_bytes,
        )
    {
        return Err("exact frozen Vue oracle predecessor");
    }
    if members.len() != 86 || record["wholeBeforeRosterSha256"] != roster_hash(members) {
        return Err("complete Vue oracle predecessor roster");
    }
    let changes = record["changes"]
        .as_array()
        .ok_or("six Vue oracle path changes")?;
    if changes.len() != ENTRIES.len() {
        return Err("six Vue oracle path changes");
    }
    let mut current = members.to_vec();
    for (&entry, change) in ENTRIES.iter().zip(changes) {
        if change["entry"] != entry || change["before"] != members[entry] {
            return Err("six exact Vue oracle path changes");
        }
        let (Some(before), Some(after)) = (change["before"].as_array(), change["after"].as_array())
        else {
            return Err("whole provider triplets");
        };
        if before.len() != 3
            || after.len() != 3
            || relocated(&before[0], "providers/").as_deref() != after[0].as_str()
            || before[1..] != after[1..]
        {
            return Err("only the six declared Vue oracle paths may change");
        }
        current[entry] = change["after"].clone();
    }
    if record["wholeAfterRosterSha256"] != roster_hash(&current) {
        return Err("complete Vue oracle successor roster");
    }
    let roles = provider_record["providerRoles"]
        .as_array_mut()
        .ok_or("complete provider roles")?;
    if record["wholeBeforeProviderRolesSha256"] != roster_hash(roles) {
        return Err("complete Vue oracle predecessor roles");
    }
    for entry in [0, 1] {
        let path = &roles[entry]["manifestRelativePath"];
        let after = relocated(path, "").ok_or("two exact Vue oracle role changes")?;
        roles[entry]["manifestRelativePath"] = json!(after);
    }
    if record["wholeAfterProviderRolesSha256"] != roster_hash(roles) {
        return Err("complete Vue oracle successor roles");
    }
    Ok((record, current, provider_record))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn inputs() -> (Vec<Value>, Value, Value) {
        let mut first: Vec<Value> =
            serde_json::from_value(support::value("malformed-membership/part-00.json")).unwrap();
        let second: Vec<Value> =
            serde_json::from_value(support::value("malformed-membership/part-01.json")).unwrap();
        first.extend(second);
        let previous_roster = super::super::load();
        let roster = super::super::successor(&first, &previous_roster).unwrap();
        let (update, roster) =
            super::super::dependency_update::successor(&roster, &previous_roster).unwrap();
        let (refresh, roster, provider_record) =
            super::super::dependency_refresh::successor(&roster, &update).unwrap();
        let (audit, roster, provider_record) =
            super::super::dependency_audit::successor(&roster, &refresh, provider_record).unwrap();
        (roster, audit, provider_record)
    }

    #[test]
    fn exact_oracle_changes_only_the_six_provider_paths() {
        let (roster, previous, provider_record) = inputs();
        let (record, current, roles) = successor(&roster, &previous, provider_record).unwrap();
        for (index, (before, after)) in roster.iter().zip(&current).enumerate() {
            if let Some(change) = ENTRIES.iter().position(|entry| *entry == index) {
                assert_eq!(after, &record["changes"][change]["after"]);
                assert_eq!(before[1], after[1]);
                assert_eq!(before[2], after[2]);
            } else {
                assert_eq!(after, before);
            }
        }
        for entry in [0, 1] {
            let path = roles["providerRoles"][entry]["manifestRelativePath"]
                .as_str()
                .unwrap();
            assert!(path.strip_prefix(AFTER).is_some(), "{path}");
        }
    }

    #[test]
    fn foreign_predecessors_bodies_and_paths_are_refused() {
        let (roster, previous, provider_record) = inputs();
        let mut foreign_previous = previous.clone();
        foreign_previous["wholeAfterRosterSha256"] = json!(support::hash(b"foreign"));
        assert_eq!(
            successor(&roster, &foreign_previous, provider_record.clone()),
            Err("exact frozen Vue oracle predecessor")
        );
        let mut body = roster.clone();
        body[76][2] = json!(support::hash(b"foreign"));
        assert_eq!(
            successor(&body, &previous, provider_record.clone()),
            Err("complete Vue oracle predecessor roster")
        );
        let mut roles = provider_record;
        roles["providerRoles"][0]["manifestRelativePath"] = json!("foreign/package.json");
        assert_eq!(
            successor(&roster, &previous, roles),
            Err("complete Vue oracle predecessor roles")
        );
    }
}
