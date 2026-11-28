use oxc_allocator::{Allocator, Dummy, GetAllocator};
use oxc_ast::ast::Expression;
use oxc_data_structures::brands::{BrandOrigin, BrandScope};
use oxc_span::SourceType;

use super::SHARING;
use crate::{
    ParseOptions, Parser, ParserImpl,
    config::{NoTokensParserConfig, TokensParserConfig},
    ts::TypeArgumentLookahead,
};

/// Run `f` with sharing disabled or enabled; returns (output, visits, reuses).
fn observe<R>(enabled: bool, f: impl FnOnce() -> R) -> (R, usize, usize) {
    SHARING.set((!enabled, 0, 0));
    let output = f();
    let (_, visits, reuses) = SHARING.get();
    SHARING.set((false, 0, 0));
    (output, visits, reuses)
}

/// Every public result of a Program parse, an observed parse and an expression parse.
fn packet(source: &str, source_type: SourceType, tokens: bool) -> String {
    let options = ParseOptions { parse_regular_expression: true, ..ParseOptions::default() };
    let allocator = Allocator::default();
    let program = if tokens {
        let result = Parser::new(&allocator, source, source_type)
            .with_options(options)
            .with_config(TokensParserConfig)
            .parse();
        format!("{:?}\n{:?}", result.program, result.tokens)
    } else {
        let result = Parser::new(&allocator, source, source_type).with_options(options).parse();
        format!(
            "{:?}\n{:?}\n{:?}\n{:?}\n{:?}",
            result.program,
            result.diagnostics,
            result.module_record,
            result.irregular_whitespaces,
            (result.fatal_error, result.is_flow_language),
        )
    };
    let allocator = Allocator::default();
    let observation =
        Parser::new(&allocator, source, source_type).with_options(options).parse_observed();
    let facts = observation
        .admitted()
        .map(|admitted| (admitted.has_legacy_literals(), admitted.has_jsdoc_comments()));
    let allocator = Allocator::default();
    let expression =
        Parser::new(&allocator, source, source_type).with_options(options).parse_expression();
    format!("{program}\n{facts:?}\n{expression:?}")
}

fn assert_same_packets(source: &str) -> usize {
    let mut reuses = 0;
    for source_type in [
        SourceType::ts(),
        SourceType::tsx(),
        SourceType::jsx(),
        SourceType::ts().with_script(true),
        SourceType::ts().with_unambiguous(true),
    ] {
        for tokens in [false, true] {
            let (baseline, _, _) = observe(false, || packet(source, source_type, tokens));
            let (candidate, _, candidate_reuses) =
                observe(true, || packet(source, source_type, tokens));
            assert_eq!(baseline, candidate, "packet: {source:?} {source_type:?} {tokens}");
            reuses += candidate_reuses;
        }
    }
    reuses
}

const REGRESSIONS: [&str; 3] = [
    include_str!("fixtures/issue-10845.input"),
    // Overlapping probes before `>` with a comment, an irregular whitespace and an
    // invalid character inside the shared region.
    "a < [a < [[,]<x, b < [[,]< /* c */ y\u{a0}<!z\u{1c}< [[,]<x, b < [[,]<x >>>>",
    "f<[{[a < [{ [x ? y : z]: [[,]<x, { [import.meta.url]: [[,]<x }] }]]>",
];

