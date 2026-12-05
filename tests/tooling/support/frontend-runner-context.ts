import { runInNewContext } from "node:vm";

function expression(value: string) {
  return value
    .trim()
    .replace(/^\$\{\{\s*/, "")
    .replace(/\s*\}\}$/, "")
    .replace(
      /\.([A-Za-z_][A-Za-z0-9_]*-[A-Za-z0-9_-]+)/g,
      (_match, key: string) => '["' + key + '"]',
    );
}

export function evaluate(value: string, context: Record<string, unknown>): unknown {
  return runInNewContext(expression(value), context, { timeout: 100 });
}

export function context(event: string, dependencies: string, cancelled: boolean) {
  return {
    github: { event_name: event, ref: "refs/heads/main" },
    inputs: { "release-qualification": false },
    needs: {
      "iteration-plan": { outputs: { dependencies, engines: dependencies } },
      "pr-source-plan": { outputs: { tooling: dependencies }, result: "success" },
    },
    always: () => true,
    cancelled: () => cancelled,
  };
}
