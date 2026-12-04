import { afterEach, describe, expect, it, vi } from "vitest";
import { watch } from "vue";

import { createMemoryHistory } from "./create-memory-history.ts";
import { createRouter } from "./create-router.ts";
import { defineRoute } from "./define-route.ts";

const owners: (() => void)[] = [];
afterEach(() => {
  for (const dispose of owners.splice(0)) dispose();
});

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<Value>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function setup() {
  const load = vi.fn(({ params }: { params: { readonly id: string } }) => ({ id: params.id }));
  const history = createMemoryHistory();
  const router = createRouter(
    {
      home: defineRoute("/"),
      user: defineRoute("/users/:id", { load }),
      settings: defineRoute("/users/settings"),
      tab: defineRoute("/tabs/:tab?"),
      files: defineRoute("/files/*parts"),
    },
    { history },
  );
  owners.push(router.dispose);
  return { router, history, load };
}

describe("typed navigation", () => {
  it("performs no load on construction, starts once, and reloads explicitly", async () => {
    const load = vi.fn(() => 42);
    const router = createRouter(
      { home: defineRoute("/", { load }) },
      { history: createMemoryHistory() },
    );
    owners.push(router.dispose);
    expect(load).not.toHaveBeenCalled();
    await Promise.all([router.start(), router.start()]);
    expect(load).toHaveBeenCalledTimes(1);
    expect(router.state.value.current?.data).toBe(42);
    await router.reload();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("encodes segments, repeated search values, fragments, and empty rest paths", async () => {
    const { router } = setup();
    const href = router.resolve({
      name: "user",
      params: { id: "a/b 日本" },
      search: { tag: ["one", "two"], page: 2, skip: undefined },
      hash: "section two",
    });
    expect(href).toBe("/users/a%2Fb%20%E6%97%A5%E6%9C%AC?tag=one&tag=two&page=2#section%20two");
    await router.navigate(href);
    expect(router.state.value.current).toMatchObject({
      name: "user",
      params: { id: "a/b 日本" },
      search: { tag: ["one", "two"], page: "2" },
      hash: "section two",
      data: { id: "a/b 日本" },
    });
    expect(router.resolve({ name: "tab" })).toBe("/tabs");
    expect(router.resolve({ name: "files", params: { parts: [] } })).toBe("/files");
    await router.navigate({ name: "files", params: { parts: ["a/b", "c"] } });
    expect(router.state.value.current?.params).toEqual({ parts: ["a/b", "c"] });
  });

  it("ranks static paths before dynamic routes and accepts trailing slashes", async () => {
    const { router, load } = setup();
    await router.navigate("/users/settings/");
    expect(router.state.value.current?.name).toBe("settings");
    expect(load).not.toHaveBeenCalled();
  });

  it("shares one mount path between URL generation, matching, and server loaders", async () => {
    const router = createRouter(
      {
        home: defineRoute("/"),
        user: defineRoute("/users/:id", { load: ({ url }) => url.origin }),
      },
      {
        history: createMemoryHistory("/app/"),
        baseURL: "https://example.test/",
        basePath: "/app/",
      },
    );
    owners.push(router.dispose);
    await router.start();
    expect(router.resolve({ name: "user", params: { id: "42" } })).toBe("/app/users/42");
    await router.navigate({ name: "user", params: { id: "42" } });
    expect(router.state.value.current).toMatchObject({
      name: "user",
      data: "https://example.test",
      pathname: "/app/users/42",
    });
    expect((await router.navigate("/application/users/42")).status).toBe("error");
  });

  it("rejects invalid patterns, ambiguous paths, malformed URLs, and foreign origins", async () => {
    for (const path of [
      "relative",
      "//host",
      "/a//b",
      "/:id/:id",
      "/a/*rest/b",
      "/:a?/:b?",
      "/a/%2e%2e",
      "/a\\b",
    ]) {
      expect(
        () => createRouter({ bad: defineRoute(path) }, { history: createMemoryHistory() }),
        path,
      ).toThrow();
    }
    expect(() =>
      createRouter(
        { a: defineRoute("/:id"), b: defineRoute("/:name") },
        { history: createMemoryHistory() },
      ),
    ).toThrow("Ambiguous");
    const { router } = setup();
    for (const href of ["https://foreign.test/users/1", "/users/%GG", "/missing", "/users/1#%GG"])
      expect((await router.navigate(href)).status).toBe("error");
    expect(router.state.value.current).toBeUndefined();
  });

  it("rejects path values changed by URL normalization and unknown runtime parameters", () => {
    const { router } = setup();
    for (const id of ["", ".", ".."])
      expect(() => router.resolve({ name: "user", params: { id } })).toThrow();
    expect(() =>
      router.resolve({ name: "user", params: { id: "42", extra: "no" } } as Parameters<
        typeof router.resolve
      >[0]),
    ).toThrow("Unknown");
  });

  it("keeps search keys named after Object.prototype as ordinary data", async () => {
    const { router } = setup();
    await router.navigate("/?__proto__=a&__proto__=b&constructor=c");
    expect(router.state.value.current?.search).toEqual({
      ["__proto__"]: ["a", "b"],
      constructor: "c",
    });
    expect({}).not.toHaveProperty("polluted");
  });
});

describe("navigation ownership", () => {
  it("aborts superseded work even when its loader ignores the signal", async () => {
    const slow = deferred<string>();
    let signal: AbortSignal | undefined;
    const router = createRouter(
      {
        home: defineRoute("/"),
        slow: defineRoute("/slow", {
          load: (context) => {
            signal = context.signal;
            return slow.promise;
          },
        }),
      },
      { history: createMemoryHistory() },
    );
    owners.push(router.dispose);
    const previous = router.navigate({ name: "slow" });
    await vi.waitFor(() => expect(signal).toBeDefined());
    await router.navigate({ name: "home" });
    expect(await previous).toEqual({ status: "superseded" });
    expect(signal?.aborted).toBe(true);
    slow.reject(new Error("late loader"));
    await Promise.resolve();
    expect(router.state.value.current?.name).toBe("home");
    expect(router.state.value.error).toBeUndefined();
  });

  it("preserves prior content while loading, after errors, and after cancellation", async () => {
    const slow = deferred<never>();
    const failure = new Error("unavailable");
    const router = createRouter(
      {
        home: defineRoute("/"),
        slow: defineRoute("/slow", { load: () => slow.promise }),
        error: defineRoute("/error", {
          load: () => {
            throw failure;
          },
        }),
      },
      { history: createMemoryHistory() },
    );
    owners.push(router.dispose);
    await router.start();
    const navigation = router.navigate({ name: "slow" });
    expect(router.state.value).toMatchObject({
      status: "pending",
      current: { name: "home" },
      pending: { name: "slow" },
    });
    router.cancel();
    expect(await navigation).toEqual({ status: "cancelled" });
    expect(router.state.value).toMatchObject({ status: "success", current: { name: "home" } });
    expect(await router.navigate({ name: "error" })).toEqual({ status: "error", error: failure });
    expect(router.state.value.current?.name).toBe("home");
  });

  it("runs removable guards before loading and bounds redirects", async () => {
    const { router, load } = setup();
    const stop = router.beforeEach(({ to }) => (to.name === "user" ? false : undefined));
    expect(await router.navigate({ name: "user", params: { id: "42" } })).toEqual({
      status: "cancelled",
    });
    expect(load).not.toHaveBeenCalled();
    stop();
    router.beforeEach(({ to }) => (to.name === "user" ? { name: "home" } : undefined));
    expect((await router.navigate({ name: "user", params: { id: "42" } })).status).toBe("success");
    expect(router.state.value.current?.name).toBe("home");
    router.beforeEach(() => ({ name: "user", params: { id: "loop" } }));
    expect(await router.navigate("/")).toMatchObject({
      status: "error",
      error: expect.objectContaining({ message: expect.stringContaining("Redirect limit") }),
    });
    expect(load).not.toHaveBeenCalled();
  });

  it("does not let a guard reentering navigation cancel or commit its replacement", async () => {
    const { router, load } = setup();
    let replacement: ReturnType<typeof router.navigate> | undefined;
    router.beforeEach(({ to }) => {
      if (to.name === "user") {
        replacement = router.navigate({ name: "home" });
        return false;
      }
    });
    expect(await router.navigate({ name: "user", params: { id: "42" } })).toEqual({
      status: "superseded",
    });
    await replacement;
    expect(router.state.value.current?.name).toBe("home");
    expect(load).not.toHaveBeenCalled();
  });

  it("does not run superseded loaders when a synchronous state watcher navigates", async () => {
    const { router, load } = setup();
    const stop = watch(
      router.state,
      (state) => {
        if (state.pending?.name === "user") void router.navigate({ name: "home" });
      },
      { flush: "sync" },
    );
    owners.push(stop);
    expect(await router.navigate({ name: "user", params: { id: "42" } })).toEqual({
      status: "superseded",
    });
    await vi.waitFor(() => expect(router.state.value.current?.name).toBe("home"));
    expect(load).not.toHaveBeenCalled();
  });

  it("restores canceled back navigation and truncates the forward branch on push", async () => {
    const { router, history } = setup();
    await router.start();
    await router.navigate({ name: "user", params: { id: "1" } });
    await router.navigate({ name: "user", params: { id: "2" } });
    const stop = router.beforeEach(({ to }) =>
      to.name === "user" && to.params.id === "1" ? false : undefined,
    );
    router.go(-1);
    await vi.waitFor(() => expect(history.current()).toBe("/users/2"));
    expect(router.state.value.current?.href).toBe("/users/2");
    stop();
    router.go(-1);
    await vi.waitFor(() => expect(router.state.value.current?.href).toBe("/users/1"));
    await router.navigate({ name: "settings" });
    router.go(1);
    expect(history.current()).toBe("/users/settings");
  });

  it("owns independent request state and rejects new work after disposal", async () => {
    const a = setup();
    const b = setup();
    await a.router.navigate({ name: "user", params: { id: "a" } });
    expect(b.router.state.value.current).toBeUndefined();
    a.router.dispose();
    a.router.dispose();
    await expect(a.router.start()).rejects.toThrow("disposed");
    await expect(a.router.navigate("/")).rejects.toThrow("disposed");
    expect(() => a.router.resolve({ name: "home" })).toThrow("disposed");
    expect(() => a.router.go(-1)).toThrow("disposed");
    await b.router.start();
    expect(b.router.state.value.current?.name).toBe("home");
  });
});
