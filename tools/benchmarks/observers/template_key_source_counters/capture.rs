//! Observer-only complete packets, outside every timing and counter window.

use super::{NAME, ROWS, emit, fs, linter, positive, run, source};
use std::path::PathBuf;

#[test]
#[ignore = "source-bound complete original/selected packet capture only"]
fn complete_positive_packets() {
    let evidence = PathBuf::from(std::env::var_os("TEMPLATE_KEY_EVIDENCE").unwrap());
    assert!(evidence.is_absolute());
    assert_eq!(fs::canonicalize(&evidence).unwrap(), evidence);
    assert!(fs::read_dir(&evidence).unwrap().next().is_none());
    for defaults in [false, true] {
        let scope = if defaults { "default" } else { "single" };
        let native = linter(true, defaults);
        let legacy = linter(false, defaults);
        for sfc in [false, true] {
            let lane = if sfc { "sfc" } else { "template" };
            for rows in ROWS {
                let source = source(rows, sfc);
                let label = format!("{scope}-{lane}-{rows}");
                fs::write(evidence.join(format!("{label}.vue")), &source).unwrap();
                let original = run(&legacy, &source, sfc);
                let selected = run(&native, &source, sfc);
                positive(&original, rows);
                positive(&selected, rows);
                let original_positive = original
                    .diagnostics
                    .iter()
                    .filter(|diagnostic| diagnostic.rule_name == NAME)
                    .count();
                let selected_positive = selected
                    .diagnostics
                    .iter()
                    .filter(|diagnostic| diagnostic.rule_name == NAME)
                    .count();
                let original_packet = format!("{original:?}");
                let selected_packet = format!("{selected:?}");
                assert_eq!(
                    original_packet, selected_packet,
                    "{label}: complete packet mismatch"
                );
                fs::write(
                    evidence.join(format!("{label}.original.packet")),
                    &original_packet,
                )
                .unwrap();
                fs::write(
                    evidence.join(format!("{label}.selected.packet")),
                    &selected_packet,
                )
                .unwrap();
                emit(serde_json::json!({
                    "kind": "capture",
                    "label": label,
                    "scope": scope,
                    "lane": lane,
                    "rows": rows,
                    "source_bytes": source.len(),
                    "original_positive": original_positive,
                    "selected_positive": selected_positive,
                    "complete_packet_bytes": original_packet.len(),
                    "evidence_root": evidence.to_str().unwrap(),
                }));
            }
        }
    }
}
