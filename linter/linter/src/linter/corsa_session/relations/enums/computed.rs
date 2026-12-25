//! Computed enum-key access: `obj[key]` against the enum keys an object
//! declares (mapped type keys, index signature keys and computed member names).
use super::super::checker::{Checker, flags};
use super::deep::mismatch;
use super::{EnumMismatch, results};
use crate::linter::corsa_session::boolean::{CheckerSyntax, checker_node_text, syntax_kind};
use corsa::api::{NodeHandle, SymbolResponse, TypeResponse};

/// `ObjectFlags.Mapped`.
const MAPPED: u32 = 1 << 5;

pub(super) async fn computed_receivers(
    checker: &mut Checker<'_>,
    object_node: Option<&NodeHandle>,
    object: &TypeResponse,
    sender: &TypeResponse,
) -> Option<EnumMismatch> {
    let mut receivers = mapped_keys(checker, object_node, object).await;
    if receivers.is_empty() {
        let apparent = checker.apparent(object).await;
        let keys = computed_keys(checker, &apparent).await;
        if keys.iter().any(can_hold_enum) && has_type_literal_annotation(checker, object_node).await
        {
            receivers.extend(keys);
        }
    }
    if receivers.is_empty() {
        return None;
    }
    for receiver in &receivers {
        if !mismatch(checker, sender, receiver).await && checker.assignable(sender, receiver).await
        {
            return None;
        }
    }
    results(checker, &receivers).await
}

/// Whether a type can contain an enum that `results` can name. Primitive
/// index keys stop here, before their access asks for declaration syntax.
fn can_hold_enum(ty: &TypeResponse) -> bool {
    ty.flags & (flags::ENUM_LIKE | flags::UNION | flags::OBJECT | flags::INSTANTIABLE) != 0
}

/// typescript-eslint reads computed keys only from an accessed symbol's own
/// type-literal annotation. Inferred object-literal members, named interfaces
/// and `satisfies` constraints are not receiver declarations for this rule.
async fn has_type_literal_annotation(
    checker: &mut Checker<'_>,
    object_node: Option<&NodeHandle>,
) -> bool {
    let Some(object_node) = object_node else {
        return false;
    };
    let Some(symbol) = checker
        .symbols_at(vec![object_node.clone()])
        .await
        .into_iter()
        .next()
        .flatten()
    else {
        return false;
    };
    for declaration in &symbol.declarations {
        let Some(path) = declaration.declaring_path() else {
            continue;
        };
        let is_type_literal = {
            let Some(encoded) = checker.source_file(path.as_str()) else {
                continue;
            };
            CheckerSyntax::read(encoded.as_bytes())
                .ok()
                .and_then(|syntax| {
                    let annotation = declaration_annotation(&syntax, declaration)?;
                    syntax.kind(annotation)
                })
                == Some(syntax_kind::TYPE_LITERAL)
        };
        if is_type_literal {
            return true;
        }
    }
    false
}

/// typescript-eslint `getMappedKeyConstraintTypes`: the constraint of a
/// mapped type the accessed object's symbol is declared with
/// (`declare const foo: { [key in Fruit]: string }`). Only a mapped object
/// type can come from such a declaration, so no other type asks for one.
async fn mapped_keys(
    checker: &mut Checker<'_>,
    object_node: Option<&NodeHandle>,
    object: &TypeResponse,
) -> Vec<TypeResponse> {
    let Some(object_node) = object_node else {
        return Vec::new();
    };
    let mapped = |ty: &TypeResponse| ty.object_flags.unwrap_or(0) & MAPPED != 0;
    // An optional member's type adds `undefined` to its declared mapped type.
    let declared_mapped = if object.flags & flags::UNION != 0 {
        checker.union_parts(object).await.iter().any(mapped)
    } else {
        mapped(object)
    };
    if !declared_mapped {
        return Vec::new();
    }
    let Some(symbol) = checker
        .symbols_at(vec![object_node.clone()])
        .await
        .into_iter()
        .next()
        .flatten()
    else {
        return Vec::new();
    };
    let mut receivers = Vec::new();
    for declaration in &symbol.declarations {
        let Some(path) = declaration.declaring_path() else {
            continue;
        };
        let constraint = {
            let Some(encoded) = checker.source_file(path.as_str()) else {
                continue;
            };
            CheckerSyntax::read(encoded.as_bytes())
                .ok()
                .and_then(|syntax| mapped_constraint(&syntax, declaration))
        };
        let Some(constraint) = constraint else {
            continue;
        };
        let ty = checker
            .session()
            .client()
            .get_type_from_type_node(
                checker.session().snapshot().handle.clone(),
                checker.session().project_handle(),
                constraint,
            )
            .await
            .ok()
            .flatten();
        if let Some(ty) = ty
            && !receivers
                .iter()
                .any(|known: &TypeResponse| known.id == ty.id)
        {
            receivers.push(ty);
        }
    }
    receivers
}

