//! JSON-RPC reply frames.

use std::io::{self, Write};

use serde::Serialize;
use serde::ser::{SerializeStruct, Serializer};
use serde_json::{Value, json};
use vize_content_mapper_typechecker::{
    ContentMapperDiagnostic, ContentMapperDiagnosticDirectives, ContentMapperSpan,
    ContentMapperTransform, ContentMapperUnusedExpectDiagnostic,
};

/// Room for `Content-Length: <u64>\r\n\r\n` ahead of the body.
const HEADER_ROOM: usize = 40;

/// TypeScript `spanmap.FeatureAll`; a five-element span tuple decodes to it.
const SPAN_FEATURES_ALL: usize = (1 << 20) - 1;

/// Ignore directive policy; the sixth element is omitted when it has no
/// negotiated diagnostic-code selector.
const DIRECTIVE_POLICY_IGNORE: usize = 0;

/// What the host reads from a transform reply.
#[derive(Clone, Copy, Debug, Default)]
pub(super) struct HostReads {
    /// The host negotiated diagnostic-code selectors.
    pub(super) code_selectors: bool,
    /// A command-line check maps diagnostics by span geometry alone
    /// (`spanmap.VirtualToOriginalSpan`). Features only steer editor
    /// operations, so every span goes out as a five-element tuple.
    pub(super) geometry_only: bool,
}

pub(super) fn encode_result(id: &Value, result: impl Serialize) -> io::Result<Vec<u8>> {
    // The original server's json! envelope recursively ordered every object
    // through Value. Preserve opaque nested fields as well as envelope keys.
    // Consume the original packet so its large text/maps are dropped by
    // to_value before the escaped wire buffer is allocated.
    let result = serde_json::to_value(result).map_err(io::Error::other)?;
    #[derive(Serialize)]
    struct Envelope<'a> {
        id: &'a Value,
        jsonrpc: &'static str,
        result: &'a Value,
    }
    encode_frame(&Envelope {
        id,
        jsonrpc: "2.0",
        result: &result,
    })
}

