//! Lifetime-carrying copy of OXC's complete immutable visitor.
//!
//! Pinned source: OXC fc702c1fa9f0412d06ec6908b58cd395b826cf7f, `crates/oxc_ast_visit/src/generated/visit.rs`.
//! SHA-256: `5440cd4c4a2e10effd6b9eafc8d7a283258884b91eae1feef76988ca6760490e`.
//! Every trait callback and walk node input borrows for the root's `'a`.
//! The allocation helper is a safe identity. Default dispatch, AstKind and
//! scope hooks, AST matches, order and inline attributes follow upstream.
//! OXC copyright (c) 2024-present VoidZero Inc. & Contributors; (c) 2023
//! Boshen. The complete MIT license is in the adjacent LICENSE file.

mod visit;
pub(super) use visit::{Visit, walk};
