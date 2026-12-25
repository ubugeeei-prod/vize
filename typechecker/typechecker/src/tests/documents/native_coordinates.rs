//! Project mappings keep carriage returns and UTF-16 columns.
#![expect(clippy::unwrap_used, reason = "complete native coordinate corpus")]

#[test]
fn public_virtual_project_mapping_keeps_actual_cr_and_utf16_positions() {
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path().canonicalize().unwrap();
    let path = root.join("App.ts");
    let source = "const value = '😀';\rconst broken = ;\r\nvoid value;";
    std::fs::write(&path, source).unwrap();
    let mut project = crate::batch::virtual_project::VirtualProject::new(&root).unwrap();
    project
        .register_script_file(&path, source, oxc_span::SourceType::ts())
        .unwrap();
    let file = project.find_by_original(&path).unwrap();
    assert_eq!(file.content.as_str(), source);
    let virtual_path = file.virtual_path.clone();
    let original = project.map_to_original(&virtual_path, 1, 15).unwrap();
    assert_eq!(
        (&original.path, original.line, original.column),
        (&path, 1, 15)
    );
    assert_eq!(
        project.map_to_virtual(&path, 1, 15),
        Some((virtual_path.clone(), 1, 15))
    );
    assert!(project.map_to_original(&virtual_path, 0, 16).is_none());
    assert_eq!(project.map_to_virtual(&path, 0, 16), None);
    assert!(project.map_to_original(&virtual_path, 3, 0).is_none());
    assert_eq!(project.map_to_virtual(&path, 3, 0), None);
    assert_eq!(legacy_lf_offset(source, 1, 15), None);
}

/// Literal prior scalar/LF contract; only this test retains it as a before control.
fn legacy_lf_offset(content: &str, line: u32, col: u32) -> Option<u32> {
    let mut current_line = 0u32;
    let mut current_col = 0u32;
    let mut offset = 0u32;
    for ch in content.chars() {
        if current_line == line && current_col == col {
            return Some(offset);
        }
        if ch == '\n' {
            if current_line == line {
                return None;
            }
            current_line += 1;
            current_col = 0;
        } else {
            current_col += 1;
        }
        offset += ch.len_utf8() as u32;
    }
    if current_line == line && current_col == col {
        return Some(offset);
    }
    None
}
