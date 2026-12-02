//! Probe names are supplied by the owning frontend's original binding analysis.
use super::super::{
    EmitError, UnsupportedReason,
    helper::Helper,
    run::imports::{DomHelperAlias, SUPPORTED_HELPERS, SlotProbeAliases},
};
use super::Buf;
use vize_l0::String;

pub(super) struct ProbeHelpers {
    is_slot: String,
    is_vnode: String,
    used: bool,
}

impl Buf {
    pub(in crate::targets::dom::artifact) fn set_helper_aliases(
        &mut self,
        aliases: &[DomHelperAlias<'_>],
    ) -> Result<(), EmitError> {
        for alias in aliases {
            let Some(helper) = SUPPORTED_HELPERS
                .into_iter()
                .find(|helper| helper.name() == alias.export)
            else {
                return Err(EmitError::unsupported(
                    UnsupportedReason::RenderExpressionContract,
                ));
            };
            self.helper_aliases
                .push((helper, String::from(alias.alias)));
        }
        Ok(())
    }

    #[inline(always)]
    pub(in crate::targets::dom::artifact) fn push_helper(&mut self, helper: Helper) {
        if self.helper_aliases.is_empty() && !matches!(helper, Helper::IsVNode) {
            self.code.push_str(helper.alias());
        } else {
            let alias = String::from(self.actual_alias(helper));
            self.code.push_str(alias.as_str());
        }
    }
    pub(in crate::targets::dom::artifact) fn set_slot_probe_aliases(
        &mut self,
        aliases: SlotProbeAliases<'_>,
    ) {
        self.slot_probe = Some(ProbeHelpers {
            is_slot: String::from(aliases.is_slot),
            is_vnode: String::from(aliases.is_vnode),
            used: false,
        });
    }

    pub(in crate::targets::dom::artifact) fn slot_probe_alias(&mut self) -> String {
        let aliases = self.slot_probe.get_or_insert_with(|| ProbeHelpers {
            is_slot: String::from("_isSlot"),
            is_vnode: String::from("_isVNode"),
            used: false,
        });
        aliases.used = true;
        let alias = aliases.is_slot.clone();
        self.use_helper(Helper::IsVNode);
        alias
    }

    pub(super) fn actual_alias(&self, helper: Helper) -> &str {
        if let Some((_, alias)) = self
            .helper_aliases
            .iter()
            .find(|(candidate, _)| candidate.bit() == helper.bit())
        {
            return alias.as_str();
        }
        match helper {
            Helper::IsVNode => self
                .slot_probe
                .as_ref()
                .map_or(helper.alias(), |aliases| aliases.is_vnode.as_str()),
            _ => helper.alias(),
        }
    }

    pub(super) fn slot_probe_declaration(&self, out: &mut String) {
        let Some(aliases) = self.slot_probe.as_ref().filter(|aliases| aliases.used) else {
            return;
        };
        // One complete line survives authored-module preamble deduplication.
        // Object deliberately resolves in the original module's lexical scope.
        out.push_str("function ");
        out.push_str(&aliases.is_slot);
        out.push_str("(s) { return typeof s === \"function\" || Object.prototype.toString.call(s) === \"[object Object]\" && !");
        out.push_str(self.actual_alias(Helper::IsVNode));
        out.push_str("(s); }\n");
    }
}
