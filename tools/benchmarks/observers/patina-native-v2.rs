//! V2 distinguishes actual bare-template and original-SFC rule capabilities.
//! Complete packets, latency and instrumented heap run in separate processes.

use serde_json::{Value, json};
use std::hash::{Hash, Hasher};
use std::{
    fs::File,
    hint::black_box,
    io::{self, BufRead, Write},
    time::Instant,
};
use vize_l0::{Allocator, config::ConfigLintRuleOptions};
use vize_patina::native::template::{
    NativeTemplateAttributeProfile, NativeTemplateOwnerProfile, NativeTemplateTextProfile,
};
use vize_patina::{HelpLevel, JsxLang, LintPreset, LintResult, Linter, Locale};

#[cfg(patina_observer_heap)]
#[global_allocator]
static HEAP: vize_l0::profiler::ProfilingAllocator<std::alloc::System> =
    vize_l0::profiler::ProfilingAllocator::from_allocator(std::alloc::System);

const OLD_NATIVE: &[&str] = &[
    "a11y/form-control-has-label",
    "a11y/no-access-key",
    "a11y/no-autofocus",
    "a11y/placeholder-label-option",
    "html/deprecated-attr",
    "vapor/no-inline-template",
    "vue/component-file-name-casing",
    "vue/no-deprecated-html-element-is",
    "vue/no-deprecated-inline-template",
    "vue/no-deprecated-slot-attribute",
    "vue/no-deprecated-slot-scope-attribute",
    "vue/no-deprecated-v-on-native-modifier",
    "vue/no-deprecated-v-on-number-modifiers",
    "vue/no-inline-style",
    "vue/valid-v-on",
];
const BARE_NATIVE: &[&str] = &[
    "a11y/form-control-has-label",
    "a11y/no-access-key",
    "a11y/no-autofocus",
    "a11y/placeholder-label-option",
    "html/deprecated-attr",
    "vapor/no-inline-template",
    "vue/component-file-name-casing",
    "vue/no-deprecated-html-element-is",
    "vue/no-deprecated-inline-template",
    "vue/no-deprecated-v-on-native-modifier",
    "vue/no-deprecated-v-on-number-modifiers",
    "vue/no-inline-style",
    "vue/valid-v-on",
];
const SFC_SLOTS: &[&str] = &[
    "vue/no-deprecated-slot-attribute",
    "vue/no-deprecated-slot-scope-attribute",
];
const PAIR: &[&str] = &["html/deprecated-attr", "vue/no-inline-style"];
const CONFIGURED: &[&str] = &[
    "vue/no-restricted-html-elements",
    "vue/no-restricted-static-attribute",
];
const OPTIONS: &str = r#"{
  "vue/no-restricted-static-attribute": ["legacy", "data-old", "other:legacy"],
  "vue/no-restricted-html-elements": ["div",
    {"element": ["span", "input"], "message": "Use a supported element."},
    {"element": "div", "message": "Never reached."},
    {"element": "section", "message": ""}]
}"#;

struct Case {
    source: String,
    filename: String,
}

fn linter(family: &str) -> Result<Linter, String> {
    let names = match family {
        "default" => {
            return Ok(Linter::new()
                .with_locale(Locale::En)
                .with_help_level(HelpLevel::Full));
        }
        "old-native" => OLD_NATIVE,
        "old-bare" => BARE_NATIVE,
        "sfc-slots" => SFC_SLOTS,
        "attribute-pair" => PAIR,
        "configured" => CONFIGURED,
        _ => return Err(format!("unknown registry family: {family}")),
    };
    let selected = Linter::with_preset(LintPreset::Incremental)
        .with_enabled_rules(Some(names.iter().map(|name| (*name).into()).collect()));
    let selected = if family == "configured" {
        let options: ConfigLintRuleOptions =
            serde_json::from_str(OPTIONS).map_err(|e| e.to_string())?;
        selected.with_config_rule_options(&options)
    } else {
        selected
    };
    Ok(selected
        .with_locale(Locale::En)
        .with_help_level(HelpLevel::Full))
}

fn actual_callbacks(linter: &Linter) -> Vec<Value> {
    linter.rules().iter().filter(|rule| linter.is_rule_enabled(rule.meta().name)).map(|rule| {
        let native = rule.as_native_template_rule();
        let sfc = rule.as_native_sfc_template_rule();
        json!({
            "name": rule.meta().name,
            "default_severity": format!("{:?}", rule.meta().default_severity),
            "native": native.is_some(),
            "attribute_profile": native.map(|callback| format!("{:?}", callback.attribute_profile())),
            "owner_profile": native.map(|callback| format!("{:?}", callback.owner_profile())),
            "sfc_template_native": sfc.is_some(),
            "sfc_attribute_profile": sfc.map(|callback| format!("{:?}", callback.attribute_profile())),
            "sfc_text_profile": sfc.map(|callback| format!("{:?}", callback.text_profile())),
        })
    }).collect()
}

