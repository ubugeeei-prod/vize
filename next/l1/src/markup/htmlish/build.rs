//! Event stream → surface tree, with the byte-coverage discipline that
//! makes `render == source` hold by construction.
//!
//! The builder walks the recorded events with a byte `cursor`. Every
//! token is built as `leading = [cursor, start)` + `text = [start, end)`
//! and advances the cursor, so the in-order token walk partitions the
//! source. The three ways stray bytes get a home are the crate-level
//! hole policy's clauses (see `lib.rs`): `Missing` tokens, `Unexpected`
//! children for uncovered gaps at children level, and `leading` for
//! uncovered gaps inside a tag.
//!
//! This root file holds the byte-coverage primitives and the
//! children-level nodes; tags live in [`tag`], attributes in [`attr`].

mod attr;
pub(crate) mod scope;
mod tag;

use crate::markup::Namespace;
use vize_shared_lib::{Allocator, Box, Vec};

use crate::markup::htmlish::event::{Event, EventKind};
use crate::markup::htmlish::surface::{
    Element, ElementClose, Interpolation, OpenTag, SurfaceChild, SurfaceTree, Token,
};

#[derive(Clone, Copy)]
enum RawKind {
    Comment,
    Cdata,
    Pi,
}

struct Frame<'a> {
    open: OpenTag<'a>,
    children: Vec<'a, SurfaceChild<'a>>,
    ns: Namespace,
    ignored_start: bool,
    in_v_pre: bool,
    table_tree_element: bool,
}

impl<'a> scope::Frame<'a> for Frame<'a> {
    fn tag(&self) -> &'a str {
        let text = self.open.lt_name.text;
        text.get(1..).unwrap_or(text)
    }

    fn namespace(&self) -> Namespace {
        self.ns
    }

    fn ignored_start(&self) -> bool {
        self.ignored_start
    }

    fn table_tree_element(&self) -> bool {
        self.table_tree_element
    }
}

pub(crate) fn build<
    'a,
    const RAW: bool,
    const TAG_FACTS: bool,
    const STRUCTURAL_DIAGNOSTICS: bool,
>(
    allocator: &'a Allocator,
    src: &'a str,
    events: &[Event],
    errors: &mut Vec<'a, crate::markup::SurfaceError>,
    repair_interactive: bool,
    in_dom: bool,
) -> (SurfaceTree<'a>, bool) {
    let mut b = Builder::<RAW, TAG_FACTS, STRUCTURAL_DIAGNOSTICS> {
        src,
        allocator,
        events,
        errors,
        i: 0,
        cursor: 0,
        root: Vec::new_in(&allocator),
        stack: Vec::new_in(&allocator),
        recovery: scope::Recovery::new(allocator, repair_interactive),
        repaired: false,
        in_dom,
    };
    b.run();
    // EOF: bytes the tokenizer consumed without reporting structure
    // (`</` at EOF, an unterminated bogus construct) become a typed
    // `Unexpected` hole at the innermost open level…
    b.flush_gap(src.len());
    if STRUCTURAL_DIAGNOSTICS {
        let mut pending = alloc::vec::Vec::new();
        b.recovery
            .for_each_unconsumed_end_tag(|start, end| pending.push((start, end)));
        let encounter = src.len() as u32;
        for (start, end) in pending {
            b.errors.push(crate::markup::SurfaceError::at_encounter(
                vize_shared_lib::ErrorCode::MissingEndTag,
                vize_shared_lib::Span::new(start, end),
                encounter,
            ));
        }
    }
    // …then every still-open element gets its node-level `Missing` hole.
    while let Some(frame) = b.stack.pop() {
        b.missing_end_tag(&frame);
        let element = Element {
            open: frame.open,
            children: frame.children,
            close: ElementClose::Missing,
        };
        b.attach(element);
    }
    (
        SurfaceTree {
            source: src,
            children: b.root,
        },
        b.repaired,
    )
}

