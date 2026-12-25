macro_rules! metadata_only_type_rule {
    () => {
        fn template_hooks(&self) -> vize_linter_rule::rule::RuleHooks {
            vize_linter_rule::rule::RuleHooks::NONE
        }
    };
}

mod await_thenable;
mod no_array_delete;
mod no_base_to_string;
mod no_confusing_void_expression;
mod no_deprecated;
mod no_duplicate_type_constituents;
mod no_floating_promises;
mod no_for_in_array;
mod no_generated_empty_object_type;
mod no_implied_eval;
mod no_meaningless_void_operator;
mod no_misused_promises;
mod no_misused_spread;
mod no_mixed_enums;
mod no_reactivity_loss;
mod no_redundant_type_constituents;
mod no_unnecessary_boolean_literal_compare;
mod no_unnecessary_condition;
mod no_unnecessary_template_expression;
mod no_unnecessary_type_arguments;
mod no_unnecessary_type_assertion;
mod no_unnecessary_type_conversion;
mod no_unnecessary_type_parameters;
mod no_unsafe_argument;
mod no_unsafe_assignment;
mod no_unsafe_call;
mod no_unsafe_enum_assignment;
mod no_unsafe_enum_comparison;
mod no_unsafe_member_access;
mod no_unsafe_return;
mod no_unsafe_template_binding;
mod no_unsafe_unary_minus;
mod only_throw_error;
mod prefer_promise_reject_errors;
mod prefer_reduce_type_parameter;
mod prefer_return_this_type;
mod related_getter_setter_pairs;
mod require_await;
mod restrict_plus_operands;
mod restrict_template_expressions;
mod return_await;
mod unbound_method;
mod use_unknown_in_catch_callback_variable;

use vize_linter_rule::rule::RuleSink;

use await_thenable::AwaitThenable;
use no_array_delete::NoArrayDelete;
use no_base_to_string::NoBaseToString;
use no_confusing_void_expression::NoConfusingVoidExpression;
use no_deprecated::NoDeprecated;
use no_duplicate_type_constituents::NoDuplicateTypeConstituents;
pub use no_floating_promises::NoFloatingPromises;
use no_for_in_array::NoForInArray;
use no_generated_empty_object_type::NoGeneratedEmptyObjectType;
use no_implied_eval::NoImpliedEval;
use no_meaningless_void_operator::NoMeaninglessVoidOperator;
use no_misused_promises::NoMisusedPromises;
use no_misused_spread::NoMisusedSpread;
use no_mixed_enums::NoMixedEnums;
pub use no_reactivity_loss::NoReactivityLoss;
use no_redundant_type_constituents::NoRedundantTypeConstituents;
use no_unnecessary_boolean_literal_compare::NoUnnecessaryBooleanLiteralCompare;
use no_unnecessary_condition::NoUnnecessaryCondition;
use no_unnecessary_template_expression::NoUnnecessaryTemplateExpression;
use no_unnecessary_type_arguments::NoUnnecessaryTypeArguments;
use no_unnecessary_type_assertion::NoUnnecessaryTypeAssertion;
use no_unnecessary_type_conversion::NoUnnecessaryTypeConversion;
use no_unnecessary_type_parameters::NoUnnecessaryTypeParameters;
use no_unsafe_argument::NoUnsafeArgument;
use no_unsafe_assignment::NoUnsafeAssignment;
use no_unsafe_call::NoUnsafeCall;
use no_unsafe_enum_assignment::NoUnsafeEnumAssignment;
use no_unsafe_enum_comparison::NoUnsafeEnumComparison;
use no_unsafe_member_access::NoUnsafeMemberAccess;
use no_unsafe_return::NoUnsafeReturn;
pub use no_unsafe_template_binding::NoUnsafeTemplateBinding;
use no_unsafe_unary_minus::NoUnsafeUnaryMinus;
use only_throw_error::OnlyThrowError;
use prefer_promise_reject_errors::PreferPromiseRejectErrors;
use prefer_reduce_type_parameter::PreferReduceTypeParameter;
use prefer_return_this_type::PreferReturnThisType;
use related_getter_setter_pairs::RelatedGetterSetterPairs;
use require_await::RequireAwait;
use restrict_plus_operands::RestrictPlusOperands;
use restrict_template_expressions::RestrictTemplateExpressions;
use return_await::ReturnAwait;
use unbound_method::UnboundMethod;
use use_unknown_in_catch_callback_variable::UseUnknownInCatchCallbackVariable;

pub(crate) fn register(registry: &mut dyn RuleSink) {
    registry.register(Box::new(NoFloatingPromises));
    registry.register(Box::new(NoReactivityLoss));
    registry.register(Box::new(NoUnsafeTemplateBinding));
    registry.register(Box::new(AwaitThenable));
    registry.register(Box::new(NoArrayDelete));
    registry.register(Box::new(NoBaseToString));
    registry.register(Box::new(NoConfusingVoidExpression));
    registry.register(Box::new(NoDeprecated));
    registry.register(Box::new(NoDuplicateTypeConstituents));
    registry.register(Box::new(NoForInArray));
    registry.register(Box::new(NoGeneratedEmptyObjectType));
    registry.register(Box::new(NoImpliedEval));
    registry.register(Box::new(NoMeaninglessVoidOperator));
    registry.register(Box::new(NoMisusedPromises));
    registry.register(Box::new(NoMisusedSpread));
    registry.register(Box::new(NoMixedEnums));
    registry.register(Box::new(NoRedundantTypeConstituents));
    registry.register(Box::new(NoUnnecessaryBooleanLiteralCompare));
    registry.register(Box::new(NoUnnecessaryCondition));
    registry.register(Box::new(NoUnnecessaryTemplateExpression));
    registry.register(Box::new(NoUnnecessaryTypeArguments));
    registry.register(Box::new(NoUnnecessaryTypeAssertion));
    registry.register(Box::new(NoUnnecessaryTypeConversion));
    registry.register(Box::new(NoUnnecessaryTypeParameters));
    registry.register(Box::new(NoUnsafeArgument));
    registry.register(Box::new(NoUnsafeAssignment));
    registry.register(Box::new(NoUnsafeCall));
    registry.register(Box::new(NoUnsafeEnumAssignment));
    registry.register(Box::new(NoUnsafeEnumComparison));
    registry.register(Box::new(NoUnsafeMemberAccess));
    registry.register(Box::new(NoUnsafeReturn));
    registry.register(Box::new(NoUnsafeUnaryMinus));
    registry.register(Box::new(OnlyThrowError));
    registry.register(Box::new(PreferPromiseRejectErrors));
    registry.register(Box::new(PreferReduceTypeParameter));
    registry.register(Box::new(PreferReturnThisType));
    registry.register(Box::new(RelatedGetterSetterPairs));
    registry.register(Box::new(RequireAwait));
    registry.register(Box::new(RestrictPlusOperands));
    registry.register(Box::new(RestrictTemplateExpressions));
    registry.register(Box::new(ReturnAwait));
    registry.register(Box::new(UnboundMethod));
    registry.register(Box::new(UseUnknownInCatchCallbackVariable));
}

#[cfg(test)]
mod tests {
    use super::register;
    use vize_linter::RuleRegistry;
    use vize_linter_rule::rule::RuleHooks;

    #[test]
    fn preset_entries_have_no_legacy_template_callbacks() {
        let mut registry = RuleRegistry::new();
        register(&mut registry);
        assert!(
            registry
                .rules()
                .iter()
                .all(|rule| rule.template_hooks() == RuleHooks::NONE)
        );
    }
}
