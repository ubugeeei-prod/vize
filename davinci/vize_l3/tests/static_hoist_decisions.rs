//! L3-2 equivalence against the independently walked, current L2 lattice.
//!
//! These comparisons grant no production-route or native-output acceptance.

#![expect(
    clippy::expect_used,
    clippy::panic,
    reason = "equivalence tests require complete canonical owner records"
)]

use davinci_test_support::static_facts_reference::{self as static_facts, StaticLevel as OldLevel};
use vize_l0::Allocator;
use vize_l1::markup::parse;
use vize_l1_to_l2::{LegacyCaps, lower_with_caps};
use vize_l2::{artifact::L2Template, provenance::NoProvenance};
use vize_l3::decision::StaticLevel;
#[cfg(feature = "static-hoist-decisions")]
use vize_l3::decision::{build_decisions, policy::TargetPolicy};

mod static_hoist_decisions {
    use super::*;
    mod depth;
    mod host_empty_analysis;
    pub(super) mod observed;
    mod original_for;
    #[cfg(all(
        feature = "static-hoist-decisions",
        feature = "client-server-decisions"
    ))]
    mod paired;
}

fn compare(source: &str, caps: LegacyCaps) -> usize {
    let arena = Allocator::default();
    let (surface, errors) = parse(&arena, source);
    let mut lowered = lower_with_caps(&arena, &surface, &errors, caps);
    let _ = vize_l4::targets::dom::analysis::run_transform(
        &mut lowered,
        &mut vize_l0::pass::NoObserver,
    );
    let artifact = L2Template::try_new(lowered.artifact)
        .unwrap_or_else(|error| panic!("canonical test artifact {source:?}: {:?}", error.error));
    let old = static_facts::run(artifact.root(), artifact.node_count(), &mut NoProvenance);
    let static_only = vize_l3::decision::build_static_owner_decisions(artifact.root())
        .expect("complete static-only walk");
    assert!(core::ptr::eq(static_only.root(), artifact.root()));
    assert_eq!(static_only.node_count(), artifact.node_count());
    let actual = static_only.owners();
    assert_eq!(actual.len(), old.len(), "all owners {source:?}");
    for (id, expected) in old.sorted_entries() {
        let row = actual.get(id).expect("same owning NodeId");
        let level = match expected.level {
            OldLevel::NotStatic => StaticLevel::Dynamic,
            OldLevel::HasDynamicText => StaticLevel::DynamicText,
            OldLevel::FullyStatic => StaticLevel::Static,
        };
        assert_eq!(row.static_level, level, "level {id:?} {source:?}");
        assert_eq!(row.hoist.subtree(), level == StaticLevel::Static);
        assert_eq!(row.hoist.props(), expected.props_hoistable);
        assert_eq!(row.nested_static, expected.nested_static);
        assert_eq!(row.native_descendants, expected.native_descendants);
        assert_eq!(row.foreign, expected.foreign);
    }
    static_hoist_decisions::observed::compare(&artifact, actual);
    #[cfg(feature = "static-hoist-decisions")]
    for policy in [TargetPolicy::Dom, TargetPolicy::Ssr, TargetPolicy::Vapor] {
        let analysis = build_decisions(&artifact, policy).expect("complete decision walk");
        assert!(core::ptr::eq(analysis.artifact(), &artifact));
        assert_eq!(
            &analysis.tables().static_owners,
            actual,
            "combined {policy:?} {source:?}"
        );
    }

    old.len()
}

