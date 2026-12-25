use clap::Args;
use std::fs;
use std::path::PathBuf;
use vize_shared_lib::{String, ToCompactString, cstr};

#[derive(Args)]
pub struct NewArgs {
    /// Name of the Musea project (defaults to current directory name)
    pub name: Option<String>,

    /// Directory to create the project in (defaults to current directory)
    #[arg(short, long)]
    pub path: Option<PathBuf>,
}

pub fn run(args: NewArgs) {
    let target_dir = args.path.unwrap_or_else(|| PathBuf::from("."));
    let project_name = args.name.unwrap_or_else(|| {
        std::env::current_dir()
            .ok()
            .and_then(|p| {
                p.file_name()
                    .map(|name| name.to_string_lossy().as_ref().to_compact_string())
            })
            .unwrap_or_else(|| cstr!("stories"))
    });

    eprintln!(
        "vize musea new: Creating Musea project '{}'...",
        project_name
    );

    let stories_dir = target_dir.join("stories");
    if let Err(e) = fs::create_dir_all(&stories_dir) {
        eprintln!("vize musea new: failed to create stories directory: {}", e);
        std::process::exit(1);
    }

    let example_story = stories_dir.join("Button.art.vue");
    let example_content = r#"<script setup lang="ts">
import Button from "../src/Button.vue";

defineArtMeta({
  title: "Button",
  category: "Components",
  tags: ["button", "ui"],
});
</script>

<art>
  <variant name="Primary" default>
    <Button variant="primary">Click me</Button>
  </variant>

  <variant name="Secondary">
    <Button variant="secondary">Click me</Button>
  </variant>

  <variant name="Disabled">
    <Button variant="primary" disabled>Disabled</Button>
  </variant>
</art>

<style scoped>
.art-preview {
  padding: 0.5rem 1rem;
  display: flex;
  gap: 0.75rem;
  align-items: center;
}
</style>
"#;

    if let Err(e) = super::files::write_art_file(&example_story, example_content) {
        eprintln!("vize musea new: failed to create example story: {}", e);
        std::process::exit(1);
    }

    eprintln!("  Created stories/Button.art.vue");
    eprintln!();
    eprintln!("Musea project '{}' created successfully!", project_name);
    eprintln!();
    eprintln!("Next steps:");
    eprintln!("  1. Add more art files in the 'stories' directory");
    eprintln!("  2. Enable @vizejs/vite-plugin-musea in your Vite or Nuxt project");
    eprintln!(
        "     Musea discovers .art.vue files by default; configure vue.musea in vite.config.* when needed"
    );
}
