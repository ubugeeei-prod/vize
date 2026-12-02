//! Composed observations retain the actual native file-owned loop identity.

use davinci_test_support::static_facts_reference;
use vize_l0::{
    Allocator,
    config::{VueDialect, VueVersion},
    pass::NoRemarks,
};
use vize_l1::{
    container::{Vue, vue::DescriptorOptions},
    embed::{
        EmbedSource,
        syntax::{ProgramOptions, parse_program_once},
    },
    markup::{SelectedTemplateComponent, SurfaceParseOptions},
};
use vize_l2::{
    analysis::template_complexity,
    lang::js::{NativeTemplateL2Ir, NativeTemplateOwner},
    op::Op,
    provenance::NoProvenance,
};
use vize_l3::decision::{HoistEligibility, StaticLevel, StaticOwner, template_queries};

// The original L2 regression's construction, through the same public native
// owner APIs: the setup program and retained file receiver are never replaced
// by fabricated neutral loop scopes.
fn native<'a>(arena: &'a Allocator, source: &'a str) -> NativeTemplateL2Ir<'a> {
    let descriptor = Vue.observe_descriptor(
        arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let admitted = descriptor.admitted().expect("original descriptor");
    let setup = admitted.setup().expect("original setup block");
    let syntax = parse_program_once(
        arena,
        EmbedSource::authored(source, setup.block().span()).expect("original setup source"),
        ProgramOptions::module(setup.lang()),
    );
    let selected = SelectedTemplateComponent::parse_in(arena, admitted)
        .expect("selected original component")
        .expect("original template");
    let mut owner = NativeTemplateOwner::new(selected).unwrap_or_else(|_| panic!("actual owner"));
    owner
        .setup_program(syntax.admitted_program().expect("original setup program"))
        .expect("native setup binding");
    {
        let mut walk = owner.begin().expect("original walk");
        walk.child(walk.selected().children().next().expect("original child"))
            .expect("original child lowering");
        walk.complete().expect("complete original owner");
    }
    owner.finish()
}

#[test]
fn composed_template_facts_use_the_original_file_loop_id() {
    let arena = Allocator::default();
    let source = "<script setup>const items=2;</script><template><div v-for='item in items'>body</div></template>";
    let output = native(&arena, source);
    let file = output
        .view()
        .expect("original native artifact")
        .file()
        .expect("original file custody");
    let artifact = file.artifact();
    let joint = template_queries::run(
        artifact.root(),
        artifact.node_count(),
        &mut NoProvenance,
        &mut NoRemarks,
    );
    let [Op::OriginalFor(iteration)] = artifact.root().ops.as_slice() else {
        panic!("original loop")
    };
    let [decision] = joint.complexity.contributions.as_slice() else {
        panic!("single loop decision")
    };
    assert_eq!(decision.op, Some(iteration.id().node()));
    assert_eq!(
        joint.complexity,
        template_complexity::run(artifact.root(), artifact.node_count())
    );
    let original =
        static_facts_reference::run(artifact.root(), artifact.node_count(), &mut NoProvenance);
    assert_eq!(
        original
            .sorted_entries()
            .into_iter()
            .map(|(id, fact)| (id, mapped(fact)))
            .collect::<Vec<_>>(),
        joint
            .static_owners
            .sorted_entries()
            .into_iter()
            .map(|(id, fact)| (id, *fact))
            .collect::<Vec<_>>()
    );
}

fn mapped(old: &static_facts_reference::StaticAnalysis) -> StaticOwner {
    let static_level = match old.level {
        static_facts_reference::StaticLevel::NotStatic => StaticLevel::Dynamic,
        static_facts_reference::StaticLevel::HasDynamicText => StaticLevel::DynamicText,
        static_facts_reference::StaticLevel::FullyStatic => StaticLevel::Static,
    };
    StaticOwner {
        static_level,
        hoist: match (static_level == StaticLevel::Static, old.props_hoistable) {
            (false, false) => HoistEligibility::None,
            (false, true) => HoistEligibility::Props,
            (true, false) => HoistEligibility::Subtree,
            (true, true) => HoistEligibility::SubtreeAndProps,
        },
        nested_static: old.nested_static,
        native_descendants: old.native_descendants,
        foreign: old.foreign,
    }
}
