/** Crate names in frozen records, and the role names that replaced them. */
export const renamedCrates: ReadonlyArray<readonly [recorded: string, current: string]> = [
  ["vize_l0", "vize_shared_lib"],
  ["vize_l0_derive", "vize_shared_lib_derive"],
  ["vize_relief", "vize_ast"],
  ["vize_armature", "vize_parser"],
  ["vize_croquis", "vize_semantic"],
  ["vize_croquis_cf", "vize_semantic_project"],
  ["vize_atelier_sfc", "vize_compiler_sfc"],
  ["vize_atelier_jsx", "vize_compiler_jsx"],
  ["vize_atelier_dom", "vize_compiler_vdom"],
  ["vize_atelier_vapor", "vize_compiler_vapor"],
  ["vize_atelier_ssr", "vize_compiler_ssr"],
  ["vize_l1", "vize_ir_l1"],
  ["vize_l2", "vize_ir_l2"],
  ["vize_l3", "vize_ir_l3"],
  ["vize_l1_to_l2", "vize_ir_l1_to_l2"],
  ["vize_l2_to_l3", "vize_ir_l2_to_l3"],
  ["vize_l4", "vize_compiler_emitter"],
  ["vize_canon", "vize_typechecker"],
  ["vize_patina", "vize_linter"],
  ["vize_glyph", "vize_formatter"],
  ["vize_maestro", "vize_language_server"],
  ["vize_musea", "vize_gallery"],
  ["vize_fresco", "vize_tui"],
  ["vize_curator", "vize_inspector"],
  ["vize_vitrine", "vize_ffi"],
];

/** Map crate names and the tools folder back to the ones frozen records name. */
export function restoreRoleNames(text: string): string {
  let restored = text.replaceAll(".x/", "tools/").replaceAll("compat/next/", "compat/davinci/");
  for (const [recorded, current] of renamedCrates)
    restored = restored.replace(new RegExp(`(?<![\\w/])${current}(?!\\w)`, "gu"), recorded);
  return restored.replaceAll("tools/commands/next/", "tools/commands/davinci/");
}
