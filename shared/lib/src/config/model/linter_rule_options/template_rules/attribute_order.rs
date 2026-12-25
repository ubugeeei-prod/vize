//! `vue/attribute-order` options, spelled as eslint-plugin-vue's
//! `vue/attributes-order` options.

use serde::{Deserialize, Serialize};

/// One attribute group name. `OTHER_ATTR` stands for `ATTR_DYNAMIC`,
/// `ATTR_STATIC` and `ATTR_SHORTHAND_BOOL` together.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AttributeOrderGroup {
    Definition,
    ListRendering,
    Conditionals,
    RenderModifiers,
    Global,
    Unique,
    Slot,
    TwoWayBinding,
    OtherDirectives,
    OtherAttr,
    AttrDynamic,
    AttrStatic,
    AttrShorthandBool,
    Events,
    Content,
}

impl AttributeOrderGroup {
    const fn is_attribute(self) -> bool {
        matches!(
            self,
            Self::AttrDynamic | Self::AttrStatic | Self::AttrShorthandBool
        )
    }
}

/// One `order` position: a group, or groups that share the position.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum AttributeOrderEntry {
    Group(AttributeOrderGroup),
    Groups(Vec<AttributeOrderGroup>),
}

impl AttributeOrderEntry {
    /// The groups at this position.
    pub fn groups(&self) -> &[AttributeOrderGroup] {
        match self {
            Self::Group(group) => core::slice::from_ref(group),
            Self::Groups(groups) => groups,
        }
    }
}

/// `vue/attribute-order`. Every field has eslint-plugin-vue's default.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(
    default,
    deny_unknown_fields,
    rename_all = "camelCase",
    try_from = "AttributeOrderInput"
)]
pub struct AttributeOrderOptions {
    /// Positions in order; omitted groups are not checked. `None` keeps the
    /// style guide order.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order: Option<Vec<AttributeOrderEntry>>,
    /// Sort attributes that share a position by name.
    #[serde(skip_serializing_if = "core::ops::Not::not")]
    pub alphabetical: bool,
    /// Sort attributes that share a position by length, before names.
    #[serde(skip_serializing_if = "core::ops::Not::not")]
    pub sort_line_length: bool,
    /// Never check `v-bind="object"`.
    #[serde(skip_serializing_if = "core::ops::Not::not")]
    pub ignore_v_bind_object: bool,
}

#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
struct AttributeOrderInput {
    order: Option<Vec<AttributeOrderEntry>>,
    alphabetical: bool,
    sort_line_length: bool,
    ignore_v_bind_object: bool,
}

impl TryFrom<AttributeOrderInput> for AttributeOrderOptions {
    type Error = &'static str;

    /// eslint-plugin-vue's schema and setup checks: unique positions, unique
    /// groups within a position, and `OTHER_ATTR` never beside the groups it
    /// stands for.
    fn try_from(input: AttributeOrderInput) -> Result<Self, Self::Error> {
        if let Some(order) = &input.order {
            if order
                .iter()
                .enumerate()
                .any(|(index, entry)| order.get(..index).is_some_and(|seen| seen.contains(entry)))
            {
                return Err("vue/attribute-order: `order` positions must be unique");
            }
            if order.iter().any(|entry| {
                let groups = entry.groups();
                groups.iter().enumerate().any(|(index, group)| {
                    groups.get(..index).is_some_and(|seen| seen.contains(group))
                })
            }) {
                return Err("vue/attribute-order: groups in one position must be unique");
            }
            let groups = || order.iter().flat_map(AttributeOrderEntry::groups);
            if groups().any(|group| *group == AttributeOrderGroup::OtherAttr)
                && groups().any(|group| group.is_attribute())
            {
                return Err(
                    "vue/attribute-order: `OTHER_ATTR` cannot be combined with `ATTR_DYNAMIC`, `ATTR_STATIC` or `ATTR_SHORTHAND_BOOL`",
                );
            }
        }
        Ok(Self {
            order: input.order,
            alphabetical: input.alphabetical,
            sort_line_length: input.sort_line_length,
            ignore_v_bind_object: input.ignore_v_bind_object,
        })
    }
}
