# Glyph F4: streaming L1 tag observations

Base: `c773ec34518e1eb325a48efa28cb49c8394ec1e9`.
Scope: the opening/closing-tag and attribute-boundary family of
[F4](./2026-11-19-6847-glyph-l1-audit.md), within #6847.

The default formatter currently recognizes tags and attribute boundaries in
`template/formatter/tags.rs` and `template/helpers.rs`. Its layout contract is
history-backed. Substituting the compiler's full retained tree would add work
and change recovery: the formatter accepts ASCII digit/punctuation name starts,
uses four whitespace bytes, and terminates unquoted values at `/`.

## Provider and consumer

`vize_l1::markup::htmlish::format` owns this formatter-profile lexical contract.
Its streaming visitor reads one original opening tag without constructing a
tree or token buffer. Names and undecoded values borrow the source. Closing
tags likewise return a borrowed name and the original consumed end. The hot
providers are inline; no normal-build allocation or out-of-line L1 routine is
added.

Glyph consumes those observations, then applies its existing attribute
normalization, sorting, expression formatting and layout. Removing the private
scanner also removes its temporary raw-name copies and closing-name allocation.
The parser is not run in addition to the old scanner. A tag visitor replaces
the existing read at the existing call site; no second whole-template pass is
introduced. The compiler and document lexers retain their own existing bytes
and behavior.

Directive decomposition is an injected grammar hook. Glyph still chooses the
Vue hook. This does not complete shared compiler directive selection, complete
template parsing, native-product admission or the zero-fallback gate. Comments,
interpolations, text, raw/suppressed content and post-print indentation remain
later F4 families. #6847 stays open.

## Required evidence

- The existing formatter suites and differential CLI references stay exact.
- New L1 boundary controls cover original Unicode values, dynamic arguments
  with arrows/quotes, empty and unterminated values, slash recovery, the
  four-byte whitespace policy, borrowed closing names and rejected offsets.
- `03-source-comparison.yml` adds optional `glyph_parity: true`. With this
  input, the already-built normal base/head CLIs must rewrite the same frozen
  tracked corpus to identical bytes and return identical complete process
  verdicts. Source files remain immutable; work happens in two fresh temporary
  directories. Invalid UTF-8 is hashed and retained as bytes. Matching typed
  formatter refusals remain errors with their actual exit status. Signals and
  process failures cannot pass as matching refusals.
- The frozen extension inventory includes TSRX and YAML/Markdown data files;
  discovered unsupported files retain their original skipped bytes. The
  evidence does not grant support to those formats or to HTML/CSS files.
- The exact-stream campaign uses one supported Rayon worker over the CLI's
  sorted file list. Complete stdout/stderr bytes retain their order, including
  multiline diagnostics, duplicates and invalid UTF-8; only the physical
  temporary corpus prefixes are normalized. A control rejects reordered
  diagnostic continuation lines. The report retains complete raw streams in
  base64, binary hashes, every input/output hash, sources and mismatches.
- Every formatter instruction row must be at or below its frozen base, with
  base/head twins and unchanged absolute ceilings. Optimized product latency,
  RSS and binary-size observations must also qualify.

This record defines a bounded implementation slice and its acceptance route.
It does not substitute source inspection or a configured workflow for completed
Actions evidence.