/// [`encode_result`] for a transform, without copying its text and mappings
/// into a `Value` tree first. The sorted keys `Value` produced are spelled out
/// here; exhaustive patterns make a new protocol field a compile error.
pub(super) fn encode_transform(
    id: &Value,
    transform: &ContentMapperTransform,
    reads: HostReads,
) -> io::Result<Vec<u8>> {
    let ContentMapperTransform {
        text,
        extension,
        mappings,
        // The protocol has no semantic links, and TypeScript drops the field.
        semantic_links: _,
        diagnostic_directives,
        diagnostics,
    } = transform;
    // Reserve the escaped text and mapping rows once instead of doubling a
    // buffer the size of a large module.
    let capacity = text.len() + text.len() / 8 + mappings.len() * 64;
    let mut frame = Vec::with_capacity(HEADER_ROOM + capacity);
    frame.resize(HEADER_ROOM, 0);
    frame.extend_from_slice(br#"{"id":"#);
    serde_json::to_writer(&mut frame, id).map_err(io::Error::other)?;
    frame.extend_from_slice(br#","jsonrpc":"2.0","result":{"#);
    if let Some(directives) = diagnostic_directives {
        frame.extend_from_slice(br#""diagnosticDirectives":"#);
        push_directives(&mut frame, directives, text, reads.code_selectors)?;
        frame.push(b',');
    }
    frame.extend_from_slice(br#""diagnostics":"#);
    serde_json::to_writer(&mut frame, &SortedSeq(diagnostics)).map_err(io::Error::other)?;
    frame.extend_from_slice(br#","extension":"#);
    push_json_str(&mut frame, extension);
    frame.extend_from_slice(br#","mappings":"#);
    push_spans(&mut frame, mappings, reads.geometry_only);
    frame.extend_from_slice(br#","text":"#);
    push_json_str(&mut frame, text);
    frame.extend_from_slice(b"}}");
    finish_frame(frame)
}

/// `serde_json`'s escaping, eight bytes per step: projections are long
/// plain runs between newlines, which serde scans and copies byte by byte.
fn push_json_str(out: &mut Vec<u8>, text: &str) {
    const ONES: u64 = u64::from_ne_bytes([1; 8]);
    const HIGHS: u64 = u64::from_ne_bytes([0x80; 8]);
    let bytes = text.as_bytes();
    out.reserve(bytes.len() + 2);
    out.push(b'"');
    let mut run = 0;
    let mut index = 0;
    while let Some(chunk) = bytes.get(index..).and_then(<[u8]>::first_chunk::<8>) {
        let word = u64::from_le_bytes(*chunk);
        let quote = word ^ (ONES * u64::from(b'"'));
        let backslash = word ^ (ONES * u64::from(b'\\'));
        // Exact per word, and the lowest flagged byte is the first special one.
        let special = (word.wrapping_sub(ONES * 0x20) & !word
            | quote.wrapping_sub(ONES) & !quote
            | backslash.wrapping_sub(ONES) & !backslash)
            & HIGHS;
        if special == 0 {
            index += 8;
            continue;
        }
        index += (special.trailing_zeros() / 8) as usize;
        push_escaped(out, bytes, &mut run, index);
        index += 1;
    }
    while index < bytes.len() {
        push_escaped(out, bytes, &mut run, index);
        index += 1;
    }
    out.extend_from_slice(bytes.get(run..).unwrap_or_default());
    out.push(b'"');
}

/// Flushes the plain run before `index` and escapes the byte there, if it
/// needs escaping.
fn push_escaped(out: &mut Vec<u8>, bytes: &[u8], run: &mut usize, index: usize) {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let Some(&byte) = bytes.get(index) else {
        return;
    };
    let short: &[u8] = match byte {
        b'"' => br#"\""#,
        b'\\' => br"\\",
        b'\n' => br"\n",
        b'\r' => br"\r",
        b'\t' => br"\t",
        0x08 => br"\b",
        0x0c => br"\f",
        0x00..=0x1f => &[],
        _ => return,
    };
    out.extend_from_slice(bytes.get(*run..index).unwrap_or_default());
    *run = index + 1;
    if short.is_empty() {
        let digit = |nibble: u8| HEX.get(usize::from(nibble)).copied().unwrap_or(b'0');
        out.extend_from_slice(&[
            b'\\',
            b'u',
            b'0',
            b'0',
            digit(byte >> 4),
            digit(byte & 0x0f),
        ]);
    } else {
        out.extend_from_slice(short);
    }
}

/// `[[a,b,c,d,e,f],...]` without a serializer call per number. A span with
/// every feature drops its mask, as `spanmap.Marshal` writes it, and so does
/// every span a geometry-only host reads.
fn push_spans(out: &mut Vec<u8>, spans: &[ContentMapperSpan], geometry_only: bool) {
    out.push(b'[');
    for (row, ContentMapperSpan(span)) in spans.iter().enumerate() {
        if row > 0 {
            out.push(b',');
        }
        let width = if geometry_only || span[5] == SPAN_FEATURES_ALL {
            5
        } else {
            6
        };
        push_row(out, span.get(..width).unwrap_or(span));
    }
    out.push(b']');
}

/// Directive table with sorted keys. A legacy ignore tuple drops its empty
/// policy value, a selected ignore is sent only after capability negotiation,
/// and an ignore that [`suppresses_nothing`] is not sent.
fn push_directives(
    out: &mut Vec<u8>,
    directives: &ContentMapperDiagnosticDirectives,
    text: &str,
    diagnostic_code_selectors: bool,
) -> io::Result<()> {
    let ContentMapperDiagnosticDirectives {
        unused_expect_directive_diagnostics,
        directives,
    } = directives;
    out.extend_from_slice(br#"{"directives":["#);
    let mut first = true;
    for directive in directives {
        let tuple = &directive.0;
        let selected_ignore = directive.diagnostic_code().is_some();
        // Never degrade a code-selected ignore to range-only suppression for a
        // host that did not explicitly advertise selector support.
        if selected_ignore && !diagnostic_code_selectors {
            continue;
        }
        if tuple[4] == DIRECTIVE_POLICY_IGNORE && suppresses_nothing(text, tuple[2], tuple[3]) {
            continue;
        }
        if !first {
            out.push(b',');
        }
        first = false;
        let width = if tuple[4] == DIRECTIVE_POLICY_IGNORE && !selected_ignore {
            5
        } else {
            6
        };
        push_row(out, tuple.get(..width).unwrap_or(tuple));
    }
    out.extend_from_slice(br#"],"unusedExpectDirectiveDiagnostics":"#);
    serde_json::to_writer(&mut *out, &SortedSeq(unused_expect_directive_diagnostics))
        .map_err(io::Error::other)?;
    out.push(b'}');
    Ok(())
}

/// An ignore over spaces, tabs and line breaks only. TypeScript 7 hosts
/// (tsgo's `applyContentMapperDiagnosticDirectives`, and tsrs on the same
/// probes) apply a directive to a bind or check diagnostic whose start lies
/// in its virtual range, never to a syntax error, and such a diagnostic starts
/// at its node's first token, after trivia (`GetErrorRangeForNode`). Only a
/// missing node, JSX text, or a grammar error at a raw position starts on
/// trivia, and those need a projection with a syntax error or JSX text, which
/// unmapped scaffolding never is. These were 41% of the gap ignores, and the
/// host decodes each tuple with several JSON calls. The table itself is
/// unchanged: the editor projection also suppresses syntax errors with it.
fn suppresses_nothing(text: &str, start: usize, end: usize) -> bool {
    text.as_bytes().get(start..end).is_some_and(|range| {
        range
            .iter()
            .all(|byte| matches!(byte, b' ' | b'\t' | b'\n' | b'\r'))
    })
}

fn push_row(out: &mut Vec<u8>, row: &[usize]) {
    out.push(b'[');
    for (column, &value) in row.iter().enumerate() {
        if column > 0 {
            out.push(b',');
        }
        push_usize(out, value);
    }
    out.push(b']');
}

fn push_usize(out: &mut Vec<u8>, mut value: usize) {
    let mut digits = [0u8; 20];
    let mut start = digits.len();
    for slot in digits.iter_mut().rev() {
        *slot = b'0' + (value % 10) as u8;
        start -= 1;
        value /= 10;
        if value == 0 {
            break;
        }
    }
    out.extend_from_slice(digits.get(start..).unwrap_or_default());
}

pub(super) fn encode_error(id: &Value, code: i32, message: &str) -> io::Result<Vec<u8>> {
    encode_frame(&json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {"code": code, "message": message},
    }))
}

/// An [`encode_transform`] frame made for `id: null`, readdressed to `id`.
/// The id is the only part of that frame a request's id changes. Any other
/// frame, such as an error reply, gives `None`.
pub(super) fn readdress(frame: &[u8], id: &Value) -> Option<Vec<u8>> {
    let rest = null_id_result(frame)?;
    let id = serde_json::to_vec(id).ok()?;
    let length = OPEN.len() + id.len() + RESULT.len() + rest.len();
    let mut out = Vec::with_capacity(length + HEADER_ROOM);
    write!(&mut out, "Content-Length: {length}\r\n\r\n").ok()?;
    for part in [OPEN, &id, RESULT, rest] {
        out.extend_from_slice(part);
    }
    Some(out)
}

/// Whether [`readdress`] accepts `frame`.
pub(super) fn readdressable(frame: &[u8]) -> bool {
    null_id_result(frame).is_some()
}

const OPEN: &[u8] = br#"{"id":"#;
const RESULT: &[u8] = br#","jsonrpc":"2.0","result":"#;

/// The body after `{"id":null,"jsonrpc":"2.0","result":`.
fn null_id_result(frame: &[u8]) -> Option<&[u8]> {
    let header = frame.windows(4).position(|end| end == b"\r\n\r\n")?;
    frame
        .get(header + 4..)?
        .strip_prefix(OPEN)?
        .strip_prefix(b"null".as_slice())?
        .strip_prefix(RESULT)
}

/// Serialize the body once, behind reserved header room, instead of copying
/// it into a second frame buffer.
pub(super) fn encode_frame(value: &impl Serialize) -> io::Result<Vec<u8>> {
    encode_frame_with_capacity(value, 0)
}

fn encode_frame_with_capacity(value: &impl Serialize, capacity: usize) -> io::Result<Vec<u8>> {
    let mut frame = Vec::with_capacity(HEADER_ROOM + capacity);
    frame.resize(HEADER_ROOM, 0);
    serde_json::to_writer(&mut frame, value).map_err(io::Error::other)?;
    finish_frame(frame)
}

/// Writes the header into the room reserved ahead of the body.
fn finish_frame(mut frame: Vec<u8>) -> io::Result<Vec<u8>> {
    let mut header = Vec::with_capacity(HEADER_ROOM);
    write!(
        &mut header,
        "Content-Length: {}\r\n\r\n",
        frame.len() - HEADER_ROOM
    )?;
    let start = HEADER_ROOM - header.len();
    frame
        .get_mut(start..HEADER_ROOM)
        .ok_or_else(|| io::Error::other("content-mapper frame header overflow"))?
        .copy_from_slice(&header);
    frame.drain(..start);
    Ok(frame)
}

/// A protocol value serialized with lexicographically sorted keys.
struct Sorted<'a, T>(&'a T);

struct SortedSeq<'a, T>(&'a [T]);

impl<'a, T> Serialize for SortedSeq<'a, T>
where
    Sorted<'a, T>: Serialize,
{
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_seq(self.0.iter().map(Sorted))
    }
}

impl Serialize for Sorted<'_, ContentMapperDiagnostic> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let ContentMapperDiagnostic {
            message_text,
            start,
            length,
            code,
        } = self.0;
        let mut out = serializer.serialize_struct("ContentMapperDiagnostic", 4)?;
        out.serialize_field("code", code)?;
        out.serialize_field("length", length)?;
        out.serialize_field("messageText", message_text)?;
        out.serialize_field("start", start)?;
        out.end()
    }
}

impl Serialize for Sorted<'_, ContentMapperUnusedExpectDiagnostic> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let ContentMapperUnusedExpectDiagnostic { code, message_text } = self.0;
        let mut out = serializer.serialize_struct("ContentMapperUnusedExpectDiagnostic", 2)?;
        out.serialize_field("code", code)?;
        out.serialize_field("messageText", message_text)?;
        out.end()
    }
}