/// The constraint node of the mapped type annotating `declaration` (a getter,
/// parameter, property or variable), as the encoder orders their children.
fn mapped_constraint(syntax: &CheckerSyntax<'_>, declaration: &NodeHandle) -> Option<NodeHandle> {
    let annotation = declaration_annotation(syntax, declaration)?;
    if syntax.kind(annotation)? != syntax_kind::MAPPED_TYPE {
        return None;
    }
    let parameter = syntax.property(annotation, 1)?;
    if syntax.kind(parameter)? != syntax_kind::TYPE_PARAMETER {
        return None;
    }
    syntax.handle(syntax.property(parameter, 2)?)
}

fn declaration_annotation(syntax: &CheckerSyntax<'_>, declaration: &NodeHandle) -> Option<usize> {
    let index = syntax.index_of(declaration)?;
    let type_bit = match syntax.kind(index)? {
        syntax_kind::VARIABLE_DECLARATION => 2,
        syntax_kind::PROPERTY_SIGNATURE | syntax_kind::PROPERTY_DECLARATION => 3,
        syntax_kind::PARAMETER | syntax_kind::GET_ACCESSOR => 4,
        _ => return None,
    };
    syntax.property(index, type_bit)
}

/// The key types an object's computed access is checked against: its index
/// signature keys and computed member names, read once per object type.
async fn computed_keys(checker: &mut Checker<'_>, object: &TypeResponse) -> Vec<TypeResponse> {
    if let Some(known) = checker.computed_keys.get(&object.id) {
        return known.clone();
    }
    let mut receivers = checker
        .session()
        .client()
        .get_index_infos_of_type(
            checker.session().snapshot().handle.clone(),
            checker.session().project_handle(),
            object.id.clone(),
        )
        .await
        .unwrap_or_default()
        .into_iter()
        .map(|info| info.key_type)
        .collect::<Vec<_>>();
    // The key of `[Symbol.iterator]` is that symbol. It matters only beside a
    // key that can hold an enum, so its declaration is read last, or never.
    let (symbols, named): (Vec<_>, Vec<_>) = checker
        .properties(object)
        .await
        .into_iter()
        .partition(|property| property.name.starts_with("__@"));
    declared_keys(checker, &named, &mut receivers).await;
    if receivers.iter().any(can_hold_enum) {
        declared_keys(checker, &symbols, &mut receivers).await;
    }
    checker
        .computed_keys
        .insert(object.id.clone(), receivers.clone());
    receivers
}

async fn declared_keys(
    checker: &mut Checker<'_>,
    properties: &[SymbolResponse],
    receivers: &mut Vec<TypeResponse>,
) {
    for property in properties {
        for declaration in property
            .declarations
            .iter()
            .chain(property.value_declaration.iter())
        {
            if let Some(ty) = computed_declaration_type(checker, declaration).await
                && !receivers.iter().any(|known| known.id == ty.id)
            {
                receivers.push(ty);
            }
        }
    }
}

async fn computed_declaration_type(
    checker: &mut Checker<'_>,
    declaration: &NodeHandle,
) -> Option<TypeResponse> {
    let path = declaration.declaring_path()?;
    let position = {
        let encoded = checker.source_file(path.as_str())?;
        computed_key_position(encoded.as_bytes(), declaration)?
    };
    checker
        .session()
        .client()
        .get_type_at_position(
            checker.session().snapshot().handle.clone(),
            checker.session().project_handle(),
            path.as_str(),
            position,
        )
        .await
        .ok()
        .flatten()
}

