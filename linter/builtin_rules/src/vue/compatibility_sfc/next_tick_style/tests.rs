use super::{NextTickPreference, NextTickStyle};
use vize_linter::Linter;
use vize_linter::RuleRegistry;
use vize_linter_rule::rule::Rule;

const CALLBACK: NextTickStyle = NextTickStyle {
    style: NextTickPreference::Callback,
};

/// Source text of every reported range, in source order.
fn reported(source: &str) -> Vec<&str> {
    reported_by(Box::new(NextTickStyle::default()), source)
}

fn reported_by(rule: Box<dyn Rule>, source: &str) -> Vec<&str> {
    let mut registry = RuleRegistry::new();
    registry.register(rule);
    let mut diagnostics = Linter::with_registry(registry)
        .lint_sfc(source, "Component.vue")
        .diagnostics;
    diagnostics.sort_by_key(|diagnostic| diagnostic.start);
    diagnostics
        .iter()
        .filter_map(|diagnostic| source.get(diagnostic.start as usize..diagnostic.end as usize))
        .collect()
}

/// One-based line of every reported range, in source order.
fn reported_lines(source: &str) -> Vec<usize> {
    let mut registry = RuleRegistry::new();
    registry.register(Box::new(NextTickStyle::default()));
    let mut starts = Linter::with_registry(registry)
        .lint_sfc(source, "Component.vue")
        .diagnostics
        .iter()
        .map(|diagnostic| diagnostic.start as usize)
        .collect::<Vec<_>>();
    starts.sort_unstable();
    starts
        .into_iter()
        .map(|start| source.get(..start).unwrap().matches('\n').count() + 1)
        .collect()
}

#[test]
fn reports_the_next_tick_identifier_like_eslint_plugin_vue() {
    let source = "<script>
import Vue, { nextTick as tick } from 'vue'
export default {
  mounted() {
    const vm = this
    this.$nextTick(() => this.measure())
    vm.$nextTick(this.measure)
    Vue.nextTick(this.measure)
    tick(() => undefined)
  },
}
</script><template />";
    assert_eq!(
        reported(source),
        ["$nextTick", "$nextTick", "nextTick", "tick"]
    );
}

#[test]
fn other_receivers_and_consumed_promises_stay_quiet() {
    let source = "<script>
export default {
  async mounted() {
    this.$refs.child.$nextTick(() => undefined)
    other.$nextTick(() => undefined)
    await this.$nextTick()
    this.$nextTick().then(() => undefined)
    this.$nextTick()?.then(() => undefined)
  },
}
</script><template />";
    assert_eq!(reported(source), Vec::<&str>::new());
}

#[test]
fn only_a_const_this_alias_in_scope_is_a_receiver() {
    let source = "<script>
export default {
  methods: {
    first() {
      const that = this
      that.$nextTick(() => undefined)
    },
    second() {
      var that = this
      setTimeout(function () {
        that.$nextTick(() => undefined)
      })
    },
    third() {
      let self = this
      self.$nextTick(() => undefined)
      const vm = this
      ;[1].forEach((vm) => vm.$nextTick(() => undefined))
    },
  },
}
</script><template />";
    assert_eq!(reported(source), ["$nextTick"]);
}

#[test]
fn an_await_or_a_then_access_on_the_value_consumes_the_promise() {
    let source = r"<script>
export default {
  async mounted() {
    ;(this.$nextTick()).then(done)
    await /* c */ this.$nextTick()
    this.$nextTick() /* c */ .then(done)
    this.$nextTick()?.then(done)
    this.$nextTick().th\u0065n(done)
    this.$nextTick()[then](done)
    helper.await(this.$nextTick())
    this.$nextTick().thenable
    this.$nextTick()['then'](done)
    await this.$nextTick?.()
  },
}
</script><template />";
    assert_eq!(
        reported_lines(source),
        [9, 10, 11],
        "an `await` or a `then` access on the call's value consumes it"
    );
}

#[test]
fn typescript_wrappers_around_the_callee_are_looked_through() {
    let source = "<script lang=\"ts\">
import { nextTick } from 'vue'
export default {
  mounted() {
    ;(nextTick as any)(() => undefined)
    ;(this.$nextTick as any)(() => undefined)
    ;(nextTick)(() => undefined)
    nextTick!(() => undefined)
  },
}
</script><template />";
    assert_eq!(reported_lines(source), [5, 6, 7, 8]);
}