struct Builder<'a, 'e, const RAW: bool, const TAG_FACTS: bool, const STRUCTURAL_DIAGNOSTICS: bool> {
    src: &'a str,
    allocator: &'a Allocator,
    events: &'e [Event],
    errors: &'e mut Vec<'a, crate::markup::SurfaceError>,
    i: usize,
    cursor: usize,
    root: Vec<'a, SurfaceChild<'a>>,
    stack: Vec<'a, Frame<'a>>,
    recovery: scope::Recovery<'a>,
    repaired: bool,
    /// Ignore nested forms, run the adoption agency and report foster
    /// parenting: only for an in-DOM template.
    in_dom: bool,
}

impl<'a, const RAW: bool, const TAG_FACTS: bool, const STRUCTURAL_DIAGNOSTICS: bool>
    Builder<'a, '_, RAW, TAG_FACTS, STRUCTURAL_DIAGNOSTICS>
{
    fn run(&mut self) {
        while let Some(ev) = self.events.get(self.i).copied() {
            match ev.kind {
                EventKind::Text => self.text(ev),
                EventKind::Interpolation => self.interpolation(ev),
                EventKind::OpenTagName => self.element(ev),
                EventKind::CloseTag => self.close_tag(ev),
                EventKind::Comment => self.raw_node(ev, RawKind::Comment),
                EventKind::Cdata => self.raw_node(ev, RawKind::Cdata),
                EventKind::ProcessingInstruction => self.raw_node(ev, RawKind::Pi),
                // Attribute plumbing outside an open tag is a recovery
                // artifact; its bytes are covered by the gap rules.
                EventKind::OpenTagEnd
                | EventKind::SelfClosingTag
                | EventKind::AttrName
                | EventKind::AttrNameEnd
                | EventKind::AttrData
                | EventKind::AttrEnd => self.i += 1,
            }
        }
    }

    // ---- byte-coverage primitives --------------------------------------

    /// Token whose `leading` is the verbatim gap `[cursor, start)`.
    fn token_at(&mut self, start: usize, end: usize) -> Token<'a> {
        debug_assert!(self.cursor <= start && start <= end && end <= self.src.len());
        let leading = crate::slice::range(self.src, self.cursor.min(start), start);
        let text = crate::slice::range(self.src, start, end);
        self.cursor = end;
        Token::present(leading, text)
    }

    /// A `Missing` hole at `leading_end`, absorbing `[cursor, leading_end)`
    /// as its leading (empty in the common case).
    fn missing_to(&mut self, leading_end: usize) -> Token<'a> {
        debug_assert!(self.cursor <= leading_end && leading_end <= self.src.len());
        let leading = crate::slice::range(self.src, self.cursor.min(leading_end), leading_end);
        self.cursor = self.cursor.max(leading_end);
        Token::missing(
            leading,
            crate::slice::range(self.src, self.cursor, self.cursor),
        )
    }

    /// Children-level coverage: an uncovered gap before `target` becomes
    /// a typed `Unexpected` node (hole policy clause 2).
    fn flush_gap(&mut self, target: usize) {
        debug_assert!(self.cursor <= target);
        if self.cursor < target {
            let text = crate::slice::range(self.src, self.cursor, target);
            self.cursor = target;
            self.push_child(SurfaceChild::Unexpected(Token::present("", text)));
        }
    }

    fn find_byte(&self, byte: u8, from: usize, to: usize) -> Option<usize> {
        let bytes = self.src.as_bytes();
        bytes
            .get(from..to.min(bytes.len()))?
            .iter()
            .position(|b| *b == byte)
            .map(|p| from + p)
    }

    fn source_offset(&self, slice: &str) -> u32 {
        (slice.as_ptr() as usize).saturating_sub(self.src.as_ptr() as usize) as u32
    }

    fn open_span(&self, open: &OpenTag<'_>) -> vize_shared_lib::Span {
        let start = self.source_offset(open.lt_name.text);
        let gt_start = self.source_offset(open.gt.text);
        let end = gt_start.saturating_add(open.gt.text.len() as u32);
        vize_shared_lib::Span::new(start, end.max(start))
    }

    fn missing_end_tag(&mut self, frame: &Frame<'_>) {
        if !STRUCTURAL_DIAGNOSTICS || frame.ignored_start {
            return;
        }
        let text = frame.open.lt_name.text;
        let tag = text.get(1..).unwrap_or(text);
        if !crate::markup::htmlish::build::scope::can_omit_end_tag(tag) {
            let span = self.open_span(&frame.open);
            self.errors.push(crate::markup::SurfaceError::at_encounter(
                vize_shared_lib::ErrorCode::MissingEndTag,
                span,
                self.cursor as u32,
            ));
        }
    }

    fn push_child(&mut self, child: SurfaceChild<'a>) {
        match self.stack.last_mut() {
            Some(frame) => frame.children.push(child),
            None => self.root.push(child),
        }
    }

    fn attach(&mut self, element: Element<'a>) {
        let boxed = Box::new_in(element, &self.allocator);
        self.push_child(SurfaceChild::Element(boxed));
    }

    // ---- children-level nodes ------------------------------------------

    fn text(&mut self, ev: Event) {
        let start = ev.start as usize;
        let mut end = ev.end as usize;
        self.i += 1;
        // Merge contiguous runs (the tokenizer splits at entities).
        while let Some(next) = self.events.get(self.i) {
            if next.kind == EventKind::Text && next.start as usize == end {
                end = next.end as usize;
                self.i += 1;
            } else {
                break;
            }
        }
        self.flush_gap(start);
        let token = self.token_at(start, end);
        self.push_child(SurfaceChild::Text(token));
    }

    fn interpolation(&mut self, ev: Event) {
        let (s, e) = (ev.start as usize, ev.end as usize);
        self.i += 1;
        // Existing consumers instantiate RAW=false: no new mode branch or
        // delimiter metadata load is introduced into their interpolation path.
        let width = if RAW { ev.interpolation_width() } else { 2 };
        let open_start = s.saturating_sub(width);
        self.flush_gap(open_start);
        let mut open = self.token_at(open_start, s);
        if RAW && width == 3 {
            open.mark_raw_interpolation();
        }
        let content = self.token_at(s, e);
        // The tokenizer only reports an interpolation once the closing
        // delimiter matched, so it is always present.
        let close = self.token_at(e, (e + width).min(self.src.len()));
        let node = Interpolation {
            open,
            content,
            close,
        };
        self.push_child(SurfaceChild::Interpolation(Box::new_in(
            node,
            &self.allocator,
        )));
    }

    /// Comments, CDATA and processing instructions: the event carries the
    /// content range; the framing before it starts exactly at the cursor,
    /// and the closer (if present in the source) is probed after it. One
    /// verbatim token covers the whole construct.
    fn raw_node(&mut self, ev: Event, kind: RawKind) {
        if STRUCTURAL_DIAGNOSTICS
            && matches!(kind, RawKind::Cdata)
            && self
                .stack
                .last()
                .is_none_or(|frame| frame.ns == Namespace::Html)
        {
            let start = (ev.start as usize).saturating_sub(9) as u32;
            self.errors.push(crate::markup::SurfaceError::at(
                vize_shared_lib::ErrorCode::CdataInHtmlContent,
                vize_shared_lib::Span::new(start, start.saturating_add(1)),
            ));
        }
        let e = ev.end as usize;
        self.i += 1;
        let tail = crate::slice::from(self.src, e.min(self.src.len()));
        let closer = match kind {
            RawKind::Comment => {
                // `-->`; `--!>` (WHATWG closes there with an error; the lexer's
                // content already holds its first `-`, leaving `-!>`); the
                // abrupt empty forms `<!--->` (`->`) and `<!-->` (`>`).
                if tail.starts_with("-->") {
                    3
                } else if tail.starts_with("--!>") {
                    4
                } else if tail.starts_with("-!>") || tail.starts_with("->") {
                    tail.find('>').map_or(0, |at| at + 1)
                } else if tail.starts_with('>') {
                    1
                } else {
                    0
                }
            }
            RawKind::Cdata => {
                if tail.starts_with("]]>") {
                    3
                } else {
                    0
                }
            }
            RawKind::Pi => {
                if tail.starts_with('>') {
                    1
                } else {
                    0
                }
            }
        };
        let token = self.token_at(self.cursor, e + closer);
        self.push_child(match kind {
            RawKind::Comment => SurfaceChild::Comment(token),
            RawKind::Cdata => SurfaceChild::Cdata(token),
            RawKind::Pi => SurfaceChild::ProcessingInstruction(token),
        });
    }
}
