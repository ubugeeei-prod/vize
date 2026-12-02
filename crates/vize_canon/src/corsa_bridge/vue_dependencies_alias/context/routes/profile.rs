//! Same probe for baseline and candidate; no native backend is started.

use super::RouteDiscovery;
use std::path::{Path, PathBuf};
use std::time::Instant;
use vize_carton::{FxHashMap, FxHashSet, cstr};

#[test]
#[ignore = "manual source-bound route-discovery performance control"]
fn profile_route_discovery() {
    assert_eq!(std::env::consts::OS, "linux");
    let root = PathBuf::from(std::env::var("VIZE_ROUTE_PROFILE_FIXTURE").unwrap());
    assert!(root.is_absolute());
    prepare(&root);
    if std::env::var("VIZE_ROUTE_PROFILE_PREPARE_ONLY").as_deref() == Ok("1") {
        return;
    }
    let workload = std::env::var("VIZE_ROUTE_PROFILE_WORKLOAD").unwrap();
    let calls = match workload.as_str() {
        "runtime" => (0..64)
            .map(|index| (importer(&root, index), cstr!("vue")))
            .collect::<Vec<_>>(),
        "seed" => vec![(importer(&root, 0), cstr!("seed"))],
        "oversized" => vec![(importer(&root, 0), cstr!("oversized"))],
        "unique" => (0..128)
            .map(|index| (importer(&root, index), cstr!("unique-{index}")))
            .collect(),
        "repeat" => (0..64)
            .map(|index| (importer(&root, index), cstr!("repeat")))
            .collect(),
        "cap_miss" => (0..160)
            .map(|index| (importer(&root, index), cstr!("cap-{index}")))
            .collect(),
        _ => panic!("unknown source-bound workload"),
    };
    let started = Instant::now();
    let settings =
        crate::batch::virtual_project::package_resolution::PackageResolutionSettings::default();
    let mut resolver = crate::PackageRouteResolver::default();
    let validation = resolver.validation_scope();
    let (mut routes, mut reachability) = (FxHashMap::default(), FxHashMap::default());
    let (mut bindings, mut inputs) = (Vec::new(), FxHashSet::default());
    let answers = {
        let mut discovery = RouteDiscovery::new(
            &settings,
            &mut resolver,
            &mut routes,
            &mut reachability,
            &mut bindings,
            &mut inputs,
            &[],
        );
        calls
            .iter()
            .map(|(path, specifier)| {
                discovery.resolve(path, specifier, crate::PackageResolutionMode::Import)
            })
            .collect::<Vec<_>>()
    };
    // Discovery destruction, including retained syntax facts, is inside the scope.
    drop(validation);
    let elapsed = cstr!("{}", started.elapsed().as_nanos());
    let metrics = resolver.metrics();
    match workload.as_str() {
        "runtime" => {
            assert!(answers.iter().all(|answer| !answer));
            assert_eq!(metrics.reachability_checks, 0);
        }
        "seed" => {
            assert_eq!(answers, [true]);
            assert_eq!(metrics.reachability_checks, 1);
            assert_eq!(metrics.last_reachability_parses, 0);
        }
        "oversized" => {
            assert_eq!(answers, [false]);
            assert_eq!(metrics.reachability_budget_exceeded, 1);
            assert_eq!(metrics.last_reachability_parses, 0);
        }
        "unique" => {
            assert!(answers.iter().all(|answer| !answer));
            assert_eq!(metrics.reachability_checks, 128);
            assert_eq!(metrics.last_reachability_parses, 1);
        }
        "repeat" => {
            assert!(answers.iter().all(|answer| !answer));
            assert_eq!(metrics.reachability_checks, 64);
            assert_eq!(metrics.last_reachability_parses, 32);
        }
        "cap_miss" => {
            assert!(answers.iter().all(|answer| !answer));
            assert_eq!(metrics.reachability_checks, 160);
            assert_eq!(metrics.last_reachability_parses, 1);
        }
        _ => unreachable!(),
    }

    let mut routes = routes.into_iter().collect::<Vec<_>>();
    routes.sort_by(|left, right| left.0.cmp(&right.0));
    let mut reachability = reachability
        .into_iter()
        .map(|(key, value)| (cstr!("{key:?}"), value))
        .collect::<Vec<_>>();
    reachability.sort_by(|left, right| left.0.cmp(&right.0));
    let mut inputs = inputs.into_iter().collect::<Vec<_>>();
    inputs.sort();
    let packet = cstr!(
        "answers={answers:?}\nroutes={routes:?}\nreachability={reachability:?}\nbindings={bindings:?}\ninputs={inputs:?}\nmetrics={:?}",
        resolver.metrics()
    );
    let status = std::fs::read_to_string("/proc/self/status").unwrap();
    let hwm = status
        .lines()
        .find_map(|line| line.strip_prefix("VmHWM:"))
        .and_then(|line| line.split_whitespace().next())
        .unwrap()
        .parse::<u64>()
        .unwrap();
    assert!(hwm > 0);
    let result = serde_json::json!({"schema":"vize.route-discovery-profile.v1","workload":workload,"elapsedNs":elapsed.as_str(),"processHwmKiB":hwm,"packet":packet.as_str(),"scope":"actual RouteDiscovery constructor, calls and destruction; resolver validation scope; no native backend; packet formatting and shared resolver destruction excluded; whole-process kernel RSS high-water includes fixture verification and packet formatting"});
    let output = std::env::var("VIZE_ROUTE_PROFILE_OUTPUT").unwrap();
    let file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(output)
        .unwrap();
    serde_json::to_writer(file, &result).unwrap();
}

