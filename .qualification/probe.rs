use std::{hint::black_box, path::{Path, PathBuf}, time::Instant};

pub mod config {
    pub use vize_carton::config::ProjectModel;
}

struct AdmissionOptions {
    type_checker: vize_carton::config::TypeCheckerConfig,
}

struct AdmissionConfiguration {
    config: AdmissionOptions,
}

// Exact product function bodies, the selected admission expression, and the
// normal CLI allocator preamble are inserted by prepare.ts. Full functions
// change visibility only; the expression's small carrier/import adaptation is
// recorded separately in sources.json.
// SOURCE_FUNCTIONS
// SOURCE_ALLOCATOR

fn measure<T: std::fmt::Debug>(run: impl Fn() -> T, iterations: usize) {
    let packet = format!("{:?}", run());
    let start = Instant::now();
    for _ in 0..iterations {
        black_box(run());
    }
    let nanos = start.elapsed().as_nanos();
    println!(
        "{}",
        serde_json::json!({"packet":packet,"iterations":iterations,"nanos":nanos})
    );
}

fn main() {
    // Match the existing ordinary CLI's allocator exit policy.
    unsafe { mi_option_set_default(DESTROY_ON_EXIT, 2) };
    let args = std::env::args().collect::<Vec<_>>();
    assert_eq!(args.len(), 5);
    let path = Path::new(&args[2]);
    let root = Path::new(&args[3]);
    let iterations: usize = args[4].parse().unwrap();
    assert!(iterations > 0);
    let configured = if args[1].ends_with("-none") {
        None
    } else if args[1].ends_with("-absolute") {
        Some(root.join("tsconfig.app.json").to_string_lossy().into_owned().into())
    } else {
        Some("tsconfig.app.json".into())
    };
    let checker = vize_carton::config::TypeCheckerConfig {
        tsconfig: configured,
        ..Default::default()
    };
    let loaded = AdmissionConfiguration { config: AdmissionOptions { type_checker: checker.clone() } };
    match args[1].as_str() {
        "command" => measure(|| find_nearest_tsconfig_path(path), iterations),
        "bounded" => measure(|| find_nearest_tsconfig_path_within(path, root), iterations),
        "session" => measure(|| project_tsconfig(path, root), iterations),
        "directory" => measure(|| project_config_path(path), iterations),
        "constructor-relative" | "constructor-absolute" => measure(
            || config::ProjectModel::new(black_box(Some(root)), black_box(Some(path)), black_box(&checker)),
            iterations,
        ),
        "constructor-unrooted" => measure(
            || config::ProjectModel::new(black_box(None), black_box(None), black_box(&checker)),
            iterations,
        ),
        "admission-relative" | "admission-absolute" | "admission-none" => measure(
            || admission_config_path(black_box(path), black_box(&loaded)),
            iterations,
        ),
        _ => panic!("unknown operation"),
    }
}
