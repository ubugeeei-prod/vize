from pathlib import Path
import sys

def overlay(source):
    def replace(old, new):
        nonlocal source
        assert source.count(old) == 1, old
        source = source.replace(old, new, 1)
    replace('fn compat(source: &str, options: &DomCompilerOptions) -> Option<(String, String)> {', 'fn compat(source: &str, options: &DomCompilerOptions) -> Option<(String, String)> { eprintln!("phase:compat:enter");')
    replace('    if !errors.is_empty() {', '    eprintln!("phase:compat:public-compile-returned"); if !errors.is_empty() {')
    replace('fn recorded(source: &str, surface: &Surface) -> Option<(String, String)> {', 'fn recorded(source: &str, surface: &Surface) -> Option<(String, String)> { eprintln!("phase:recorded:enter");')
    replace('    let plain = emit_dom_source_with_options_captured_slot_scope_environment_and_syntax(', '    eprintln!("phase:recorded:recording-returned"); let plain = emit_dom_source_with_options_captured_slot_scope_environment_and_syntax(')
    replace('    assert_eq!(plain, recorded.emit, "recording changed the emitted module");', '    eprintln!("phase:recorded:plain-returned"); assert_eq!(plain, recorded.emit, "recording changed the emitted module");')
    replace('    Some((code, map))', '    eprintln!("phase:recorded:map-returned"); Some((code, map))')
    replace('#[test]\nfn recorded_cached_trees_keep_deep_links_on_a_small_stack() {', 'struct StackProbeExit; impl Drop for StackProbeExit { fn drop(&mut self) { eprintln!("phase:outer:all-user-locals-dropped"); } }\n#[test]\nfn recorded_cached_trees_keep_deep_links_on_a_small_stack() { eprintln!("phase:outer:enter"); let _phase_exit = StackProbeExit;')
    replace('    let cases = [1, 2].map(|siblings| {', '    eprintln!("phase:outer:reference-surface-ready"); let cases = [1, 2].map(|siblings| { eprintln!("phase:outer:case-begin:{siblings}");')
    replace('        let reference = compat(&source, &reference_surface.compat).expect("deep compatibility map");', '        eprintln!("phase:outer:source-ready:{siblings}"); let reference = compat(&source, &reference_surface.compat).expect("deep compatibility map"); eprintln!("phase:outer:reference-ready:{siblings}");')
    replace('    std::thread::Builder::new()\n        .stack_size(256 * 1024)', '    eprintln!("phase:outer:before-spawn"); std::thread::Builder::new().name("recorded-cached-small-worker".into())\n        .stack_size(256 * 1024)')
    replace('        .spawn(move || {\n            let surface = surfaces()', '        .spawn(move || { eprintln!("phase:child:enter");\n            let surface = surfaces()')
    replace('            for (siblings, source, reference) in cases {', '            eprintln!("phase:child:surface-ready"); for (siblings, source, reference) in cases { eprintln!("phase:child:case-begin:{siblings}");')
    replace('        .expect("deep cached recording must finish without aborting");', '        .expect("deep cached recording must finish without aborting"); eprintln!("phase:outer:join-returned");')
    for literal in ['0..512', '[1, 2]', '.stack_size(256 * 1024)', 'code.matches("_cache[").count(), 2', 'whole module and map remain identical']:
        assert literal in source, literal
    assert len(source.splitlines()) <= 500
    return source

if __name__ == '__main__':
    if sys.argv[1:] == ['--stdin']:
        sys.stdout.write(overlay(sys.stdin.read()))
    else:
        path = Path(sys.argv[1])
        path.write_text(overlay(path.read_text()))