// The sample process records the same actual-instance properties without
// allocating the audit's variable-sized JSON array into its RSS high-water.
fn callback_digest(linter: &Linter) -> String {
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    for rule in linter
        .rules()
        .iter()
        .filter(|rule| linter.is_rule_enabled(rule.meta().name))
    {
        rule.meta().name.hash(&mut hash);
        match rule.meta().default_severity {
            vize_patina::Severity::Error => 0u8,
            vize_patina::Severity::Warning => 1u8,
        }
        .hash(&mut hash);
        let native = rule.as_native_template_rule();
        native.is_some().hash(&mut hash);
        if let Some(native) = native {
            match native.attribute_profile() {
                NativeTemplateAttributeProfile::StaticOnly => 0u8,
                NativeTemplateAttributeProfile::Bindings => 1u8,
                NativeTemplateAttributeProfile::Events => 2u8,
            }
            .hash(&mut hash);
            match native.owner_profile() {
                NativeTemplateOwnerProfile::Strict => 0u8,
                NativeTemplateOwnerProfile::ClosedSelect => 1u8,
                NativeTemplateOwnerProfile::ClosedSelectAndTextarea => 2u8,
            }
            .hash(&mut hash);
        }
        let sfc = rule.as_native_sfc_template_rule();
        sfc.is_some().hash(&mut hash);
        if let Some(sfc) = sfc {
            match sfc.attribute_profile() {
                NativeTemplateAttributeProfile::StaticOnly => 0u8,
                NativeTemplateAttributeProfile::Bindings => 1u8,
                NativeTemplateAttributeProfile::Events => 2u8,
            }
            .hash(&mut hash);
            match sfc.text_profile() {
                NativeTemplateTextProfile::WhitespaceOnly => 0u8,
                NativeTemplateTextProfile::LiteralText => 1u8,
            }
            .hash(&mut hash);
        }
    }
    hash.finish().to_string()
}

