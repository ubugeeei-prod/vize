//! The naive evaluator: `complexity-metrics.md` read a second time, over a
//! different representation, with different algorithms.
//!
//! - Input is the **owned folio** (`L2Page`), not the arena tree, and
//!   every expression is **re-parsed** from its folio text into a fresh
//!   arena, not read from the retained AST.
//! - Cyclomatic complexity is `E − N + 2` of an **explicit control-flow
//!   graph** (a decision node per condition, a header with a back edge per
//!   loop, a diamond per operator and per `?:`), checked connected from
//!   entry to exit before it is measured.
//! - Nesting is **counted over an ancestor list** (a frame stack for
//!   regions, parent links for AST nodes), and an operator tree's runs come
//!   from sorting its nodes by operator position — no inherited counters.

use vize_l2::dump::{
    Binding as DumpBinding, Expr as DumpExpr, If as DumpIf, Name as DumpName, Op as DumpOp,
    Page as L2Page,
};

use super::ast::expression_facts;
use super::coordinates::Coordinates;
use super::graph::Graph;
use vize_l1::markup::entity::EntityContext;

/// One breakdown row, comparable across both implementations.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct Row {
    pub start: u32,
    pub end: u32,
    pub kind: &'static str,
    pub op: Option<u32>,
    pub nesting: u32,
    pub cyclomatic: u32,
    pub cognitive: u32,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Naive {
    pub cyclomatic: u32,
    pub cognitive: u32,
    pub unknown: u32,
    pub max_nesting: u32,
    pub rows: Vec<Row>,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Frame {
    Branch,
    ForBody,
    ScopedBody,
}

struct Eval<'s> {
    file: &'s str,
    graph: Graph,
    frames: Vec<Frame>,
    rows: Vec<Row>,
    next_id: u32,
    max_nesting: u32,
}

/// Evaluate the metric over one template's folio.
pub fn evaluate(folio: &L2Page, file: &str) -> Naive {
    let mut eval = Eval {
        file,
        graph: Graph::default(),
        frames: Vec::new(),
        rows: Vec::new(),
        next_id: 0,
        max_nesting: 0,
    };
    let entry = eval.graph.node();
    let end = eval.region(&folio.ops, entry);
    let exit = eval.graph.node();
    eval.graph.edge(end, exit);
    let cyclomatic = eval.graph.mccabe(entry, exit);
    eval.rows.sort();
    Naive {
        cyclomatic,
        cognitive: eval.rows.iter().map(|row| row.cognitive).sum(),
        unknown: eval.rows.iter().filter(|row| row.kind == "unknown").count() as u32,
        max_nesting: eval.max_nesting,
        rows: eval.rows,
    }
}

