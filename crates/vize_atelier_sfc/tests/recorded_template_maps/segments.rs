//! The segments of a v3 source map, read independently of the writers.

/// One mapped segment, with zero-based lines and UTF-16 columns.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Segment {
    pub(crate) line: usize,
    pub(crate) column: usize,
    pub(crate) authored: (usize, usize),
    pub(crate) name: Option<String>,
}

impl Segment {
    /// `line:column "generated" <- line:column "authored" [name]`.
    pub(crate) fn text(&self, code: &str, source: &str) -> String {
        let window = |text: &str| text.chars().take(16).collect::<String>();
        let (line, column) = self.authored;
        format!(
            "{}:{} {:?} <- {line}:{column} {:?}{}",
            self.line,
            self.column,
            window(at(code, self.line, self.column)),
            window(at(source, line, column)),
            self.name
                .as_deref()
                .map(|name| format!(" [{name}]"))
                .unwrap_or_default()
        )
    }
}

/// The rest of `text`'s `line` from UTF-16 `column` on.
pub(crate) fn at(text: &str, line: usize, column: usize) -> &str {
    let line = text.split('\n').nth(line).expect("mapped line");
    let mut units = 0;
    for (offset, ch) in line.char_indices() {
        if units == column {
            return line.get(offset..).unwrap_or_default();
        }
        units += ch.len_utf16();
    }
    assert_eq!(units, column, "a column inside {line:?}");
    ""
}

/// The mapped segments of a map's JSON, in order.
pub(crate) fn decode(map: &str) -> Vec<Segment> {
    let map: serde_json::Value = serde_json::from_str(map).expect("map JSON");
    let names: Vec<&str> = map["names"]
        .as_array()
        .expect("names")
        .iter()
        .map(|name| name.as_str().expect("name"))
        .collect();
    assert_eq!(
        map["sources"].as_array().map(Vec::len),
        Some(1),
        "one source"
    );
    let mut segments = Vec::new();
    let mut state = [0i64; 4];
    let mappings = map["mappings"].as_str().expect("mappings");
    for (line, groups) in mappings.split(';').enumerate() {
        let mut column = 0i64;
        for group in groups.split(',').filter(|group| !group.is_empty()) {
            let fields = vlq(group);
            column += fields[0];
            for (slot, delta) in state.iter_mut().zip(fields.iter().skip(1)) {
                *slot += delta;
            }
            if fields.len() == 1 {
                continue;
            }
            let [_, authored_line, authored_column, name] = state.map(|value| value as usize);
            segments.push(Segment {
                line,
                column: usize::try_from(column).expect("column"),
                authored: (authored_line, authored_column),
                name: (fields.len() > 4).then(|| names[name].to_owned()),
            });
        }
    }
    segments
}

fn vlq(group: &str) -> Vec<i64> {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut values = Vec::new();
    let (mut value, mut shift) = (0i64, 0);
    for byte in group.bytes() {
        let digit = ALPHABET.iter().position(|b| *b == byte).expect("base64") as i64;
        value += (digit & 31) << shift;
        if digit & 32 != 0 {
            shift += 5;
        } else {
            let magnitude = value >> 1;
            values.push(if value & 1 == 1 {
                -magnitude
            } else {
                magnitude
            });
            (value, shift) = (0, 0);
        }
    }
    values
}
