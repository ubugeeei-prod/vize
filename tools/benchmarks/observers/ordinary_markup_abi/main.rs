//! Identical public observer overlay; no clocks/RSS or new allocator implementation.
mod cases;
mod metadata;
mod policy;
mod queries;
mod sink;
mod traffic;

use cases::{Case, Operation};
use serde_json::{Value, json};
use sink::Summary;
use std::{
    fs,
    io::{BufWriter, Write},
    mem::{align_of, offset_of, size_of},
    path::Path,
};
use vize_patina::markup::{MarkupRuleRequirements, RankedMarkupRule};

fn write_json(file: &Path, value: &impl serde::Serialize) {
    let mut output = BufWriter::new(fs::File::create_new(file).expect("new declared artifact"));
    serde_json::to_writer(&mut output, value).expect("complete artifact");
    output.flush().expect("flush complete artifact");
}
fn exe() -> String {
    std::env::current_exe()
        .expect("current ELF")
        .canonicalize()
        .expect("canonical ELF")
        .to_string_lossy()
        .into_owned()
}
fn layout() -> Value {
    json!({"requirements":{"bytes":size_of::<MarkupRuleRequirements>(),"align":align_of::<MarkupRuleRequirements>(),"offsets":[offset_of!(MarkupRuleRequirements, original_element_syntax),offset_of!(MarkupRuleRequirements, original_jsx_template_phase),offset_of!(MarkupRuleRequirements, original_listener_syntax)]},"ranked":{"bytes":size_of::<RankedMarkupRule<'_>>(),"align":align_of::<RankedMarkupRule<'_>>()}})
}
fn common(command: &str, case: Case) -> Value {
    json!({"schema":1,"observer":"ordinary-markup-abi","command":command,"case_id":case.id,"case":case,"pointer_bits":usize::BITS,"allocator":traffic::ALLOCATOR_NAME,"instrumented":traffic::INSTRUMENTED,"executable":exe(),"public_layout":layout()})
}
fn capture(case: Case, directory: &Path) -> Value {
    assert!(
        directory.is_dir()
            && fs::read_dir(directory)
                .expect("empty capture directory")
                .next()
                .is_none()
    );
    let source = case.source();
    fs::write(directory.join("source.txt"), &source).expect("authored fixture");
    let mut absolute_matches = true;
    let (cold, repeat, observed, positive, absolute, kind) = match case.operation {
        Operation::OrdinaryView => {
            let (cold, repeat, summary, positive) = queries::capture(case, &source);
            write_json(&directory.join("cold.packet"), &cold);
            write_json(&directory.join("repeat.packet"), &repeat);
            (
                cold.to_string(),
                repeat.to_string(),
                summary,
                positive,
                false,
                "query-events",
            )
        }
        Operation::RankedMetadata => {
            let (cold, repeat, summary, positive, independent) = metadata::capture(case);
            write_json(&directory.join("cold.packet"), &cold);
            write_json(&directory.join("repeat.packet"), &repeat);
            write_json(&directory.join("absolute.packet"), &independent);
            absolute_matches = cold == independent;
            (
                cold.to_string(),
                repeat.to_string(),
                summary,
                positive,
                true,
                "metadata-events",
            )
        }
        Operation::PublicLinter => {
            let (cold, repeat, summary, positive, independent) = policy::capture(case, &source);
            fs::write(directory.join("cold.packet"), &cold).expect("complete cold Debug packet");
            fs::write(directory.join("repeat.packet"), &repeat)
                .expect("complete repeated Debug packet");
            if let Some(reference) = independent {
                absolute_matches = cold == reference;
                fs::write(directory.join("absolute.packet"), reference)
                    .expect("complete unchanged Rule reference");
            }
            (
                cold,
                repeat,
                summary,
                positive,
                !case.default_registry,
                "debug-packet",
            )
        }
    };
    let mut witness = common("capture", case);
    witness["status"] = json!(if cold != repeat {
        "repeat-mismatch"
    } else if !absolute_matches {
        "absolute-reference-mismatch"
    } else {
        "complete"
    });
    witness["packet_kind"] = json!(kind);
    witness["absolute_reference"] = json!(absolute);
    witness["positive"] = positive;
    witness["observed"] = json!(observed);
    witness["calls"] = json!(2);
    write_json(&directory.join("witness.json"), &witness);
    assert_eq!(cold, repeat, "full retained repeated packets");
    assert!(absolute_matches, "full retained absolute reference");
    witness
}
fn counter(case: Case, directory: &Path, command: &str) -> Value {
    let file = directory.join("witness.json");
    assert!(fs::metadata(&file).expect("small captured witness").len() < 16384);
    let witness: Value =
        serde_json::from_slice(&fs::read(file).expect("witness bytes")).expect("witness JSON");
    assert_eq!(witness["case_id"], case.id);
    assert_eq!(witness["case"], json!(case));
    assert_eq!(witness["pointer_bits"], usize::BITS);
    assert_eq!(witness["executable"], exe());
    assert_eq!(witness["status"], "complete");
    let source = fs::read_to_string(directory.join("source.txt")).expect("exact source");
    assert_eq!(source, case.source());
    // Read no full query/Debug trace packets in allocation/native-cost process.
    let windows = match case.operation {
        Operation::OrdinaryView => queries::count(case, &source),
        Operation::RankedMetadata => metadata::count(case),
        Operation::PublicLinter => policy::count(case, &source),
    };
    let expected: Summary =
        serde_json::from_value(witness["observed"].clone()).expect("captured full-packet summary");
    assert_eq!(windows["cold"]["summary"], json!(expected));
    assert_eq!(
        windows["warm"]["summary"],
        json!(Summary {
            count: expected.count * 15,
            checksum: expected.checksum.wrapping_mul(15)
        })
    );
    let mut output = common(command, case);
    output["calls"] = json!(16);
    output["cold"] = windows["cold"].clone();
    output["warm"] = windows["warm"].clone();
    output
}
fn main() {
    traffic::initialize();
    let args: Vec<_> = std::env::args().skip(1).collect();
    let output = if args.as_slice() == ["list"] {
        json!({"schema":1,"observer":"ordinary-markup-abi","command":"list","pointer_bits":usize::BITS,"allocator":traffic::ALLOCATOR_NAME,"instrumented":traffic::INSTRUMENTED,"public_layout":layout(),"cases":cases::CASES.into_iter().map(|case| json!({"case":case,"source":case.source()})).collect::<Vec<_>>()})
    } else {
        assert_eq!(
            args.len(),
            3,
            "command CASE existing-empty-capture-or-witness-dir"
        );
        let case = cases::case(&args[1]);
        let directory = Path::new(&args[2]);
        match args[0].as_str() {
            "capture" => capture(case, directory),
            "count" => {
                assert!(traffic::INSTRUMENTED);
                counter(case, directory, "count")
            }
            "counter" => {
                assert!(!traffic::INSTRUMENTED);
                counter(case, directory, "counter")
            }
            _ => panic!("declared command only"),
        }
    };
    println!("{output}");
}
