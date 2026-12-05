// Current expectations for the frozen n8n CLI envelopes. The fixtures keep their recorded bytes.
import assert from "node:assert/strict";
import { asArray, asNumber, asRecord } from "../../../tools/support/json-value.ts";
import { currentRuleDocumentationPacket } from "./current-rule-documentation.ts";

// These rules now report the independent provider's own range: the start tag's name instead of
// the whole element, and the overwritten children instead of their parent's start tag.
const providerRanged: ReadonlySet<unknown> = new Set([
  "vue/component-name-in-template-casing",
  "vue/no-child-content",
]);
const coordinates = ["line", "column", "endLine", "endColumn"] as const;

/**
 * Rule links follow the per-rule reference pages, provider-ranged findings take the recorded
 * independent coordinates, and messages keep the CLI's source order. Nothing else changes.
 */
export function currentCliExpectation(
  expected: unknown,
  providerPackets: unknown,
  nativeRule: Readonly<Record<string, string>>,
): ReturnType<typeof currentRuleDocumentationPacket> {
  const independent = asArray(providerPackets)
    .flatMap((packet) => asArray(asRecord(packet).messages).map((finding) => asRecord(finding)))
    .map((finding): Record<string, unknown> => ({
      ...finding,
      ruleId: nativeRule[String(finding.ruleId)],
    }));
  return currentRuleDocumentationPacket(expected).map((row) => {
    const taken = new Map<unknown, number>();
    const messages = row.messages.map((message) => {
      if (!providerRanged.has(message.ruleId)) return message;
      const findings = independent.filter((finding) => finding.ruleId === message.ruleId);
      const index = taken.get(message.ruleId) ?? 0;
      taken.set(message.ruleId, index + 1);
      const finding = findings[index];
      assert.ok(finding, `independent ${String(message.ruleId)} finding ${index}`);
      return {
        ...message,
        ...Object.fromEntries(coordinates.map((key) => [key, asNumber(finding[key], key)])),
      };
    });
    const start = (message: Record<string, unknown>, key: "line" | "column") =>
      asNumber(message[key], key);
    messages.sort(
      (a, b) => start(a, "line") - start(b, "line") || start(a, "column") - start(b, "column"),
    );
    return { ...row, messages };
  });
}
