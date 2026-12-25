//! The English messages that do not live in `locales/en.json`, one module per source of messages.

mod compiler;
mod compiler_directive;
mod compiler_template;
mod croquis;
mod croquis_last;
mod croquis_more;
mod croquis_rest;
mod explain;
mod l3;
mod render;
mod rules_ecosystem;
mod rules_markup;
mod rules_markup_compatibility;
mod rules_script;
mod rules_script_more;
mod rules_type_aware;
mod supplemental;
mod supplemental_extra;
mod supplemental_extra2;
mod supplemental_html;

pub(crate) use supplemental::register;
