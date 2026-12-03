//! Historical609 public source loader/grammar/query route; no native claims.
use super::source_world_common::{self as common, Failure};
use serde_json::{Value, json};
use std::{fs, path::Path, sync::Arc};
use vize_atelier_sfc::{SfcParseOptions, parse_sfc, script::ScriptCompileContext};

fn observe_case(fixture: &common::Fixture, custody: &Path) -> Result<(Value, Value), Failure> {
    let (path, sources, source) = common::prepare(fixture, custody)?;
    let parsed = parse_sfc(&source, SfcParseOptions::default());
    common::checkpoint(
        custody,
        fixture,
        "02-root-descriptor.json",
        &json!({"fullDescriptor":format!("{parsed:?}")}),
    )?;
    let descriptor = parsed.map_err(|errors| format!("reference descriptor: {errors:?}"))?;
    let ordinary = descriptor
        .script
        .as_ref()
        .map(|script| script.content.as_ref());
    let setup = descriptor
        .script_setup
        .as_ref()
        .map(|script| script.content.as_ref())
        .ok_or("reference setup role missing")?;
    let selected_roles =
        usize::from(descriptor.script.is_some()) + usize::from(descriptor.script_setup.is_some());
    let selected_language = descriptor
        .script_setup
        .as_ref()
        .and_then(|script| script.lang.as_deref());
    let context = ScriptCompileContext::new(setup);
    let world = context.resolve_type_world_with_sources(
        path.to_str().ok_or("root path not UTF8")?,
        ordinary,
        false,
        &sources,
    );
    common::checkpoint(
        custody,
        fixture,
        "03-full-module-rows.json",
        &json!({"rootModule":world.root_module,"modules":common::modules(&world)}),
    )?;
    let again = context.resolve_type_world_with_sources(
        path.to_str().ok_or("root path not UTF8")?,
        ordinary,
        false,
        &sources,
    );
    let mut cached: Vec<_> = world
        .modules
        .iter()
        .filter(|(identity, row)| identity.as_str() != world.root_module && row.complete)
        .map(|(identity, row)| {
            let same = again
                .modules
                .get(identity)
                .is_some_and(|other| Arc::ptr_eq(row, other));
            json!({"module":identity,"sameCachedRow":same})
        })
        .collect();
    cached.sort_by(|a, b| a["module"].as_str().cmp(&b["module"].as_str()));
    let lookups: Vec<_> = fixture
        .lookups
        .iter()
        .map(|name| common::lookup(&world, name, world.resolve(&world.root_module, name)))
        .collect();
    common::checkpoint(custody, fixture, "04-full-lookups.json", &json!(lookups))?;
    let mut properties = Vec::new();
    for (index, name) in fixture.properties.iter().enumerate() {
        common::checkpoint(
            custody,
            fixture,
            &format!("05-property-{index}.intent.json"),
            &json!({"name":name,"module":world.root_module}),
        )?;
        let row = common::property_result(name, &world.resolve_properties(name));
        common::checkpoint(custody, fixture, &format!("05-property-{index}.json"), &row)?;
        properties.push(row);
    }
    let mut events = Vec::new();
    for (index, name) in fixture.events.iter().enumerate() {
        common::checkpoint(
            custody,
            fixture,
            &format!("06-event-{index}.intent.json"),
            &json!({"name":name,"module":world.root_module}),
        )?;
        let row = common::event_result(name, &world.resolve_events(name));
        common::checkpoint(custody, fixture, &format!("06-event-{index}.json"), &row)?;
        events.push(row);
    }
    let packet = common::packet(fixture, &world, lookups, properties, events);
    let limit_markers = world.modules.values().filter(|row| !row.complete).count();
    let witness = json!({"name":fixture.name,"kind":"historical-public-row-cache","actualRootSource":source.as_ref(),"actualOrdinarySource":ordinary,"actualSetupSource":setup,"selectedRootRoles":selected_roles,"selectedSetupLanguage":selected_language,"cachedDependencies":cached,"limitMarkers":limit_markers,"nativeAuthority":false});
    common::checkpoint(custody, fixture, "07-full-comparison-packet.json", &packet)?;
    common::checkpoint(custody, fixture, "08-actual-owner-custody.json", &witness)?;
    Ok((packet, witness))
}
pub fn observe(input: &Path, custody: &Path) -> Result<Vec<Value>, Failure> {
    let bytes = fs::read(input)?;
    let fixtures = common::begin(&bytes, custody)?;
    let mut packets = Vec::new();
    let mut witnesses = Vec::new();
    for fixture in fixtures {
        common::start_case(custody, &fixture)?;
        match observe_case(&fixture, custody) {
            Ok((packet, witness)) => {
                packets.push(packet);
                witnesses.push(witness);
            }
            Err(error) => {
                common::checkpoint(
                    custody,
                    &fixture,
                    "failure.json",
                    &json!({"name":fixture.name,"error":error.to_string(),"allEarlierRawStagesRetained":true}),
                )?;
                return Err(error);
            }
        }
    }
    common::write_custody(custody, &witnesses)?;
    Ok(packets)
}
