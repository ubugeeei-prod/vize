//! The public record schema of plugin API v2: the one source of truth for
//! the record kinds a rule may visit, each kind's fields, and which of them
//! are always present.
//!
//! API v2 batches serialize every record through this table, so a field the
//! schema calls required is present on every record of its kind or the batch
//! fails closed. The SDK's `v2-records.d.ts` and `v2-records.js` are rendered
//! from it, and tests pin the rendered files, the host's kind list and the
//! plugin registry to it. API v1 batches keep their own frozen encoding.

use serde::ser::{Error as _, SerializeMap};
use serde::{Serialize, Serializer};

use super::document::{PluginDocument, PluginNode};

/// The shape and TypeScript type of one record field.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FieldType {
    /// `name`: a string.
    Name,
    /// `value`: a string.
    Value,
    /// A string literal in the first argument position.
    FirstStringArgument,
    /// Custom block attributes from the SFC descriptor.
    Attributes,
    /// `attrs`: every static attribute, `[]` when there is none.
    Attrs,
    /// `alias`: a `v-for`'s alias positions.
    Alias,
    /// `parts`: an interpolation run's mustaches and static text.
    Parts,
}

impl FieldType {
    /// The JSON member name.
    #[must_use]
    pub const fn key(self) -> &'static str {
        match self {
            Self::Name => "name",
            Self::Value => "value",
            Self::FirstStringArgument => "firstStringArgument",
            Self::Attributes => "attributes",
            Self::Attrs => "attrs",
            Self::Alias => "alias",
            Self::Parts => "parts",
        }
    }

    /// The TypeScript type of the member.
    #[must_use]
    pub const fn typescript(self) -> &'static str {
        match self {
            Self::Name | Self::Value | Self::FirstStringArgument => "string",
            Self::Attributes => "readonly (readonly [name: string, value: string])[]",
            Self::Attrs => "readonly StaticAttribute[]",
            Self::Alias => "ForAlias",
            Self::Parts => "readonly InterpolationPart[]",
        }
    }
}

/// One field of a record kind.
#[derive(Debug, Clone, Copy)]
pub struct Field {
    /// Its shape.
    pub ty: FieldType,
    /// Present on every record of the kind.
    pub required: bool,
    /// What it holds for this kind.
    pub doc: &'static str,
}

/// One public record kind.
#[derive(Debug, Clone, Copy)]
pub struct RecordSchema {
    /// The L2 mnemonic (`ui.element`).
    pub kind: &'static str,
    /// The visitor key within its namespace (`element`, `slotContent`).
    pub key: &'static str,
    /// What one record of the kind is.
    pub doc: &'static str,
    /// Its fields in serialization order.
    pub fields: &'static [Field],
}

const fn required(ty: FieldType, doc: &'static str) -> Field {
    Field {
        ty,
        required: true,
        doc,
    }
}

const fn optional(ty: FieldType, doc: &'static str) -> Field {
    Field {
        ty,
        required: false,
        doc,
    }
}

const ATTRS: Field = required(FieldType::Attrs, "Static attributes in authored order.");

