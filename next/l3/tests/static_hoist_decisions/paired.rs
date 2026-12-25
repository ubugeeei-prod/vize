//! The paired path's small-owner and combined large-owner builders.

use super::*;
use vize_ir_l1::{
    container::{Vue, vue::DescriptorOptions},
    markup::{SelectedTemplateComponent, SurfaceParseOptions},
};
use vize_ir_l2::lang::js::{NativeTemplateL2Ir, NativeTemplateOwner};
use vize_ir_l3::decision::build_client_server_decisions;
use vize_shared_lib::config::{VueDialect, VueVersion};

fn original<'a>(arena: &'a Allocator, source: &'a str) -> NativeTemplateL2Ir<'a> {
    let descriptor = Vue.observe_descriptor(
        arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let selected = SelectedTemplateComponent::parse_in(
        arena,
        descriptor.admitted().expect("original descriptor"),
    )
    .expect("selected component")
    .expect("original template");
    let mut owner = NativeTemplateOwner::new(selected)
        .map_err(|_| "original owner")
        .expect("original owner");
    {
        let mut walk = owner.begin().expect("original walk");
        for child in walk.selected().children() {
            if walk.child(child).is_err() {
                break;
            }
        }
        let _ = walk.complete();
    }
    owner.finish()
}

#[test]
fn paired_client_static_columns_match_l2_and_separate_target_walks_at_both_sizes() {
    for count in [1, 21, 22] {
        let arena = Allocator::default();
        let body = "<span>text</span><!--keep-->".repeat(count);
        let source = vize_shared_lib::cstr!("<template><section>{body}</section></template>");
        let owner = original(&arena, &source);
        let pair = build_client_server_decisions(&owner).expect("complete original owner");
        let client = pair.dom().expect("original client analysis");
        let server = pair.ssr().expect("original server analysis");
        let artifact = client.artifact();
        assert_eq!(artifact.node_count(), 1 + 3 * count as u32);
        assert!(core::ptr::eq(server.l2ir().artifact(), artifact));
        let expected = static_facts::run(artifact.root(), artifact.node_count(), &mut NoProvenance);
        let actual = &client.tables().static_owners;
        assert_eq!(actual.len(), count + 1);
        assert_eq!(actual.len(), expected.len());
        for (id, old) in expected.sorted_entries() {
            let row = actual.get(id).expect("paired original owner row");
            let level = match old.level {
                OldLevel::NotStatic => StaticLevel::Dynamic,
                OldLevel::HasDynamicText => StaticLevel::DynamicText,
                OldLevel::FullyStatic => StaticLevel::Static,
            };
            assert_eq!(row.static_level, level);
            assert_eq!(row.hoist.subtree(), level == StaticLevel::Static);
            assert_eq!(row.hoist.props(), old.props_hoistable);
            assert_eq!(row.nested_static, old.nested_static);
            assert_eq!(row.native_descendants, old.native_descendants);
            assert_eq!(row.foreign, old.foreign);
        }
        for policy in [TargetPolicy::Dom, TargetPolicy::Ssr] {
            let independent = build_decisions(artifact, policy).expect("independent target walk");
            assert_eq!(actual, &independent.tables().static_owners);
        }
        let independent = build_decisions(artifact, TargetPolicy::Ssr).expect("server walk");
        assert_eq!(
            vize_shared_lib::cstr!("{:?}", server.facts()),
            vize_shared_lib::cstr!("{:?}", independent.ssr().expect("server facts")),
        );
    }
}

#[test]
fn paired_original_namespace_slot_and_control_refusals_remain_exact() {
    for body in [
        "<svg><g/></svg>",
        "<math><mi>x</mi></math>",
        "<section><template #default><span/></template></section>",
        "<section><span v-if='ok'/></section>",
        "<section><span v-for='item in items'/></section>",
    ] {
        let arena = Allocator::default();
        let source = vize_shared_lib::cstr!("<template>{body}</template>");
        let owner = original(&arena, &source);
        let refusal = owner
            .view()
            .err()
            .expect("native original boundary refusal");
        assert_eq!(build_client_server_decisions(&owner).err(), Some(refusal));
    }
}