#[test]
fn complete_program_and_expression_packets_match_without_sharing() {
    let atoms = [
        "T",
        "[T]",
        "[[T, U], V]",
        "{ [x < y]: T }",
        "typeof import('m')",
        "{ [import.meta.url]: T }",
        "{ [import('m')]: T }",
        "{ [(() => { return /x>y/.test(x) })()]: T }",
        "{ [x ? y : z]: T }",
        "{ [({ a = 1 } = obj)]: T }",
        "{ [({ a = b ? c : d } = obj)]: T }",
        "{ [[...a,] = b]: T }",
        "{ [async (a = await) => a]: T }",
        "{ [await value]: T }",
        "[T /* > */]",
        "[T, /* @__PURE__ */ f()]",
        "[T, /* @__NO_SIDE_EFFECTS__ */ (() => 0)]",
        "`head ${T} >`",
        "'greater >'",
        "\\u0054",
        "[...T[], U?]",
        "T extends U ? V : W",
        "([x, { y }]: T) => U",
        "([x = y ? z : w]: T) => U",
        "[",
        "[[,]<x",
        "{[[,]<x",
        "{ [a < [b < [c]]]: T }",
        "{ [a < [b < [c < [d < [e < [f]]]]]]: T }",
        "[x\u{a0}< [y\u{1c}< [z",
    ];
    let mut sources = Vec::new();
    for atom in atoms {
        for suffix in [">(x)", ">", ">= x", "]", "\n// >", ">`tail`", ">.x", "> + x"] {
            for prefix in ["f<", "a < b <", "f<[{[", "/* @__PURE__ */ f<", "a<b<c<d<e<"] {
                sources.push(format!("{prefix}{atom}{suffix}"));
            }
        }
    }
    sources.extend(
        [
            "a < [{ [(() => { import('m'); export {}; })()]: T }] > x",
            "a < [{ [(() => { const { a = 1 } = x; return a; })()]: T }] > x",
            "f<T>() < U",
            "<T,>(x: T) => x",
            "<Widget<T> value={a > b} />",
            "f<T>(x) /* @__PURE__ */ .foo()",
            "f<T>(x)\u{00a0}< U",
            "a < b < c < d < e < f < g < h < [i] > (j)",
        ]
        .map(str::to_owned),
    );
    sources.extend(REGRESSIONS.map(str::to_owned));
    let mut reuses = 0;
    for source in &sources {
        reuses += assert_same_packets(source);
    }
    assert!(reuses > 0, "no source exercised sharing");
}

#[test]
fn overlapping_fatal_subproblems_are_shared_without_changing_recovery() {
    let source = REGRESSIONS[0];
    let mut observations = Vec::new();
    for enabled in [false, true] {
        let ((diagnostics, used_bytes), visits, reuses) = observe(enabled, || {
            let allocator = Allocator::default();
            let result = Parser::new(&allocator, source, SourceType::ts()).parse_expression();
            (format!("{result:?}"), allocator.used_bytes())
        });
        observations.push((diagnostics, visits, reuses, used_bytes));
    }
    let [baseline, candidate] = &observations[..] else { unreachable!() };
    assert_eq!(baseline.0, candidate.0);
    assert_eq!(baseline.2, 0);
    assert!(candidate.2 > 0, "no failed subproblem was reused");
    assert!(baseline.1 > candidate.1 * 8, "overlapping work did not fall by 8x");
    assert!(baseline.3 > candidate.3 * 8, "repeated arena allocation was not eliminated");
}

/// Run `f` on a fresh parser positioned at the first token of `source`.
fn with_parser<R>(
    source: &str,
    f: impl for<'b> FnOnce(&mut ParserImpl<'b, NoTokensParserConfig>) -> R,
) -> R {
    let allocator = Allocator::default();
    BrandOrigin::scope_within(|brand_origin, _: BrandScope<'_, '_>| {
        let mut parser = ParserImpl::new(
            &allocator,
            source,
            SourceType::ts(),
            ParseOptions::default(),
            NoTokensParserConfig,
            brand_origin,
        );
        parser.token = parser.lexer.first_token();
        f(&mut parser)
    })
}

fn shared_len(parser: &ParserImpl<'_, NoTokensParserConfig>) -> usize {
    parser.state.type_argument_lookahead.as_ref().map_or(0, |cache| cache.shared.len())
}

fn enter_probe(parser: &mut ParserImpl<'_, NoTokensParserConfig>) {
    parser.state.type_argument_depth = 1;
    parser.state.type_argument_lookahead = Some(Box::<TypeArgumentLookahead>::default());
}

