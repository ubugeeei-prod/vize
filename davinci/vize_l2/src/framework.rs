//! Framework meaning of script code (#6844). Core modules never import it.

pub mod vue;

#[cfg(feature = "router-project-queries")]
pub mod vue_router;
