//! Candidate requests use only genuine retained original owners/native queries.
use super::source_world_common::{self as common, Failure};
use serde_json::{Value, json};
use std::{fs, path::Path};
use vize_atelier_sfc::script::NativeTypeSnapshot;
use vize_l0::{
    Allocator,
    config::{VueDialect, VueVersion},
};
use vize_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_l1_to_l2::native_file::lower_sfc_native;

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}
fn observe_case(fixture: &common::Fixture, custody: &Path) -> Result<(Value, Value), Failure> {
    let (path, sources, source) = common::prepare(fixture, custody)?;
    let arena = Allocator::new();
    let scope = NativeTypeSnapshot::new(&sources, &arena);
    let captured = scope
        .capture_root(&path)
        .map_err(|error| format!("native capture: {error:?}"))?;
    let same_captured_source = core::ptr::eq(captured.source(), source.as_ref());
    let original = lower_sfc_native(&arena, captured.source(), options());
    let root_syntax:Vec<_>=original.scripts().iter().map(|script|{
            let syntax=script.syntax();
            json!({"containerIndex":script.container_index(),"role":format!("{:?}",script.role()),"language":format!("{:?}",script.lang()),"span":[script.block().span().start,script.block().span().end],"source":script.block().source(),"requestedProfile":syntax.map(|syntax|format!("{:?}",syntax.source_type())),"fullProgram":syntax.and_then(|syntax|syntax.program()).map(|program|format!("{program:?}")),"diagnostics":syntax.map(|syntax|syntax.diagnostics().map(|diagnostic|format!("{diagnostic:?}")).collect::<Vec<_>>())})
        }).collect();
    common::checkpoint(
        custody,
        fixture,
        "02-native-root-syntax.json",
        &json!({"sameActualCapturedSource":same_captured_source,"rootSource":original.l1ir().source(),"scripts":root_syntax,"nativeFileAdmission":original.admitted().is_some()}),
    )?;
    let world = scope
        .observe(&captured, &original)
        .map_err(|error| format!("native original world: {error:?}"))?;
    let projection = world.compatibility_world();
    common::checkpoint(
        custody,
        fixture,
        "03-full-module-rows.json",
        &json!({"rootModule":projection.root_module,"modules":common::modules(&projection)}),
    )?;
    let again = scope
        .observe(&captured, &original)
        .map_err(|error| format!("native warm world: {error:?}"))?;
    let same_root_owner = core::ptr::eq(world.original(), &original);
    let same_snapshot = core::ptr::eq(world.snapshot(), &sources);
    let same_source_arc = same_captured_source && core::ptr::eq(world.source(), source.as_ref());
    let descriptor = original
        .l1ir()
        .admitted()
        .map_err(|error| format!("native actual descriptor: {error:?}"))?;
    let selected = [descriptor.ordinary(), descriptor.setup()];
    let mut programs = Vec::new();
    for role in selected.into_iter().flatten() {
        let script = original
            .scripts()
            .iter()
            .find(|script| script.container_index() == role.container_index())
            .ok_or("native original role missing")?;
        let syntax = script.syntax().ok_or("native original syntax missing")?;
        let program = syntax.program().ok_or("native original Program missing")?;
        let same_actual_owner = script.role() == role.role()
            && script.block().span() == role.block().span()
            && core::ptr::eq(script.block().source(), role.block().source())
            && core::ptr::eq(script.block().root_source(), source.as_ref());
        programs.push(json!({"containerIndex":script.container_index(),"role":format!("{:?}",script.role()),"language":format!("{:?}",script.lang()),"span":[script.block().span().start,script.block().span().end],"source":script.block().source(),"requestedProfile":format!("{:?}",syntax.source_type()),"resolvedProfile":format!("{:?}",program.source_type),"fullProgram":format!("{program:?}"),"diagnostics":syntax.diagnostics().map(|diagnostic|format!("{diagnostic:?}")).collect::<Vec<_>>(),"sameActualOwner":same_actual_owner}));
    }
    let mut dependencies = Vec::new();
    let mut identities: Vec<_> = projection
        .modules
        .keys()
        .filter(|identity| identity.as_str() != world.root_identity())
        .collect();
    identities.sort();
    for identity in identities {
        if let Some(original) = world.dependency_program(identity) {
            let same_actual_owner = again
                .dependency_program(identity)
                .is_some_and(|warm| core::ptr::eq(original, warm));
            let block = original.block();
            let text = world.dependency_source(identity);
            dependencies.push(json!({"module":identity,"kind":"original-program","source":text,"sameActualOwner":same_actual_owner,"programs":[{"span":[block.span().start,block.span().end],"source":block.source(),"requestedProfile":format!("{:?}",original.source_type()),"resolvedProfile":format!("{:?}",original.parsed().program.source_type),"fullProgram":format!("{:?}",original.parsed().program),"fullDiagnostics":format!("{:?}",original.parsed().diagnostics),"panicked":original.parsed().panicked}]}));
        } else if let Some(original) = world.dependency_sfc(identity) {
            let same_actual_owner = again
                .dependency_sfc(identity)
                .is_some_and(|warm| core::ptr::eq(original, warm));
            let text = world.dependency_source(identity);
            let mut roles = Vec::new();
            for script in original.scripts() {
                let syntax = script
                    .syntax()
                    .ok_or("native dependency original syntax missing")?;
                let program = syntax
                    .program()
                    .ok_or("native dependency actual Program missing")?;
                roles.push(json!({"containerIndex":script.container_index(),"role":format!("{:?}",script.role()),"span":[script.block().span().start,script.block().span().end],"source":script.block().source(),"requestedProfile":format!("{:?}",syntax.source_type()),"resolvedProfile":format!("{:?}",program.source_type),"fullProgram":format!("{program:?}"),"diagnostics":syntax.diagnostics().map(|diagnostic|format!("{diagnostic:?}")).collect::<Vec<_>>()}));
            }
            dependencies.push(json!({"module":identity,"kind":"original-sfc-programs","source":text,"sameActualOwner":same_actual_owner,"programs":roles}));
        }
    }
    let failures: Vec<_> = world
        .module_failures()
        .map(|(module, error)| json!({"module":module,"reason":format!("{error:?}")}))
        .collect();
    let witness = json!({"name":fixture.name,"kind":"retained-original-native-type-world","actualRootSource":world.source(),"sameActualRootOwner":same_root_owner,"sameActualSnapshot":same_snapshot,"sameActualSourceArc":same_source_arc,"rootPrograms":programs,"dependencies":dependencies,"failures":failures,"nativeFileAdmission":original.admitted().is_some(),"fileUnitCheckerAuthorityGranted":false});
    common::checkpoint(custody, fixture, "08-actual-owner-custody.json", &witness)?;
    let lookups: Vec<_> = fixture
        .lookups
        .iter()
        .map(|name| {
            common::lookup(
                &projection,
                name,
                world.resolve(world.root_identity(), name),
            )
        })
        .collect();
    common::checkpoint(custody, fixture, "04-full-lookups.json", &json!(lookups))?;
    let mut properties = Vec::new();
    for (index, name) in fixture.properties.iter().enumerate() {
        common::checkpoint(
            custody,
            fixture,
            &format!("05-property-{index}.intent.json"),
            &json!({"name":name,"module":world.root_identity()}),
        )?;
        let query = world
            .query(world.root_identity(), name)
            .map_err(|error| format!("native named properties query: {error:?}"))?;
        let result = world
            .properties(&query)
            .map_err(|error| format!("native properties: {error:?}"))?;
        let row = common::property_result(name, &result);
        common::checkpoint(custody, fixture, &format!("05-property-{index}.json"), &row)?;
        properties.push(row);
    }
    let mut events = Vec::new();
    for (index, name) in fixture.events.iter().enumerate() {
        common::checkpoint(
            custody,
            fixture,
            &format!("06-event-{index}.intent.json"),
            &json!({"name":name,"module":world.root_identity()}),
        )?;
        let query = world
            .query(world.root_identity(), name)
            .map_err(|error| format!("native named events query: {error:?}"))?;
        let result = world
            .events(&query)
            .map_err(|error| format!("native events: {error:?}"))?;
        let row = common::event_result(name, &result);
        common::checkpoint(custody, fixture, &format!("06-event-{index}.json"), &row)?;
        events.push(row);
    }
    let packet = common::packet(fixture, &projection, lookups, properties, events);
    common::checkpoint(custody, fixture, "07-full-comparison-packet.json", &packet)?;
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
