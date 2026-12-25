//! TS-ESTree JSON of parsed nodes, for the rules that read a file the way an
//! ESLint rule does.
//!
//! The serializer of a syntax tree is large, and it is generic. It is compiled
//! here for every reader; a call to it in another crate would add a second copy.

use oxc_ast::ast::{Expression, FormalParameters, Program, Statement};
use oxc_estree::{CompactSerializer, ESTree};
use serde_json::Value;

/// A node that [`json`] can write.
pub enum Node<'n, 'a> {
    Expression(&'n Expression<'a>),
    Parameters(&'n FormalParameters<'a>),
    Program(&'n Program<'a>),
    Statement(&'n Statement<'a>),
}

/// OXC's TS-ESTree JSON of `node`, with the offsets of its own source.
pub fn json(node: &Node<'_, '_>) -> Value {
    let mut serializer = CompactSerializer::new(true, false);
    match node {
        Node::Expression(node) => node.serialize(&mut serializer),
        Node::Parameters(node) => node.serialize(&mut serializer),
        Node::Program(node) => node.serialize(&mut serializer),
        Node::Statement(node) => node.serialize(&mut serializer),
    }
    serde_json::from_str(&serializer.into_string()).unwrap_or(Value::Null)
}
