use vize_shared_lib::{Allocator, Span};

use crate::op::{L3Ir, OpId, Phase, Region, RegionId};

use super::Tables;
use super::region_has_cycle;

// Independent pre-optimization rule: resolve the first original row for each
// id, and reject a chain that returns to its start or never terminates.
fn scanned_cycle(program: &L3Ir<'_>, start: RegionId) -> bool {
    let parent = |id| {
        program
            .regions
            .iter()
            .find(|row| row.id == id)
            .and_then(|row| row.parent)
    };
    let mut next = parent(start);
    for _ in 0..=program.regions.len() {
        match next {
            None => return false,
            Some(id) if id == start => return true,
            Some(id) => next = parent(id),
        }
    }
    next.is_some()
}

#[test]
fn cycle_classification_matches_scans_for_dense_sparse_reordered_and_duplicate_ids() {
    for ids in [[0, 1, 2, 3], [0, 7, 42, 99], [3, 0, 2, 1], [0, 1, 1, 3]] {
        // Each parent is absent, any real id, or an unresolved id. This
        // includes self-cycles, detached cycles and paths into cycles.
        for mut pattern in 0..6usize.pow(ids.len() as u32) {
            let arena = Allocator::default();
            let mut program = L3Ir::new(&arena, Phase::Built);
            for id in ids {
                let choice = pattern % 6;
                pattern /= 6;
                let parent = if choice == 0 {
                    None
                } else {
                    Some(RegionId::new(
                        ids.get(choice - 1).copied().unwrap_or(u32::MAX),
                    ))
                };
                program.push_region(Region {
                    id: RegionId::new(id),
                    parent,
                    owner: Some(OpId::new(0)),
                    span: Span::new(0, 10),
                });
            }
            let tables = Tables::new(&program);
            for start in ids.into_iter().chain([u32::MAX]) {
                let start = RegionId::new(start);
                assert_eq!(
                    region_has_cycle(&tables, start),
                    scanned_cycle(&program, start),
                    "{:?}, {start:?}",
                    program.regions
                );
            }
        }
    }
}

#[test]
fn deep_native_region_chains_have_one_shared_acyclicity_proof() {
    let arena = Allocator::default();
    let mut program = L3Ir::new(&arena, Phase::Built);
    program.push_region(Region::root(Span::new(0, 10)));
    for index in 1..65_536 {
        program.push_region(Region::child(
            RegionId::new(index),
            RegionId::new(index - 1),
            OpId::new(index - 1),
            Span::new(0, 10),
        ));
    }
    let tables = Tables::new(&program);
    assert!(tables.decreasing_parents);
    for region in &program.regions {
        assert!(!region_has_cycle(&tables, region.id));
    }
}
