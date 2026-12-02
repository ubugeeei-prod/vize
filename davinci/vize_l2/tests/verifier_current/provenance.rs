use super::{event, parts};
use vize_l0::{Allocator, Span, id::NodeId};
use vize_l2::{
    artifact::{L2Template, L2TemplateError, L2TemplateParts, validate_current},
    verify::VerifyObserver,
};
use vize_l2::{
    provenance::ProvenanceRecord,
    scope::{ScopeAnalysis, ScopeTag},
};

fn bad_record() -> ProvenanceRecord {
    ProvenanceRecord {
        rule: "test".into(),
        node: NodeId::from_index(1),
        before: "".into(),
        after: "".into(),
        span: Span::new(0, 0),
    }
}

#[test]
fn default_validation_and_sealing_preserve_provenance_checks_before_later_table_errors() {
    let arena = Allocator::default();
    let mut parts = parts(&arena, false);
    parts.provenance.push(bad_record());
    parts.scopes.insert(
        NodeId::from_index(2).unwrap(),
        ScopeAnalysis {
            tag: ScopeTag::from_index(0),
            bindings: Vec::new(),
        },
    );
    let error = L2TemplateError::DanglingProvenance {
        record: 0,
        node: NodeId::from_index(1).unwrap(),
    };
    assert_eq!(validate_current(&parts), Err(error));
    assert_eq!(L2Template::try_new(parts).err().unwrap().error, error);
}

struct OpaqueRecords {
    records: Vec<ProvenanceRecord>,
}

#[test]
fn generic_current_validation_cannot_read_or_certify_opaque_provenance() {
    let arena = Allocator::default();
    let L2TemplateParts {
        source,
        root,
        provenance: _,
        scopes,
        texts,
        for_facts,
        if_facts,
        branch_fragments,
        loop_fragments,
        features,
    } = parts(&arena, false);
    let parts = L2TemplateParts {
        source,
        root,
        provenance: OpaqueRecords {
            records: vec![bad_record()],
        },
        scopes,
        texts,
        for_facts,
        if_facts,
        branch_fragments,
        loop_fragments,
        features,
    };
    let original = parts.provenance.records.as_ptr();
    let original_nodes = parts.root.ops.as_ptr();
    VerifyObserver::new().check_current(&event(), &parts);
    assert_eq!(parts.provenance.records.as_ptr(), original);
    assert_eq!(parts.root.ops.as_ptr(), original_nodes);
    assert_eq!(parts.provenance.records.len(), 1);
    assert_eq!(
        parts.provenance.records.first().unwrap().node,
        NodeId::from_index(1)
    );
}