/// A transform as its reply decodes: serde's value without semantic links,
/// with the five-element tuples TypeScript reads as `FeatureAll` spans and
/// ignore directives.
#[cfg(test)]
pub(in crate::commands::content_mapper) fn wire_value(transform: &ContentMapperTransform) -> Value {
    wire_value_for(transform, HostReads::default())
}

#[cfg(test)]
fn wire_value_for(transform: &ContentMapperTransform, reads: HostReads) -> Value {
    let HostReads {
        code_selectors: diagnostic_code_selectors,
        geometry_only,
    } = reads;
    let mut value = serde_json::to_value(transform).unwrap_or_default();
    if let Some(result) = value.as_object_mut() {
        result.remove("semanticLinks");
    }
    let narrow = |rows: Option<&mut Vec<Value>>, column: usize, compact: usize| {
        for row in rows.into_iter().flatten() {
            if let Some(tuple) = row.as_array_mut()
                && tuple.get(column) == Some(&json!(compact))
            {
                tuple.truncate(5);
            }
        }
    };
    if geometry_only {
        for row in value
            .get_mut("mappings")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            if let Some(tuple) = row.as_array_mut() {
                tuple.truncate(5);
            }
        }
    }
    narrow(
        value.get_mut("mappings").and_then(Value::as_array_mut),
        5,
        SPAN_FEATURES_ALL,
    );
    if let Some(rows) = value
        .get_mut("diagnosticDirectives")
        .and_then(|table| table.get_mut("directives"))
        .and_then(Value::as_array_mut)
    {
        rows.retain(|row| {
            let column =
                |index: usize| row.get(index).and_then(Value::as_u64).unwrap_or(0) as usize;
            if column(4) == DIRECTIVE_POLICY_IGNORE && column(5) != 0 && !diagnostic_code_selectors
            {
                return false;
            }
            !(column(4) == DIRECTIVE_POLICY_IGNORE
                && suppresses_nothing(transform.text.as_str(), column(2), column(3)))
        });
        for row in rows {
            if let Some(tuple) = row.as_array_mut()
                && tuple.get(4) == Some(&json!(DIRECTIVE_POLICY_IGNORE))
                && tuple.get(5) == Some(&json!(0))
            {
                tuple.truncate(5);
            }
        }
    }
    value
}

#[cfg(test)]
mod tests;
