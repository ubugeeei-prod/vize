//! # vize_gallery
//!
//! Musea - Component gallery and documentation for Vize.
//!
//! ## Stability
//!
//! **Experimental.** Public APIs may change or disappear in any release. See the
//! [Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).
//!
//! ## Name Origin
//!
//! **Musea** (plural of museum) represents a gallery space where art is
//! displayed and documented. Similarly, `vize_gallery` provides a gallery
//! for Vue components, allowing developers to view and interact with
//! components in isolation - similar to Storybook.
//!
//! ## Concepts
//!
//! - **Art**: A component variation/state (replaces "story")
//! - **Art file** (`*.art.vue`): File defining arts
//! - **Gallery**: Display area for arts
//! - **Palette**: Interactive controls panel
//!
//! ## Performance
//!
//! This crate is optimized for high performance:
//! - **Zero-copy parsing**: All strings are borrowed from source
//! - **Arena allocation**: Uses `vize_shared_lib::Allocator` for fast allocation
//! - **Minimal allocations**: Only allocates when absolutely necessary
//! - **Shared parse stages**: Art files split through the shared SFC block
//!   splitter (Davinci L0) and the `<art>` block parses as a lossless L1
//!   surface tree — no private byte scanner
//!
//! ## Usage
//!
//! ```rust
//! use vize_shared_lib::Allocator;
//! use vize_gallery::{parse_art, transform_to_csf};
//! use vize_gallery::types::ArtParseOptions;
//!
//! let allocator = Allocator::new();
//! let source = r#"
//! <script setup lang="ts">
//! import Button from "./Button.vue";
//! </script>
//!
//! <art>
//!   <variant name="Primary" default>
//!     <Button variant="primary">Click me</Button>
//!   </variant>
//!   <variant name="Secondary">
//!     <Button variant="secondary">Click me</Button>
//!   </variant>
//! </art>
//! "#;
//!
//! // Parse Art file with arena allocator
//! let art = parse_art(&allocator, source, ArtParseOptions::default()).unwrap();
//!
//! // Transform to Storybook CSF
//! let csf = transform_to_csf(&art);
//! println!("Generated: {}", csf.filename);
//! ```
//!
//! ## Features
//!
//! - Zero-copy parsing of `*.art.vue` files
//! - Type-safe variant definitions
//! - Storybook CSF 3.0 export
//! - Visual Regression Testing (VRT) support
//! - Interactive props palette

pub mod autogen;
pub mod docs;
pub mod palette;
pub mod parse;
mod status_warnings;
pub mod tokens;
pub mod transform;
pub mod types;
pub mod vrt;

// Re-exports for convenience
pub use parse::parse_art;
pub use status_warnings::parse_art_status_warnings;
pub use tokens::{
    build_token_map, find_dependent_tokens, flatten_token_categories, generate_tokens_markdown,
    parse_tokens_from_json, parse_tokens_from_path, parse_tokens_from_value,
    resolve_token_categories, validate_reference,
};
pub use transform::{transform_to_csf, transform_to_vue};
pub use types::{
    ArtDescriptor, ArtDescriptorOwned, ArtMetadata, ArtMetadataOwned, ArtParseError,
    ArtParseOptions, ArtParseResult, ArtScriptBlock, ArtScriptBlockOwned, ArtStatus, ArtStyleBlock,
    ArtStyleBlockOwned, ArtVariant, ArtVariantOwned, CsfOutput, SourceLocation, ViewportConfig,
};

// Re-export vize_shared_lib::Allocator for convenience
pub use vize_shared_lib::Allocator;

/// Former entry point for a Rust-side component gallery server.
///
/// The gallery UI and dev server live in `@vizejs/vite-plugin-musea`; this
/// crate only parses and generates Art files, so the function does nothing.
/// It used to abort with `todo!`.
#[deprecated(
    note = "the Musea gallery server lives in `@vizejs/vite-plugin-musea`; this function does nothing"
)]
pub fn serve() {}

#[cfg(test)]
#[expect(
    clippy::disallowed_macros,
    reason = "insta snapshot macros expand through `std::format!`; see CONTRIBUTING.md, \"Snapshot assertions in test targets\""
)]
mod tests {
    use super::{
        Allocator, ArtDescriptorOwned, ArtParseOptions, parse_art, transform_to_csf,
        transform_to_vue,
    };

    #[test]
    fn test_full_workflow() {
        let allocator = Allocator::new();
        let source = r#"
<script setup lang="ts">
import Button from "./Button.vue";

defineArtMeta({
  description: "A versatile button component",
  category: "atoms",
  tags: ["ui", "input"],
});
</script>

<art>
  <variant name="Primary" default>
    <Button variant="primary">Primary Button</Button>
  </variant>
  <variant name="Secondary">
    <Button variant="secondary">Secondary Button</Button>
  </variant>
  <variant name="With Icon">
    <Button variant="primary" icon="plus">Add Item</Button>
  </variant>
</art>

<style scoped>
.art-container {
  padding: 20px;
}
</style>
"#;

        // Parse with arena allocator
        let art = parse_art(
            &allocator,
            source,
            ArtParseOptions {
                filename: "Button.art.vue".into(),
            },
        )
        .unwrap();

        assert_eq!(art.metadata.title, "Button");
        assert_eq!(
            art.metadata.description,
            Some("A versatile button component")
        );
        assert_eq!(art.metadata.category, Some("atoms"));
        assert_eq!(art.metadata.tags.len(), 2);
        assert_eq!(art.variants.len(), 3);
        assert!(art.script_setup.is_some());
        assert_eq!(art.styles.len(), 1);

        // Transform to CSF
        let csf = transform_to_csf(&art);
        insta::assert_debug_snapshot!(csf);

        // Transform to Vue
        let vue = transform_to_vue(&art);
        insta::assert_debug_snapshot!(vue);
    }

    #[test]
    fn test_default_variant() {
        let allocator = Allocator::new();
        let source = r#"
<art title="Test">
  <variant name="First">
    <div>First</div>
  </variant>
  <variant name="Second" default>
    <div>Second</div>
  </variant>
</art>
"#;

        let art = parse_art(&allocator, source, ArtParseOptions::default()).unwrap();
        let default = art.default_variant().unwrap();
        assert_eq!(default.name, "Second");
    }

    #[test]
    fn test_into_owned() {
        let allocator = Allocator::new();
        let source = r#"
<art title="Button" component="./Button.vue">
  <variant name="Primary">
    <Button>Click</Button>
  </variant>
</art>
"#;

        let art = parse_art(&allocator, source, ArtParseOptions::default()).unwrap();
        let owned: ArtDescriptorOwned = art.into_owned();

        assert_eq!(owned.metadata.title, "Button");
        assert_eq!(owned.variants.len(), 1);
    }

    #[test]
    fn test_arena_efficiency() {
        // Test that multiple parses can share an allocator
        let allocator = Allocator::new();

        let sources = [
            r#"<art title="A"><variant name="V1"><div>1</div></variant></art>"#,
            r#"<art title="B"><variant name="V2"><div>2</div></variant></art>"#,
            r#"<art title="C"><variant name="V3"><div>3</div></variant></art>"#,
        ];

        for source in sources {
            let art = parse_art(&allocator, source, ArtParseOptions::default()).unwrap();
            assert!(!art.metadata.title.is_empty());
        }

        // All allocations in single arena - efficient memory usage
        // Arena is dropped when allocator goes out of scope
    }
}

#[cfg(feature = "art-source-products")]
pub use parse::products::{ArtSourceProducts, parse_art_products};
