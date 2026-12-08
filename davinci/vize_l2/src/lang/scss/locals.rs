//! Only new local bindings allocate; the ordinary global map is never cloned.
use alloc::{
    collections::{BTreeMap, btree_map::Entry},
    vec::Vec,
};
use core::cmp::Ordering;

/// Borrow a validated identifier while preserving Sass underscore/hyphen equality.
#[derive(Clone, Copy)]
struct Name<'a>(&'a str);

fn canonical(byte: u8) -> u8 {
    if byte == b'_' { b'-' } else { byte }
}
impl Ord for Name<'_> {
    fn cmp(&self, other: &Self) -> Ordering {
        self.0
            .bytes()
            .map(canonical)
            .cmp(other.0.bytes().map(canonical))
    }
}
impl PartialOrd for Name<'_> {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl PartialEq for Name<'_> {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other) == Ordering::Equal
    }
}
impl Eq for Name<'_> {}

pub(super) struct Locals<'a> {
    visible: BTreeMap<Name<'a>, usize>,
    /// New names have nested/equal owner ends. Updates retain that owner end.
    introduced: Vec<(u32, Name<'a>)>,
}
impl<'a> Locals<'a> {
    const fn new() -> Self {
        Self {
            visible: BTreeMap::new(),
            introduced: Vec::new(),
        }
    }
    pub(super) fn get(&self, name: &'a str) -> Option<usize> {
        self.visible.get(&Name(name)).copied()
    }
    pub(super) fn expire(&mut self, start: u32) {
        while self.introduced.last().is_some_and(|(end, _)| *end <= start) {
            if let Some((_, name)) = self.introduced.pop() {
                self.visible.remove(&name);
            }
        }
    }
    pub(super) fn assign(&mut self, name: &'a str, declaration: usize, end: u32) {
        let name = Name(name);
        match self.visible.entry(name) {
            // Sass reassigns an existing non-global outer local. Do not pop it
            // at the inner rule's end or restore its earlier assignment.
            Entry::Occupied(mut entry) => {
                entry.insert(declaration);
            }
            // No local exists: create a new local, shadowing a global if present.
            Entry::Vacant(entry) => {
                entry.insert(declaration);
                self.introduced.push((end, name));
            }
        }
    }
}

/// Select storage at the type level. False owns only `()`, never empty containers.
pub(super) struct Mode<const ENABLED: bool>;

pub(super) trait LocalPolicy<'a> {
    type State;
    const EMPTY: Self::State;
    fn get(state: &Self::State, name: &'a str) -> Option<usize>;
    fn expire(state: &mut Self::State, start: u32);
    fn assign(state: &mut Self::State, name: &'a str, declaration: usize, end: u32);
}

impl<'a> LocalPolicy<'a> for Mode<false> {
    type State = ();
    const EMPTY: () = ();
    fn get(_: &(), _: &'a str) -> Option<usize> {
        None
    }
    fn expire(_: &mut (), _: u32) {}
    fn assign(_: &mut (), _: &'a str, _: usize, _: u32) {}
}

impl<'a> LocalPolicy<'a> for Mode<true> {
    type State = Locals<'a>;
    const EMPTY: Locals<'a> = Locals::new();
    fn get(state: &Locals<'a>, name: &'a str) -> Option<usize> {
        state.get(name)
    }
    fn expire(state: &mut Locals<'a>, start: u32) {
        state.expire(start);
    }
    fn assign(state: &mut Locals<'a>, name: &'a str, declaration: usize, end: u32) {
        state.assign(name, declaration, end);
    }
}
