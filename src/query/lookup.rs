//! Explicit prepared-table lookup supplement, with no construction inside windows.
use super::{adapter, original};
use crate::harness::{Output, Request};
use serde_json::{Value, json};
use std::{cell::RefCell, hint::black_box};
use vize_l0::id::NodeId;
use vize_l2::walk::{PageWalk, visit_nodes};
const LOOKUPS: u32 = 100_000;
pub struct LookupRequest<'q, 'a> {
    query: &'q adapter::Query<'a>,
    keys: Vec<NodeId>,
    actual: RefCell<Option<Value>>,
}
impl<'q, 'a> LookupRequest<'q, 'a> {
    pub fn new(query: &'q adapter::Query<'a>) -> Self {
        let mut keys = Vec::new();
        let mut walk = PageWalk::new();
        visit_nodes(&mut walk, &query.l2ir().artifact.root.ops, &mut |id, _| {
            keys.push(id)
        })
        .expect("actual canonical page IDs");
        assert_eq!(walk.minted(), query.l2ir().op_count);
        keys.push(NodeId::from_index(walk.minted()).expect("first real out-of-owner key"));
        keys.push(NodeId::from_index(u32::MAX - 1).expect("last valid full-width NodeId"));
        assert!(
            keys.iter()
                .any(|id| adapter::lookup(query.analysis(), *id).is_some())
        );
        assert!(
            keys.iter()
                .any(|id| adapter::lookup(query.analysis(), *id).is_none())
        );
        Self {
            query,
            keys,
            actual: RefCell::new(None),
        }
    }
}
pub struct LookupOutput<'a> {
    analysis: &'a adapter::Analysis,
    keys: &'a [NodeId],
    fold: u64,
    hits: u32,
    misses: u32,
    actual: &'a RefCell<Option<Value>>,
}
impl Output for LookupOutput<'_> {
    fn wire(&self) -> Value {
        let result = json!({"lookup_count":LOOKUPS,"keys":self.keys.iter().map(|id|id.index()).collect::<Vec<_>>(),"lookup_values":self.keys.iter().map(|id|json!({"id":id.index(),"value":adapter::lookup(self.analysis,*id).map(|row|row.wire())})).collect::<Vec<_>>(),"all_static_rows":adapter::rows_wire(self.analysis),"hits":self.hits,"misses":self.misses,"primitive_fold":self.fold.to_string(),"window":"prepared-compact-lookup"});
        *self.actual.borrow_mut() = Some(result.clone());
        result
    }
}
impl Request for LookupRequest<'_, '_> {
    type Output<'a>
        = LookupOutput<'a>
    where
        Self: 'a;
    fn request(&mut self) -> Self::Output<'_> {
        let analysis = self.query.analysis();
        let mut fold = 0u64;
        let mut hits = 0;
        let mut misses = 0;
        for ordinal in 0..LOOKUPS {
            let id = self.keys[(ordinal as usize) % self.keys.len()];
            let value = adapter::lookup(black_box(analysis), black_box(id));
            let bits = match value {
                Some(value) => {
                    hits += 1;
                    let (level, props, subtree, nested, native, foreign) = black_box(value.tuple());
                    u64::from(level)
                        | (u64::from(props) << 8)
                        | (u64::from(subtree) << 9)
                        | (u64::from(nested) << 10)
                        | (u64::from(native) << 11)
                        | (u64::from(foreign) << 12)
                        | (1 << 16)
                }
                None => {
                    misses += 1;
                    0
                }
            };
            fold = fold.rotate_left(5) ^ u64::from(id.index()) ^ bits;
        }
        black_box(fold);
        LookupOutput {
            analysis,
            keys: &self.keys,
            fold,
            hits,
            misses,
            actual: &self.actual,
        }
    }
    fn work_witness(&self) -> Value {
        let actual = self.actual.borrow();
        let actual = actual.as_ref().expect("actual output wire before witness");
        assert_eq!(actual["lookup_count"], LOOKUPS);
        assert_eq!(
            actual["hits"].as_u64().expect("actual hits")
                + actual["misses"].as_u64().expect("actual misses"),
            u64::from(LOOKUPS)
        );
        let owners = adapter::rows(self.query.analysis());
        let expected_hits = (0..LOOKUPS)
            .filter(|ordinal| {
                owners
                    .iter()
                    .any(|(id, _)| *id == self.keys[(*ordinal as usize) % self.keys.len()])
            })
            .count();
        assert_eq!(
            actual["hits"].as_u64(),
            Some(u64::try_from(expected_hits).expect("bounded lookups"))
        );
        assert!(actual["hits"].as_u64().expect("actual hits") > 0);
        assert!(actual["misses"].as_u64().expect("actual misses") > 0);
        json!({"stable":{"kind":"actual prepared compact owner; no construction/sort/allocation in request","lookup_count":LOOKUPS,"query":original::query_wire(self.query),"old_compact_oracle":adapter::verify_old_compact(self.query),"actual_lookup_values":actual["lookup_values"],"source_preparation_only":true},"identity_receipt":{"kind":"none"}})
    }
}