fn read_cases(path: &str) -> Result<Vec<Case>, String> {
    let input = File::open(path).map_err(|e| e.to_string())?;
    let mut cases = Vec::new();
    for line in io::BufReader::new(input).lines() {
        let value: Value =
            serde_json::from_str(&line.map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        let field = |name| {
            value
                .get(name)
                .and_then(Value::as_str)
                .map(str::to_owned)
                .ok_or_else(|| format!("missing input {name}"))
        };
        cases.push(Case {
            source: field("source")?,
            filename: field("filename")?,
        });
    }
    if cases.is_empty() {
        return Err("empty input inventory".into());
    }
    Ok(cases)
}

fn lint(
    linter: &Linter,
    case: &Case,
    route: &str,
    arena: &Allocator,
) -> Result<LintResult, String> {
    let source = black_box(case.source.as_str());
    let filename = black_box(case.filename.as_str());
    match route {
        "template" => Ok(linter.lint_template(source, filename)),
        "sfc" => Ok(linter.lint_sfc(source, filename)),
        "jsx" => Ok(linter.lint_jsx(source, filename, JsxLang::Tsx)),
        "tsrx" => Ok(linter.lint_tsrx(source, filename)),
        "native" => linter
            .lint_native_template(source, filename)
            .map_err(|e| format!("{e:?}")),
        "native-reused" => linter
            .lint_native_template_with_allocator(arena, source, filename)
            .map_err(|e| format!("{e:?}")),
        "native-sfc" => linter
            .lint_native_sfc(source, filename)
            .map_err(|e| format!("{e:?}")),
        "native-sfc-reused" => linter
            .lint_native_sfc_with_allocator(arena, source, filename)
            .map_err(|e| format!("{e:?}")),
        _ => Err(format!("unknown lint route: {route}")),
    }
}

fn identity() -> Value {
    json!({
        "schema": "vize.patina.native-observer.v2",
        "source": env!("PATINA_OBSERVER_SOURCE_SHA"),
        "driver_sha256": env!("PATINA_OBSERVER_DRIVER_SHA256"),
        "process_id": std::process::id(),
        "heap_instrumented": cfg!(patina_observer_heap),
        "allocator": "std::alloc::System",
        "locale": "en", "help": "full",
    })
}

fn emit(value: &Value) -> Result<(), String> {
    writeln!(io::stdout().lock(), "{value}").map_err(|e| e.to_string())
}

fn run() -> Result<(), String> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args.len() == 1 && args.first().is_some_and(|arg| arg == "identity") {
        return emit(&identity());
    }
    let [mode, family, route, input] = args.as_slice() else {
        return Err("expected mode family route inputs.jsonl".into());
    };
    let cases = read_cases(input)?;
    if mode == "audit" {
        let configured = linter(family)?;
        let mut info = identity();
        info["callbacks"] = json!(actual_callbacks(&configured));
        info["callback_digest"] = json!(callback_digest(&configured));
        return emit(&info);
    }
    if mode == "refusal" {
        let configured = linter(family)?;
        let arena = Allocator::new();
        let refused = lint(&configured, &cases[0], route, &arena)
            .err()
            .ok_or("expected a native capability refusal")?;
        return emit(&json!({
            "identity": identity(), "refusal": refused,
            "family": family, "route": route, "files_read": cases.len(), "files_attempted": 1,
        }));
    }
    if mode == "packet" {
        let configured = linter(family)?;
        let mut arena = Allocator::new();
        let mut output = io::BufWriter::new(io::stdout().lock());
        for case in &cases {
            let result = lint(&configured, case, route, &arena)?;
            // Derived Debug includes counts, every diagnostic, help, labels and fix.
            writeln!(
                output,
                "{}",
                json!({
                    "packet": format!("{result:?}"), "errors": result.error_count,
                    "warnings": result.warning_count, "findings": result.diagnostics.len(),
                })
            )
            .map_err(|e| e.to_string())?;
            drop(result);
            if matches!(route.as_str(), "native-reused" | "native-sfc-reused") {
                arena.reset();
            }
        }
        return output.flush().map_err(|e| e.to_string());
    }
    let heap = mode.starts_with("heap-");
    let cold = matches!(mode.as_str(), "cold" | "heap-cold");
    if !matches!(mode.as_str(), "cold" | "warm" | "heap-cold" | "heap-warm") {
        return Err(format!("unknown observation mode: {mode}"));
    }
    if heap != cfg!(patina_observer_heap) {
        return Err("wrong observer instrumentation".into());
    }
    if cold && cases.len() != 1 {
        return Err("cold input must contain exactly one file".into());
    }

    // Warm setup is excluded. Cold includes constructing the actual linter.
    let prepared = (!cold).then(|| linter(family)).transpose()?;
    let mut arena = Allocator::new();
    if let Some(configured) = &prepared {
        black_box(lint(configured, &cases[0], route, &arena)?);
        if matches!(route.as_str(), "native-reused" | "native-sfc-reused") {
            arena.reset();
        }
    }
    #[cfg(patina_observer_heap)]
    {
        vize_l0::profiler::reset_allocation_counters();
        vize_l0::profiler::set_allocation_tracking_enabled(true);
    }
    let start = Instant::now();
    let configured = match prepared {
        Some(configured) => configured,
        None => linter(family)?,
    };
    let (mut errors, mut warnings, mut findings) = (0usize, 0usize, 0usize);
    for case in &cases {
        let result = lint(&configured, case, route, &arena)?;
        errors += result.error_count;
        warnings += result.warning_count;
        findings += result.diagnostics.len();
        black_box(&result);
        drop(result);
        if matches!(route.as_str(), "native-reused" | "native-sfc-reused") {
            arena.reset();
        }
    }
    let elapsed = start.elapsed().as_nanos();
    #[cfg(patina_observer_heap)]
    vize_l0::profiler::set_allocation_tracking_enabled(false);
    #[cfg(patina_observer_heap)]
    let counters = Some(format!("{:?}", vize_l0::profiler::allocation_snapshot()));
    #[cfg(not(patina_observer_heap))]
    let counters: Option<String> = None;
    emit(&json!({
        "identity": identity(), "family": family, "route": route, "mode": mode,
        "files": cases.len(), "errors": errors, "warnings": warnings, "findings": findings,
        "elapsed_ns": elapsed.to_string(), "heap": counters, "callback_digest": callback_digest(&configured),
        "native_successes": if route.starts_with("native") { cases.len() } else { 0 },
        "compatibility_calls": if route.starts_with("native") { 0 } else { cases.len() },
        "warmup_files": usize::from(!cold),
        "arena": if matches!(route.as_str(), "native-reused" | "native-sfc-reused") { "reused-and-reset-after-owned-result-drop" } else { "fresh-per-lint-entry" },
    }))
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{}", json!({"identity": identity(), "error": error}));
        std::process::exit(1);
    }
}