#[test]
fn all_static_columns_match_across_bindings_children_and_namespaces() {
    let attributes = [
        "",
        " id='a'",
        " ref='el'",
        " class='x'",
        " :id='1'",
        " :id='value'",
        " :ref='1'",
        " :class='1'",
        " .ref='1'",
        " :class.attr='1'",
        " :ref.camel.prop='1'",
        " :class.prop.attr='1'",
        " :foo-bar.camel='1'",
        " :id.unknown='1'",
        " :[key]='1'",
        " v-bind='obj'",
        " @click='handler'",
        " v-once",
        " v-memo='[value]'",
        " v-show='ok'",
        " v-html='html'",
        " v-text='text'",
        " v-cloak",
        " #default",
        " #default='{ item }'",
        " :id='(value) => value.toFixed(2)'",
        " :id='() => this.x'",
        " :id='Math.PI'",
        " :id='1 as number'",
        " :id='1 satisfies number'",
    ];
    let children = [
        "",
        "text",
        "{{ value }}",
        "<!--comment-->",
        "<b>text</b>",
        "<b>{{ value }}</b>",
        "<Comp/>",
        "<slot/>",
        "<slot :x='1'/>",
        "<slot :x='value'/>",
        "<slot :name='1'/>",
        "<slot :name='value'/>",
        "<b v-if='ok'>a</b><i v-else>b</i>",
        "<b v-for='item in items'>{{ item }}</b>",
        "<template #default><span>slot</span></template>",
    ];
    let mut sources = 0;
    let mut owners = 0;
    for tag in ["div", "Comp", "svg"] {
        for attributes in attributes {
            for children in children {
                let source = vize_l0::cstr!("<{tag}{attributes}>{children}</{tag}>");
                owners += compare(&source, LegacyCaps::VUE3);
                sources += 1;
            }
        }
    }
    for source in [
        "<svg><Comp><span>x</span></Comp></svg>",
        "<svg><foreignObject><Comp id='a'/></foreignObject></svg>",
        "<svg><desc><Comp id='a'/></desc><title><Comp/></title></svg>",
        "<math><Comp/><mi><Comp/></mi><mtext><Comp/></mtext></math>",
        "<svg><template v-if='ok'><Comp/></template><Comp v-for='x in xs'/></svg>",
        "<div><!--a-->{{ value }}<span #default>x</span><slot name='x'/></div>",
        "<div><template v-for='x in xs'><b/><i/></template></div>",
        "<div><template v-if='ok'><b/><i/></template><template v-else><i/></template></div>",
    ] {
        owners += compare(source, LegacyCaps::VUE3);
        sources += 1;
    }
    assert_eq!(sources, 1358);
    assert!(owners > 2000, "whole owner coverage");
    println!(
        "L3 static-hoist equivalence: {sources} sources, {owners} owners, 3 target policies, zero differences"
    );
}

#[test]
fn empty_and_text_only_artifacts_do_not_invent_static_owners() {
    for source in ["", "text", "{{ value }}", "<!--comment-->"] {
        assert_eq!(compare(source, LegacyCaps::VUE3), 0);
    }
}

#[test]
fn optional_repository_corpus_compares_every_lowered_template() {
    use davinci_test_support::corpus::{read_corpus_source, resolve_env_sweep};
    use vize_l1::container::{ContainerFormat, Vue};
    let Some(sweep) = resolve_env_sweep() else {
        return;
    };
    let (mut templates, mut owners) = (0, 0);
    for file in &sweep.files {
        let source = read_corpus_source(file);
        let arena = Allocator::default();
        let container = Vue.split(&arena, &source);
        for block in &container.blocks {
            if block.name != "template" {
                continue;
            }
            if block
                .attr("lang")
                .is_some_and(|lang| lang.value != Some("html"))
            {
                continue;
            }
            let text = source
                .get(block.content.start as usize..block.content.end as usize)
                .expect("original container content span");
            owners += compare(text, LegacyCaps::VUE3);
            templates += 1;
        }
    }
    assert!(templates > 0, "corpus must contain template inputs");
    println!(
        "L3 static-hoist corpus: scope={} closure_evidence={} files={} templates={templates} owners={owners} policies=3 divergences=0",
        sweep.scope_label(),
        sweep.closure_evidence(),
        sweep.files.len()
    );
}