#[test]
fn typescript_wrappers_and_optional_calls_pass_the_promise_on() {
    let source = "<script lang=\"ts\">
import { nextTick } from 'vue'
export default {
  async mounted() {
    await (nextTick() as Promise<void>)
    ;(nextTick() satisfies Promise<void>).then(done)
    nextTick()!.then(done)
    await nextTick?.()
    ;(nextTick?.()).then(done)
    nextTick() as Promise<void>
  },
}
</script><template />";
    assert_eq!(reported_lines(source), [10]);
}

#[test]
fn a_local_binding_that_shadows_the_import_is_not_next_tick() {
    let source = "<script>
import { nextTick as tick } from 'vue'
import * as V from 'vue'
export default {
  mounted() {
    function run(tick) { tick() }
    { const tick = other; tick() }
    ;((V) => V.nextTick(() => undefined))(other)
    tick(() => undefined)
    V.nextTick(() => undefined)
  },
}
</script><template />";
    assert_eq!(reported_lines(source), [9, 10]);
}

/// Both calls reach the import when the code runs. eslint-plugin-vue reports
/// neither: its scope managers let a type hide a value, and let a parameter
/// default see what the function body declares.
#[test]
fn a_type_only_name_and_a_body_declaration_leave_the_import_in_reach() {
    let source = "<script lang=\"ts\">
import { nextTick as tick } from 'vue'
export default {
  mounted() {
    type tick = string
    tick(() => undefined)
    function later(first = tick()) { var tick = first }
  },
}
</script><template />";
    assert_eq!(reported_lines(source), [6, 7]);
}

#[test]
fn a_this_alias_is_resolved_after_a_function_type_annotation() {
    let source = "<script lang=\"ts\">
export default {
  mounted() {
    const done: () => void = this.done
    const vm = this
    vm.$nextTick(done)
    ;[1].forEach((vm) => vm.$nextTick(done))
  },
}
</script><template />";
    assert_eq!(reported_lines(source), [6]);
}

#[test]
fn callback_style_reports_every_call_without_exactly_one_argument() {
    let source = "<script>
import Vue, { nextTick as tick } from 'vue'
export default {
  mounted() {
    const vm = this
    this.$nextTick(() => this.measure())
    vm.$nextTick(this.measure)
    Vue.nextTick(this.measure)
    tick(() => undefined)
    this.$nextTick()
    vm.$nextTick(this.measure, this)
    Vue.nextTick()
    tick()
  },
}
</script><template />";
    assert_eq!(
        reported_by(Box::new(CALLBACK), source),
        ["$nextTick", "$nextTick", "nextTick", "tick"]
    );
}

#[test]
fn callback_style_reports_a_consumed_promise_even_with_a_callback() {
    let source = "<script>
export default {
  async mounted() {
    await this.$nextTick(() => undefined)
    await (this.$nextTick(() => undefined))
    this.$nextTick(() => undefined).then(() => undefined)
    this.$nextTick(() => undefined)?.then(() => undefined)
    this.$nextTick(() => undefined).thenable
    this.$nextTick(() => undefined).catch(() => undefined)
    this.$nextTick(() => undefined)[then](() => undefined)
    this.$nextTick(() => undefined)['then'](() => undefined)
    other.$nextTick()
  },
}
</script><template />";
    assert_eq!(
        reported_by(Box::new(CALLBACK), source),
        [
            "$nextTick",
            "$nextTick",
            "$nextTick",
            "$nextTick",
            "$nextTick"
        ]
    );
}

#[test]
fn each_style_names_its_own_preference() {
    let source = "<script>
export default {
  async mounted() {
    this.$nextTick(() => undefined)
    await this.$nextTick()
  },
}
</script><template />";
    for (rule, message) in [
        (
            Box::new(NextTickStyle::default()) as Box<dyn Rule>,
            "Use the Promise returned by `nextTick`",
        ),
        (Box::new(CALLBACK), "Pass a callback function to `nextTick`"),
    ] {
        let mut registry = RuleRegistry::new();
        registry.register(rule);
        let diagnostics = Linter::with_registry(registry)
            .lint_sfc(source, "Component.vue")
            .diagnostics;
        let messages = diagnostics
            .iter()
            .map(|diagnostic| diagnostic.message.as_str())
            .collect::<Vec<_>>();
        assert_eq!(messages, [message]);
        assert!(
            diagnostics
                .iter()
                .all(|diagnostic| diagnostic.fix.is_none())
        );
    }
}