/// Tokens that may precede a member's name in its declaration.
const MEMBER_MODIFIERS: [&str; 14] = [
    "readonly",
    "static",
    "public",
    "private",
    "protected",
    "abstract",
    "declare",
    "override",
    "accessor",
    "async",
    "get",
    "set",
    "*",
    "async*",
];

/// Whether `prefix` (a declaration's leading trivia and modifiers) holds
/// nothing but comments, whitespace and member modifiers.
fn only_modifiers(prefix: &str) -> bool {
    let mut rest = prefix;
    loop {
        rest = rest.trim_start();
        if let Some(line) = rest.strip_prefix("//") {
            rest = line.split_once('\n').map_or("", |(_, after)| after);
        } else if let Some(block) = rest.strip_prefix("/*") {
            let Some((_, after)) = block.split_once("*/") else {
                return false;
            };
            rest = after;
        } else {
            let (token, after) = rest.split_once(char::is_whitespace).unwrap_or((rest, ""));
            if token.is_empty() {
                return true;
            }
            if !MEMBER_MODIFIERS.contains(&token) {
                return false;
            }
            rest = after;
        }
    }
}

fn computed_key_position(data: &[u8], declaration: &NodeHandle) -> Option<u32> {
    let (source, pos, end) = match declaration.parse() {
        Ok(parsed) => {
            let (source, _, _) = checker_node_text(data, 1).ok()?;
            (source, parsed.pos, parsed.end)
        }
        Err(_) => {
            let index = declaration
                .as_str()
                .split('.')
                .next()?
                .parse::<usize>()
                .ok()?;
            checker_node_text(data, index).ok()?
        }
    };
    let start = utf16_to_byte(source, pos)?;
    let stop = utf16_to_byte(source, end)?;
    let text = source.get(start..stop)?;
    let open = text.find('[')?;
    // A computed name is the declaration's first token after its modifiers;
    // a `[` anywhere later (a parameter list, a method body, an initializer)
    // is not its key.
    if !only_modifiers(text.get(..open)?) {
        return None;
    }
    let close = text.get(open + 1..)?.find(']')?.saturating_add(open + 1);
    let inside = text.get(open + 1..close)?;
    // `[index: number]` is an index signature, not a computed name; a colon
    // inside a comment (`[Fruit.Apple /* key: x */]`) does not make one.
    if without_comments(inside).contains(':') {
        return None;
    }
    let leading = inside.len().saturating_sub(inside.trim_start().len());
    let mapped = inside.find(" in ").map(|offset| offset + 4);
    // `getTypeAtLocation(name.expression)`: the type at a property access's
    // name is the access's own type (`Fruit.Apple`), while the type at its
    // object is the enum object (`typeof Fruit`).
    let key = mapped.unwrap_or_else(|| {
        let expression = inside.trim_end();
        expression
            .rfind('.')
            .map_or(leading, |dot| dot + 1)
            .max(leading)
    });
    let relative = open + 1 + key;
    let prefix = text.get(..relative)?;
    Some(pos.saturating_add(prefix.encode_utf16().count() as u32))
}

/// `text` with its `//` and `/* */` comments removed.
fn without_comments(text: &str) -> vize_shared_lib::String {
    let mut out = vize_shared_lib::String::default();
    let mut rest = text;
    while let Some(index) = rest.find('/') {
        let (Some(code), Some(from)) = (rest.get(..index), rest.get(index..)) else {
            break;
        };
        out.push_str(code);
        if let Some(block) = from.strip_prefix("/*") {
            rest = block.split_once("*/").map_or("", |(_, after)| after);
        } else if let Some(line) = from.strip_prefix("//") {
            rest = line.split_once('\n').map_or("", |(_, after)| after);
        } else {
            out.push('/');
            rest = from.get(1..).unwrap_or_default();
        }
    }
    out.push_str(rest);
    out
}

fn utf16_to_byte(text: &str, offset: u32) -> Option<usize> {
    let mut units = 0u32;
    for (index, character) in text.char_indices() {
        if units >= offset {
            return Some(index);
        }
        units += character.len_utf16() as u32;
    }
    (units >= offset).then_some(text.len())
}
