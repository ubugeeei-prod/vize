//! A flat pre-order index of one parsed script program.
//!
//! Linting a script runs dozens of small analyses that each used to walk the
//! whole program (or a subtree of it) only to find a handful of node kinds.
//! The index is built by one walk and then answers those analyses without
//! walking again:
//!
//! - `nodes` holds every node in pre-order with the position one past its
//!   subtree and how deep it sits in TypeScript type syntax;
//! - `positions`/`starts` list, per node kind, that kind's positions in
//!   pre-order, so an analysis reading three kinds visits only those nodes.
//!
//! Replaying the index produces exactly the events a walk of the same root
//! produces: `enter` in pre-order, a node's `leave` after every event of its
//! subtree, a skipped subtree resumes at its end, and type-syntax gating is
//! relative to the root, as a walk starting there counts it.

use std::cell::OnceCell;

use oxc_allocator::{Address, GetAddress, UnstableAddress};
use oxc_ast::ast::{
    TSClassImplements, TSIndexSignature, TSInterfaceDeclaration, TSType, TSTypeAliasDeclaration,
    TSTypeAnnotation, TSTypeParameterDeclaration, TSTypeParameterInstantiation,
};
use oxc_ast::{AstKind, ast::Program};
use oxc_ast_visit::{Visit, walk};
use vize_l0::FxHashMap;

pub(crate) const KINDS: usize = oxc_ast::ast_kind::AST_TYPE_MAX as usize + 1;
// Kinds are stored one byte per node.
const _: () = assert!(KINDS <= 256);

/// One node of the index.
#[derive(Clone, Copy)]
pub(crate) struct IndexedNode<'a> {
    pub(crate) kind: AstKind<'a>,
    /// One past the last node of this node's subtree.
    pub(crate) end: u32,
    /// The enclosing node's position, `u32::MAX` for the program.
    pub(crate) parent: u32,
    /// `TSType` subtrees and any type syntax enclosing the node.
    pub(crate) ts_type_depth: u16,
    pub(crate) type_syntax_depth: u16,
}

/// The pre-order index of one program.
pub(crate) struct ProgramIndex<'a> {
    program: Address,
    nodes: Vec<IndexedNode<'a>>,
    /// Each node's kind, one byte per node, for scans over many kinds.
    kinds: Vec<u8>,
    /// Node positions grouped by kind, ascending within each kind.
    positions: Vec<u32>,
    /// `positions[starts[k]..starts[k + 1]]` are the positions of kind `k`.
    starts: [u32; KINDS + 1],
    /// Position by node address, built on the first subtree lookup.
    /// `u32::MAX` marks an address more than one node shares.
    by_address: OnceCell<FxHashMap<Address, u32>>,
}

impl<'a> ProgramIndex<'a> {
    pub(crate) fn build(program: &Program<'a>) -> Self {
        // Scripts average more than eight source bytes per node.
        let estimate = program.span.size() as usize / 8;
        let mut builder = Builder {
            nodes: Vec::with_capacity(estimate),
            kinds: Vec::with_capacity(estimate),
            counts: [0; KINDS + 1],
            open: Vec::with_capacity(64),
            ts_type_depth: 0,
            type_syntax_depth: 0,
        };
        builder.visit_program(program);
        let Builder {
            nodes,
            kinds,
            mut counts,
            ..
        } = builder;
        for kind in 1..counts.len() {
            let previous = counts.get(kind - 1).copied().unwrap_or(0);
            if let Some(count) = counts.get_mut(kind) {
                *count += previous;
            }
        }
        let starts = counts;
        let mut next = counts;
        let mut positions = vec![0u32; nodes.len()];
        for (position, &kind) in kinds.iter().enumerate() {
            if let Some(slot) = next.get_mut(usize::from(kind))
                && let Some(target) = positions.get_mut(*slot as usize)
            {
                *target = position as u32;
                *slot += 1;
            }
        }
        Self {
            program: program.unstable_address(),
            nodes,
            kinds,
            positions,
            starts,
            by_address: OnceCell::new(),
        }
    }

    pub(crate) fn nodes(&self) -> &[IndexedNode<'a>] {
        &self.nodes
    }

    pub(crate) fn kinds(&self) -> &[u8] {
        &self.kinds
    }

    /// Positions of nodes of kind `kind` within `[start, end)`, ascending.
    pub(crate) fn kind_positions(&self, kind: usize, start: u32, end: u32) -> &[u32] {
        let from = self.starts.get(kind).copied().unwrap_or(0) as usize;
        let to = self.starts.get(kind + 1).copied().unwrap_or(0) as usize;
        let all = self.positions.get(from..to).unwrap_or(&[]);
        let low = all.partition_point(|&position| position < start);
        let high = all.partition_point(|&position| position < end);
        all.get(low..high).unwrap_or(&[])
    }