impl Eval<'_> {
    fn nesting(&self) -> u32 {
        self.frames.len() as u32
    }

    fn mint(&mut self) -> u32 {
        self.next_id += 1;
        self.next_id - 1
    }

    fn row(
        &mut self,
        kind: &'static str,
        span: (u32, u32),
        op: u32,
        nesting: u32,
        cyc: u32,
        cog: u32,
    ) {
        self.rows.push(Row {
            start: span.0,
            end: span.1,
            kind,
            op: Some(op),
            nesting,
            cyclomatic: cyc,
            cognitive: cog,
        });
    }

    fn region(&mut self, ops: &[DumpOp], mut cur: u32) -> u32 {
        for op in ops {
            self.max_nesting = self.max_nesting.max(self.nesting());
            cur = self.op(op, cur);
        }
        cur
    }

    fn inside(&mut self, frame: Frame, ops: &[DumpOp], cur: u32) -> u32 {
        self.frames.push(frame);
        let end = self.region(ops, cur);
        self.frames.pop();
        end
    }

    fn op(&mut self, op: &DumpOp, cur: u32) -> u32 {
        let id = self.mint();
        let line = self.graph.node();
        self.graph.edge(cur, line);
        match op {
            DumpOp::Element(element) => {
                let (cur, scoped) = self.owner(&element.bindings, line);
                self.children(&element.children, scoped, cur)
            }
            DumpOp::Component(component) => {
                let (cur, scoped) = self.owner(&component.bindings, line);
                self.children(&component.children, scoped, cur)
            }
            DumpOp::Text(_) | DumpOp::Comment(_) => line,
            DumpOp::Interpolation(interpolation) => {
                self.expr_in(&interpolation.expression, id, line, EntityContext::Text)
            }
            DumpOp::ChildValue(child) => self.expr(&child.expression, id, line),
            DumpOp::RenderExpr(host) => {
                let mut cur = self.expr(&host.expression, id, line);
                for region in &host.regions {
                    cur = self.region(&region.ops, cur);
                }
                cur
            }
            DumpOp::If(if_op) => self.if_chain(if_op, id, line),
            // `left && <region>` decides like a one-branch `v-if`.
            DumpOp::And(and) => {
                let chain = DumpIf {
                    branches: vec![vize_l2::dump::Branch {
                        condition: Some(and.left.clone()),
                        ops: and.ops.clone(),
                        span: and.span,
                    }],
                    span: and.span,
                };
                self.if_chain(&chain, id, line)
            }
            DumpOp::For(for_op) => {
                let source = &for_op.binding.source;
                let n = self.nesting();
                self.row("v-for", span_of(source), id, n, 1, 1 + n);
                let cur = self.expr(source, id, line);
                let header = self.graph.node();
                self.graph.edge(cur, header);
                let body = self.graph.node();
                self.graph.edge(header, body);
                let body_end = self.inside(Frame::ForBody, &for_op.ops, body);
                self.graph.edge(body_end, header);
                let exit = self.graph.node();
                self.graph.edge(header, exit);
                exit
            }
            DumpOp::OriginalFor(for_op) => {
                let n = self.nesting();
                self.row(
                    "v-for",
                    (for_op.span.start, for_op.span.end),
                    id,
                    n,
                    1,
                    1 + n,
                );
                let header = self.graph.node();
                self.graph.edge(line, header);
                let body = self.graph.node();
                self.graph.edge(header, body);
                let body_end = self.inside(Frame::ForBody, &for_op.ops, body);
                self.graph.edge(body_end, header);
                let exit = self.graph.node();
                self.graph.edge(header, exit);
                exit
            }
            DumpOp::Slot(slot) => {
                let cur = self.name(&slot.name, id, line);
                let (cur, _) = self.owner(&slot.bindings, cur);
                self.region(&slot.fallback, cur)
            }
        }
    }

    fn children(&mut self, children: &[DumpOp], scoped: bool, cur: u32) -> u32 {
        if scoped {
            self.inside(Frame::ScopedBody, children, cur)
        } else {
            self.region(children, cur)
        }
    }

    fn if_chain(&mut self, if_op: &DumpIf, id: u32, mut cur: u32) -> u32 {
        let join = self.graph.node();
        let mut closed = false;
        for (index, branch) in if_op.branches.iter().enumerate() {
            let n = self.nesting();
            match &branch.condition {
                Some(condition) => {
                    let (kind, cog) = if index == 0 {
                        ("v-if", 1 + n)
                    } else {
                        ("v-else-if", 1)
                    };
                    self.row(kind, span_of(condition), id, n, 1, cog);
                    cur = self.expr(condition, id, cur);
                    let decision = self.graph.node();
                    self.graph.edge(cur, decision);
                    let taken = self.graph.node();
                    self.graph.edge(decision, taken);
                    let end = self.inside(Frame::Branch, &branch.ops, taken);
                    self.graph.edge(end, join);
                    let fallthrough = self.graph.node();
                    self.graph.edge(decision, fallthrough);
                    cur = fallthrough;
                }
                None => {
                    self.row("v-else", (branch.span.start, branch.span.end), id, n, 0, 1);
                    let end = self.inside(Frame::Branch, &branch.ops, cur);
                    self.graph.edge(end, join);
                    closed = true;
                }
            }
        }
        if !closed {
            self.graph.edge(cur, join);
        }
        join
    }

    fn owner(&mut self, bindings: &[DumpBinding], mut cur: u32) -> (u32, bool) {
        let mut scoped = false;
        for binding in bindings {
            let id = self.mint();
            let n = self.nesting();
            match binding {
                DumpBinding::Bind(bind) => {
                    cur = self.opt_name(bind.name.as_ref(), id, cur);
                    cur = self.opt_expr(bind.value.as_ref(), id, cur);
                }
                DumpBinding::On(on) => {
                    cur = self.opt_name(on.name.as_ref(), id, cur);
                    cur = self.opt_expr(on.handler.as_ref(), id, cur);
                }
                DumpBinding::Model(model) => {
                    cur = self.opt_name(model.argument.as_ref(), id, cur);
                    cur = self.expr(&model.contract.read, id, cur);
                }
                DumpBinding::SlotContent(content) => {
                    cur = self.opt_name(content.name.as_ref(), id, cur);
                    if content.params.is_some() {
                        self.row(
                            "scoped-slot",
                            (content.span.start, content.span.end),
                            id,
                            n,
                            0,
                            0,
                        );
                        scoped = true;
                    }
                }
                DumpBinding::VueSlotScope(scope) => {
                    if scope.params.is_some() {
                        self.row(
                            "scoped-slot",
                            (scope.span.start, scope.span.end),
                            id,
                            n,
                            0,
                            0,
                        );
                        scoped = true;
                    }
                }
                DumpBinding::VueDirective(directive) => {
                    cur = self.opt_name(directive.argument.as_ref(), id, cur);
                    cur = self.opt_expr(directive.value.as_ref(), id, cur);
                }
                DumpBinding::SlotsObject(object) => cur = self.expr(&object.value, id, cur),
                DumpBinding::VueSync(sync) => cur = self.expr(&sync.value, id, cur),
                DumpBinding::VueMemo(memo) => cur = self.expr(&memo.value, id, cur),
                DumpBinding::VueShow(show) => cur = self.expr(&show.value, id, cur),
                DumpBinding::VueHtml(html) => cur = self.opt_expr(html.value.as_ref(), id, cur),
                DumpBinding::VueText(text) => cur = self.opt_expr(text.value.as_ref(), id, cur),
                DumpBinding::VueCssBind(_) | DumpBinding::VueOnce(_) | DumpBinding::VueCloak(_) => {
                }
            }
        }
        (cur, scoped)
    }

    fn name(&mut self, name: &DumpName, id: u32, cur: u32) -> u32 {
        match name {
            DumpName::Static(_) => cur,
            DumpName::Dynamic(expr) => self.expr(expr, id, cur),
        }
    }

    fn opt_name(&mut self, name: Option<&DumpName>, id: u32, cur: u32) -> u32 {
        name.map_or(cur, |name| self.name(name, id, cur))
    }

    fn opt_expr(&mut self, expr: Option<&DumpExpr>, id: u32, cur: u32) -> u32 {
        expr.map_or(cur, |expr| self.expr(expr, id, cur))
    }

    fn expr(&mut self, expr: &DumpExpr, id: u32, cur: u32) -> u32 {
        self.expr_in(expr, id, cur, EntityContext::Attribute)
    }

    fn expr_in(&mut self, expr: &DumpExpr, id: u32, mut cur: u32, context: EntityContext) -> u32 {
        let n = self.nesting();
        let DumpExpr::Js { source, span } = expr else {
            self.row("unknown", span_of(expr), id, n, 0, 0);
            return cur;
        };
        let facts = expression_facts(source.as_str());
        if facts.is_empty() {
            return cur;
        }
        let ranges =
            Coordinates::from_folio(self.file, *span, source, context).and_then(|coordinates| {
                facts
                    .iter()
                    .map(|fact| {
                        Some((
                            coordinates.offset(fact.start)?,
                            coordinates.offset(fact.end)?,
                        ))
                    })
                    .collect::<Option<Vec<_>>>()
            });
        let Some(ranges) = ranges else {
            self.row("unknown", span_of(expr), id, n, 0, 0);
            return cur;
        };
        for (fact, at) in facts.into_iter().zip(ranges) {
            let nesting = n + fact.enclosing_conditionals;
            let cognitive = if fact.kind == "conditional" {
                1 + nesting
            } else {
                fact.runs
            };
            self.row(fact.kind, at, id, nesting, fact.decisions, cognitive);
            for _ in 0..fact.decisions {
                cur = self.graph.diamond(cur);
            }
        }
        cur
    }
}

fn span_of(expr: &DumpExpr) -> (u32, u32) {
    let span = match expr {
        DumpExpr::Js { span, .. }
        | DumpExpr::Foreign { span, .. }
        | DumpExpr::Opaque { span, .. }
        | DumpExpr::Filter { span, .. } => span,
    };
    (span.start, span.end)
}