/// Every public record kind, in the order of the host's kind list.
pub const RECORDS: &[RecordSchema] = &[
    RecordSchema {
        kind: "ui.element",
        key: "element",
        doc: "A native element.",
        fields: &[
            required(FieldType::Name, "The tag name as authored."),
            ATTRS,
        ],
    },
    RecordSchema {
        kind: "ui.component",
        key: "component",
        doc: "A component element.",
        fields: &[
            required(FieldType::Name, "The component name as authored."),
            ATTRS,
        ],
    },
    RecordSchema {
        kind: "ui.text",
        key: "text",
        doc: "Text that renders on its own.",
        fields: &[required(FieldType::Value, "The text content.")],
    },
    RecordSchema {
        kind: "ui.interpolation",
        key: "interpolation",
        doc: "A run of mustaches, possibly with static text between them.",
        fields: &[
            required(
                FieldType::Value,
                "A single mustache's expression, or the normalized source of the whole run.",
            ),
            required(
                FieldType::Parts,
                "Every mustache and static text of the run, in document order.",
            ),
        ],
    },
    RecordSchema {
        kind: "ui.comment",
        key: "comment",
        doc: "An HTML comment.",
        fields: &[required(FieldType::Value, "The comment content.")],
    },
    RecordSchema {
        kind: "ui.if",
        key: "if",
        doc: "A `v-if` / `v-else-if` / `v-else` chain.",
        fields: &[],
    },
    RecordSchema {
        kind: "ui.for",
        key: "for",
        doc: "A `v-for` loop.",
        fields: &[
            required(FieldType::Value, "The iterated source expression."),
            required(FieldType::Alias, "The alias positions."),
        ],
    },
    RecordSchema {
        kind: "ui.slot",
        key: "slot",
        doc: "A `<slot>` outlet.",
        fields: &[
            optional(
                FieldType::Name,
                "The static slot name; absent when the name is dynamic.",
            ),
            ATTRS,
        ],
    },
    RecordSchema {
        kind: "ui.bind",
        key: "bind",
        doc: "A `v-bind` / `:prop` binding.",
        fields: &[
            optional(
                FieldType::Name,
                "The static argument; absent for a dynamic argument or an object spread.",
            ),
            optional(
                FieldType::Value,
                "The bound expression (a same-name shorthand expands); absent for a valueless dynamic argument.",
            ),
        ],
    },
    RecordSchema {
        kind: "ui.on",
        key: "on",
        doc: "A `v-on` / `@event` listener.",
        fields: &[
            optional(
                FieldType::Name,
                "The static event name; absent for a dynamic name or an object spread.",
            ),
            optional(
                FieldType::Value,
                "The handler expression; absent without a handler.",
            ),
        ],
    },
    RecordSchema {
        kind: "ui.model",
        key: "model",
        doc: "A `v-model` binding.",
        fields: &[
            optional(
                FieldType::Name,
                "The static argument; absent for the default model.",
            ),
            required(FieldType::Value, "The model expression."),
        ],
    },
    RecordSchema {
        kind: "ui.slot-content",
        key: "slotContent",
        doc: "A `v-slot` / `#slot` slot content declaration.",
        fields: &[
            optional(
                FieldType::Name,
                "The static slot name; absent when it is dynamic or implicit (bare `v-slot`).",
            ),
            optional(
                FieldType::Value,
                "The slot props pattern; absent without one.",
            ),
        ],
    },
    RecordSchema {
        kind: "vue.directive",
        key: "directive",
        doc: "A custom directive.",
        fields: &[
            required(FieldType::Name, "The directive name without `v-`."),
            optional(
                FieldType::Value,
                "The directive expression; absent without one.",
            ),
        ],
    },
    RecordSchema {
        kind: "vue.css-bind",
        key: "cssBind",
        doc: "A `v-bind()` of a `<style>` block.",
        fields: &[],
    },
    RecordSchema {
        kind: "vue.sync",
        key: "sync",
        doc: "A Vue 2 `.sync` binding.",
        fields: &[],
    },
    RecordSchema {
        kind: "vue.slot-scope",
        key: "slotScope",
        doc: "A Vue 2 `slot-scope` attribute.",
        fields: &[],
    },
    RecordSchema {
        kind: "vue.once",
        key: "once",
        doc: "A `v-once` directive.",
        fields: &[],
    },
    RecordSchema {
        kind: "vue.memo",
        key: "memo",
        doc: "A `v-memo` directive.",
        fields: &[],
    },
    RecordSchema {
        kind: "vue.show",
        key: "show",
        doc: "A `v-show` directive.",
        fields: &[],
    },
    RecordSchema {
        kind: "vue.html",
        key: "html",
        doc: "A `v-html` directive.",
        fields: &[],
    },
    RecordSchema {
        kind: "vue.text",
        key: "text",
        doc: "A `v-text` directive.",
        fields: &[],
    },
    RecordSchema {
        kind: "vue.cloak",
        key: "cloak",
        doc: "A `v-cloak` directive.",
        fields: &[],
    },
    RecordSchema {
        kind: "script.call",
        key: "call",
        doc: "A call expression in an inline script or script setup block.",
        fields: &[
            required(FieldType::Name, "The callee as authored."),
            required(FieldType::Value, "The full call as authored."),
            optional(
                FieldType::FirstStringArgument,
                "The decoded first argument when it is a string literal.",
            ),
        ],
    },
    RecordSchema {
        kind: "sfc.custom-block",
        key: "customBlock",
        doc: "A custom block in the SFC, without resolving external sources.",
        fields: &[
            required(FieldType::Name, "The block tag name."),
            required(FieldType::Value, "The inline block content as authored."),
            required(FieldType::Attributes, "Block attributes in name order."),
        ],
    },
];

/// The schema of one public kind.
#[must_use]
pub fn schema(kind: &str) -> Option<&'static RecordSchema> {
    RECORDS.iter().find(|record| record.kind == kind)
}

/// One record serialized under the v2 schema.
pub(super) struct V2Record<'d> {
    pub document: &'d PluginDocument,
    pub node: &'d PluginNode,
}

#[derive(Serialize)]
struct Part<'p> {
    dynamic: bool,
    value: &'p str,
}

impl Serialize for V2Record<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let node = self.node;
        let Some(schema) = schema(node.kind) else {
            return Err(S::Error::custom(format_args!(
                "`{}` is not a public record kind",
                node.kind
            )));
        };
        let mut map = serializer.serialize_map(None)?;
        map.serialize_entry("id", &node.id)?;
        if let Some(parent) = node.parent {
            map.serialize_entry("parent", &parent)?;
        }
        map.serialize_entry("kind", node.kind)?;
        for field in schema.fields {
            let present = match field.ty {
                FieldType::Name => node
                    .name
                    .as_ref()
                    .map(|name| map.serialize_entry("name", name)),
                FieldType::Value => node
                    .value
                    .as_ref()
                    .map(|value| map.serialize_entry("value", value)),
                FieldType::FirstStringArgument => node
                    .first_string_argument
                    .as_ref()
                    .map(|value| map.serialize_entry("firstStringArgument", value)),
                FieldType::Attributes => Some(map.serialize_entry("attributes", &node.attrs)),
                FieldType::Attrs => Some(map.serialize_entry("attrs", &node.attrs)),
                FieldType::Alias => node
                    .alias
                    .as_ref()
                    .map(|alias| map.serialize_entry("alias", alias)),
                FieldType::Parts => self.document.interpolation_parts(node).map(|parts| {
                    let parts: Vec<Part<'_>> = parts
                        .iter()
                        .map(|part| Part {
                            dynamic: part.dynamic,
                            value: &part.value,
                        })
                        .collect();
                    map.serialize_entry("parts", &parts)
                }),
            };
            match present {
                Some(written) => written?,
                None if field.required => {
                    return Err(S::Error::custom(format_args!(
                        "record {} ({}) lacks its required `{}`",
                        node.id,
                        node.kind,
                        field.ty.key()
                    )));
                }
                None => {}
            }
        }
        map.end()
    }
}

#[cfg(test)]
mod typescript;
