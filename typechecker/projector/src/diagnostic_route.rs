//! Producer-owned diagnostic completeness, outside the public virtual-file DTO.

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum DiagnosticRoute {
    #[default]
    NativeCliAllowed,
    /// This projection deliberately retains known-invalid syntax. The native
    /// CLI cannot complete its semantic phase; use the same-config session.
    ProjectSessionRequired,
    /// The authored JSX did not parse and Vize reported why. TypeScript reads
    /// it as plain TypeScript, so its diagnostics only follow from that error.
    UnparsedSource,
}