#[test]
fn ordinary_programs_never_enter_sharing_or_allocate_tables() {
    let sources = [
        "f<Map<string, Array<number>>>(value)",
        "for (let i = 0; i < items.length; i++) { if (a < b && c > d) g<T>(i); }",
        "const x = a < b ? (c: T): U => c : <T,>(y: T) => y;",
        "class A<T> extends B<C<D>> { m<U>(x: U[]): Map<T, U> { return new Map<T, U>(); } }",
        "a < b < c < d",
    ];
    for source in sources {
        let ((), visits, _) = observe(true, || {
            let allocator = Allocator::default();
            let _ = Parser::new(&allocator, source, SourceType::ts()).parse();
        });
        assert_eq!(visits, 0, "{source}");
        with_parser(source, |parser| {
            let _ = parser.parse_expr();
            // The sharing table lives in this lazily boxed upstream cache.
            assert!(parser.state.type_argument_lookahead.is_none(), "{source}");
        });
    }
}

#[test]
fn committed_and_fatal_entries_bypass_sharing() {
    for (depth, fatal) in [(0, false), (1, true)] {
        with_parser("x", |parser| {
            enter_probe(parser);
            parser.state.type_argument_depth = depth;
            if fatal {
                parser.set_unexpected();
            }
            let ((), visits, _) = observe(true, || {
                let _ = parser.parse_shared_computed_property_name();
            });
            assert_eq!(visits, 0);
            assert_eq!(shared_len(parser), 0);
        });
    }
}

#[test]
fn irreversible_side_effects_are_fenced_even_when_collection_lengths_match() {
    for writer in 0..11 {
        with_parser("/* @__PURE__ */ [x]", |parser| {
            enter_probe(parser);
            let _: Expression = parser.share_failed_subproblem(|p| {
                match writer {
                    0 => p.note_module_record_write(),
                    1 => p.module_record_builder.set_module_syntax(),
                    // Applies the annotation of the entry token.
                    2 => p
                        .lexer
                        .trivia_builder
                        .mark_pure_comments_applied((0, 1.try_into().unwrap())),
                    3 => p.state.encountered_await_identifier = true,
                    4 => p.ctx.toggle(crate::Context::Decorator),
                    5 => p.state.mentions_await = true,
                    6 => {
                        p.state.not_parenthesized_arrow.insert(0);
                    }
                    7 => p.state.cover_depth += 1,
                    8 => p.lexer.has_legacy_literals = true,
                    9 => {
                        p.state.trailing_commas.insert(0, oxc_span::SPAN);
                    }
                    10 => {}
                    _ => unreachable!(),
                }
                p.set_unexpected();
                Dummy::dummy(p.allocator())
            });
            assert!(parser.fatal_error.is_some(), "writer {writer}");
            // The no-effect control must store, so the other cases exercise their fences.
            assert_eq!(shared_len(parser), usize::from(writer == 10), "{writer}");
        });
    }
}

#[test]
fn reuse_replays_the_complete_failed_end_state() {
    // The shared region lexes a comment, an irregular whitespace and an invalid character.
    let source = "[a, /* c */ b\u{a0}, \u{1c} c";
    let end_state = |parser: &mut ParserImpl<'_, NoTokensParserConfig>| {
        let checkpoint = parser.checkpoint();
        let node_ids = parser.ast.next_node_id_index();
        let _ = parser.parse_shared_computed_property_name();
        let state = format!(
            "{:?} {} {:?} {} {:?}",
            parser.token.span(),
            parser.prev_token_end,
            parser.lexer.trivia_builder.speculative_state(),
            parser.ast.next_node_id_index() - node_ids,
            parser.fatal_error.as_ref().map(|fatal| &fatal.error),
        );
        parser.rewind(checkpoint);
        // Recoverable lexer errors of the failure are observable only through this rewind.
        format!("{state} {:?} {:?}", parser.lexer.errors, parser.token.span())
    };
    let ((fresh, shared), _, reuses) = observe(true, || {
        with_parser(source, |parser| {
            enter_probe(parser);
            (end_state(parser), end_state(parser))
        })
    });
    assert_eq!(reuses, 1);
    assert_eq!(fresh, shared);
}
