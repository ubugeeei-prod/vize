import { effectScope } from "vue";
import { expect, it, vi } from "vitest";
import { render } from "vitest-browser-vue";

import { runMuseaPlay, runMuseaPreviewPlay } from "../../../../tools/support/lib/musea-browser.ts";
import { createFetch, HTTPError } from "./create-fetch.ts";
import { useFetch } from "./use-fetch.ts";
import FetchExample from "./use-fetch-example.vue";
import { requestState } from "./use-fetch.play.ts";

it("uses a real browser fetch and infers an explicitly decoded response", async () => {
  const request = createFetch();
  expect(await request("data:text/plain,hello", {}, (response) => response.text())).toBe("hello");
  const response = await request("data:application/json,%7B%22count%22%3A2%7D");
  expect(await response.json()).toEqual({ count: 2 });
});

it("resolves relative inputs and merges default, Request, and per-call headers", async () => {
  const transport = vi.fn<typeof fetch>(async (input) => {
    const request = input as Request;
    expect(request.url).toBe("https://example.com/api/user");
    expect(request.headers.get("accept")).toBe("application/json");
    expect(request.headers.get("x-user")).toBe("call");
    expect(request.method).toBe("POST");
    expect(await request.text()).toBe("payload");
    return new Response("ok");
  });
  const request = createFetch({
    baseURL: "https://example.com/api/",
    headers: { accept: "application/json", "x-user": "default" },
    fetch: transport,
  });
  const input = new Request("https://example.com/api/user", {
    method: "POST",
    body: "payload",
    headers: { "x-user": "input" },
  });
  await request(input, { headers: { "X-USER": "call" } });
  transport.mockImplementation(async (input) => {
    expect((input as Request).url).toBe("https://example.com/api/user");
    expect((input as Request).method).toBe("GET");
    return new Response("ok");
  });
  await request("user", {});
});

it("retries bounded transient safe requests and releases failed response streams", async () => {
  let calls = 0;
  const cancel = vi.fn();
  const request = createFetch({
    fetch: vi.fn<typeof fetch>(async () => {
      calls++;
      return calls < 3
        ? new Response(new ReadableStream({ cancel }), { status: 503 })
        : new Response("ready");
    }),
  });
  expect(await request("https://example.com", { retries: 2 }, (response) => response.text())).toBe(
    "ready",
  );
  expect(calls).toBe(3);
  expect(cancel).toHaveBeenCalledTimes(2);
});

it("never retries unsafe writes, ordinary HTTP errors, or decoder failures", async () => {
  const transport = vi.fn<typeof fetch>(async () => new Response("no", { status: 503 }));
  const request = createFetch({ fetch: transport });
  await expect(
    request("https://example.com", { method: "POST", body: "write", retries: 3 }),
  ).rejects.toBeInstanceOf(HTTPError);
  expect(transport).toHaveBeenCalledTimes(1);
  transport.mockImplementation(async () => new Response("no", { status: 401 }));
  await expect(request("https://example.com", { retries: 3 })).rejects.toMatchObject({
    response: { status: 401 },
  });
  expect(transport).toHaveBeenCalledTimes(2);
  transport.mockImplementation(async () => new Response("invalid"));
  await expect(
    request("https://example.com", { retries: 3 }, () => {
      throw new SyntaxError("decode");
    }),
  ).rejects.toThrow("decode");
  expect(transport).toHaveBeenCalledTimes(3);
});

it("preserves cancellation reasons, skips already-aborted work, and clears a retry delay", async () => {
  const controller = new AbortController();
  const reason = new Error("left page");
  controller.abort(reason);
  const transport = vi.fn<typeof fetch>(async () => new Response("busy", { status: 503 }));
  const request = createFetch({ fetch: transport });
  await expect(request("https://example.com", { signal: controller.signal })).rejects.toBe(reason);
  expect(transport).not.toHaveBeenCalled();
  const retry = new AbortController();
  const operation = request("https://example.com", {
    retries: 10,
    retryDelay: 5000,
    signal: retry.signal,
  });
  await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
  retry.abort(reason);
  await expect(operation).rejects.toBe(reason);
  expect(transport).toHaveBeenCalledTimes(1);
});

it("applies a deadline to response decoding and distinguishes timeout from HTTP failure", async () => {
  const request = createFetch({ fetch: async () => new Response("ready") });
  await expect(
    request("https://example.com", { timeout: 5 }, async () => {
      await new Promise((resolve) => setTimeout(resolve, 25));
      return "late";
    }),
  ).rejects.toMatchObject({ name: "TimeoutError" });
  await expect(request("https://example.com", { retries: -1 })).rejects.toThrow(RangeError);
  await expect(request("https://example.com", { retries: 0.5 })).rejects.toThrow(RangeError);
});

it("ignores superseded results and releases an active Vue operation on scope disposal", async () => {
  const scope = effectScope();
  const pending: { signal: AbortSignal; resolve: (value: string) => void }[] = [];
  const state = scope.run(() =>
    useFetch(
      (signal, _id: number) => new Promise<string>((resolve) => pending.push({ signal, resolve })),
    ),
  )!;
  const first = state.execute(1).catch((error: unknown) => error);
  const second = state.execute(2);
  expect(pending[0]!.signal.aborted).toBe(true);
  pending[1]!.resolve("new");
  await second;
  pending[0]!.resolve("old");
  expect(await first).toBeInstanceOf(DOMException);
  expect(state.data.value).toBe("new");
  const third = state.execute(3).catch((error: unknown) => error);
  scope.stop();
  expect(pending[2]!.signal.aborted).toBe(true);
  pending[2]!.resolve("disposed");
  await third;
  expect(state.data.value).toBe("new");
  await expect(state.execute(4)).rejects.toThrow("disposed");
});

it("runs the authored request-state Musea interaction", async () => {
  const screen = await render(FetchExample);
  await runMuseaPlay(requestState, screen.container);
});

it("runs the exact Musea preview context in a native browser", async () => {
  const screen = await render(FetchExample);
  await runMuseaPreviewPlay(requestState, screen.container);
});