    /// The next child of the program at or after `*next` whose node is at
    /// `address`, as its `[start, end)` range; `*next` moves past it. Other
    /// children before it (a hashbang, directives) are passed over.
    pub(crate) fn next_child_at(&self, next: &mut u32, address: Address) -> Option<(u32, u32)> {
        while let Some(node) = self.nodes.get(*next as usize) {
            let start = *next;
            *next = node.end.max(start + 1);
            if node.kind.address() == address {
                return Some((start, node.end));
            }
        }
        None
    }

    /// Whether this index was built from `program`.
    pub(crate) fn indexes(&self, program: &Program<'_>) -> bool {
        self.program == program.unstable_address()
    }

    /// The position of the only node at `address`, if exactly one has it.
    pub(crate) fn position_of(&self, address: Address) -> Option<u32> {
        let positions = self.by_address.get_or_init(|| {
            let mut positions =
                FxHashMap::with_capacity_and_hasher(self.nodes.len(), Default::default());
            for (position, node) in self.nodes.iter().enumerate() {
                positions
                    .entry(node.kind.address())
                    .and_modify(|shared| *shared = u32::MAX)
                    .or_insert(position as u32);
            }
            positions
        });
        positions
            .get(&address)
            .copied()
            .filter(|&position| position != u32::MAX)
    }
}

struct Builder<'a> {
    nodes: Vec<IndexedNode<'a>>,
    kinds: Vec<u8>,
    /// Nodes per kind, shifted by one: `counts[k + 1]` counts kind `k`.
    counts: [u32; KINDS + 1],
    open: Vec<u32>,
    ts_type_depth: u16,
    type_syntax_depth: u16,
}

impl Builder<'_> {
    #[inline]
    fn in_type_syntax(&mut self, ts_type: bool, walk: impl FnOnce(&mut Self)) {
        self.type_syntax_depth = self.type_syntax_depth.saturating_add(1);
        if ts_type {
            self.ts_type_depth = self.ts_type_depth.saturating_add(1);
        }
        walk(self);
        if ts_type {
            self.ts_type_depth = self.ts_type_depth.saturating_sub(1);
        }
        self.type_syntax_depth = self.type_syntax_depth.saturating_sub(1);
    }
}

impl<'a> Visit<'a> for Builder<'a> {
    #[inline]
    fn enter_node(&mut self, kind: AstKind<'a>) {
        let ty = kind.ty() as usize;
        self.kinds.push(ty as u8);
        if let Some(count) = self.counts.get_mut(ty + 1) {
            *count += 1;
        }
        let parent = self.open.last().copied().unwrap_or(u32::MAX);
        self.open.push(self.nodes.len() as u32);
        self.nodes.push(IndexedNode {
            kind,
            end: 0,
            parent,
            ts_type_depth: self.ts_type_depth,
            type_syntax_depth: self.type_syntax_depth,
        });
    }

    #[inline]
    fn leave_node(&mut self, _: AstKind<'a>) {
        let end = self.nodes.len() as u32;
        if let Some(open) = self.open.pop()
            && let Some(node) = self.nodes.get_mut(open as usize)
        {
            node.end = end;
        }
    }

    fn visit_ts_type(&mut self, it: &TSType<'a>) {
        self.in_type_syntax(true, |builder| walk::walk_ts_type(builder, it));
    }

    fn visit_ts_type_annotation(&mut self, it: &TSTypeAnnotation<'a>) {
        self.in_type_syntax(false, |builder| walk::walk_ts_type_annotation(builder, it));
    }

    fn visit_ts_type_parameter_declaration(&mut self, it: &TSTypeParameterDeclaration<'a>) {
        self.in_type_syntax(false, |builder| {
            walk::walk_ts_type_parameter_declaration(builder, it);
        });
    }

    fn visit_ts_type_parameter_instantiation(&mut self, it: &TSTypeParameterInstantiation<'a>) {
        self.in_type_syntax(false, |builder| {
            walk::walk_ts_type_parameter_instantiation(builder, it);
        });
    }

    fn visit_ts_type_alias_declaration(&mut self, it: &TSTypeAliasDeclaration<'a>) {
        self.in_type_syntax(false, |builder| {
            walk::walk_ts_type_alias_declaration(builder, it)
        });
    }

    fn visit_ts_interface_declaration(&mut self, it: &TSInterfaceDeclaration<'a>) {
        self.in_type_syntax(false, |builder| {
            walk::walk_ts_interface_declaration(builder, it)
        });
    }

    fn visit_ts_class_implements(&mut self, it: &TSClassImplements<'a>) {
        self.in_type_syntax(false, |builder| walk::walk_ts_class_implements(builder, it));
    }

    fn visit_ts_index_signature(&mut self, it: &TSIndexSignature<'a>) {
        self.in_type_syntax(false, |builder| walk::walk_ts_index_signature(builder, it));
    }
}