fn importer(root: &Path, index: usize) -> PathBuf {
    root.join("src").join(cstr!("Importer{index}.ts").as_str())
}
fn prepare(root: &Path) {
    write(
        &root.join("package.json"),
        "{\"name\":\"profile-fixture\",\"type\":\"module\"}\n",
    );
    write(&root.join("tsconfig.json"), "{}\n");
    for index in 0..160 {
        write(&importer(root, index), "export {};\n");
    }
    package(
        root,
        "seed",
        "{\"name\":\"seed\",\"exports\":{\".\":\"./Leaf.vue\"}}",
    );
    write(&root.join("node_modules/seed/Leaf.vue"), "<template />\n");
    package(
        root,
        "oversized",
        "{\"name\":\"oversized\",\"types\":\"./index.d.ts\"}",
    );
    write(
        &root.join("node_modules/oversized/index.d.ts"),
        &"x".repeat(129 * 1024),
    );
    package(
        root,
        "repeat",
        "{\"name\":\"repeat\",\"types\":\"./index.d.ts\"}",
    );
    for index in 0..32 {
        let name = if index == 0 {
            cstr!("index.d.ts")
        } else {
            cstr!("part{index}.d.ts")
        };
        let next = if index < 31 {
            cstr!("export * from './part{}';\n", index + 1)
        } else {
            cstr!("")
        };
        let mut source = cstr!("{next}export interface Value{index} {{\n");
        for field in 0..96 {
            source.push_str(&cstr!("field{field}: string;\n"));
        }
        source.push_str("}\n");
        write(
            &root.join("node_modules/repeat").join(name.as_str()),
            &source,
        );
    }
    let padding = "x".repeat(64 * 1024);
    for index in 0..160 {
        let name = cstr!("cap-{index}");
        package(
            root,
            &name,
            &cstr!("{{\"name\":\"{name}\",\"types\":\"./index.d.ts\"}}"),
        );
        write(
            &root
                .join("node_modules")
                .join(name.as_str())
                .join("index.d.ts"),
            &cstr!("/*{padding}*/ export interface Value{index} {{value: string}}\n"),
        );
    }
    for index in 0..128 {
        let name = cstr!("unique-{index}");
        package(
            root,
            &name,
            &cstr!("{{\"name\":\"{name}\",\"types\":\"./index.d.ts\"}}"),
        );
        write(
            &root
                .join("node_modules")
                .join(name.as_str())
                .join("index.d.ts"),
            &cstr!("export interface Value{index} {{value: string}}\n"),
        );
    }
}
fn package(root: &Path, name: &str, manifest: &str) {
    write(
        &root.join("node_modules").join(name).join("package.json"),
        manifest,
    );
}
fn write(path: &Path, expected: &str) {
    match std::fs::read_to_string(path) {
        Ok(actual) => {
            assert_eq!(actual, expected);
            return;
        }
        Err(error) => {
            assert_eq!(error.kind(), std::io::ErrorKind::NotFound);
            assert_eq!(
                std::env::var("VIZE_ROUTE_PROFILE_PREPARE_ONLY").as_deref(),
                Ok("1")
            );
        }
    }
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, expected).unwrap();
}
