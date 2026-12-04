/** Make HTTP requests with explicit response decoding, cancellation, deadlines, and bounded retries. */

/** Options shared by a client. The transport is resolved at call time, never at module evaluation. */
export interface FetchClientOptions {
  /** Web Fetch implementation. Inject one in a server, test, or specialized runtime. */
  readonly fetch?: typeof globalThis.fetch;
  /** Resolve relative inputs against this absolute URL. */
  readonly baseURL?: string | URL;
  /** Default headers; request headers take precedence, case-insensitively. */
  readonly headers?: HeadersInit;
}

/** Options for an HTTP operation. Native body, credentials, cache, and signal options retain their meaning. */
export interface FetchOptions extends RequestInit {
  /** Deadline in milliseconds, including retries and decoding. Omit to disable. */
  readonly timeout?: number;
  /** Additional attempts for GET, HEAD, or OPTIONS. Defaults to zero. */
  readonly retries?: number;
  /** Delay before each retry in milliseconds. Defaults to zero. */
  readonly retryDelay?: number;
}

/** A failed HTTP response. The response remains available to decode a service's error payload. */
export class HTTPError extends Error {
  readonly response: Response;

  constructor(response: Response) {
    super(`HTTP ${response.status} ${response.statusText}`.trim());
    this.name = "HTTPError";
    this.response = response;
  }
}

/** A response decoder determines the successful result type. */
export interface FetchClient {
  (input: RequestInfo | URL, options?: FetchOptions): Promise<Response>;
  <Value>(
    input: RequestInfo | URL,
    options: FetchOptions,
    decode: (response: Response) => Value | Promise<Value>,
  ): Promise<Value>;
}

function finiteNonnegative(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0)
    throw new RangeError(`${name} must be finite and nonnegative`);
  return value;
}

function delay(milliseconds: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", abort, { once: true });
  });
}

/**
 * Create an independent HTTP client using Web Request, Response, and AbortSignal.
 * No authentication, cookies, or provider-specific state is stored implicitly.
 *
 * @example
 * const request = createFetch({ baseURL: "https://example.com/api/" });
 * const title = await request("article", {}, async (response) => String(await response.text()));
 */
export function createFetch(defaults: FetchClientOptions = {}): FetchClient {
  async function request<Value = Response>(
    input: RequestInfo | URL,
    options: FetchOptions = {},
    decode?: (response: Response) => Value | Promise<Value>,
  ): Promise<Value | Response> {
    const { timeout, retries = 0, retryDelay = 0, ...init } = options;
    if (!Number.isInteger(finiteNonnegative(retries, "retries")))
      throw new RangeError("retries must be an integer");
    finiteNonnegative(retryDelay, "retryDelay");
    if (timeout !== undefined) finiteNonnegative(timeout, "timeout");
    const url =
      typeof input === "string" && defaults.baseURL !== undefined
        ? new URL(input, defaults.baseURL)
        : input;
    const headers = new Headers(defaults.headers);
    if (input instanceof Request) input.headers.forEach((value, key) => headers.set(key, value));
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    const controller = new AbortController();
    const signal = init.signal ?? (input instanceof Request ? input.signal : undefined);
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener("abort", abort, { once: true });
    const timer =
      timeout === undefined
        ? undefined
        : setTimeout(
            () => controller.abort(new DOMException("HTTP request timed out", "TimeoutError")),
            timeout,
          );
    try {
      const original = new Request(url, { ...init, headers, signal: controller.signal });
      const safe = ["GET", "HEAD", "OPTIONS"].includes(original.method);
      const transport = defaults.fetch ?? globalThis.fetch;
      for (let attempt = 0; ; attempt++) {
        controller.signal.throwIfAborted();
        let response: Response;
        try {
          response = await transport(original.clone());
        } catch (error) {
          controller.signal.throwIfAborted();
          if (!safe || attempt >= retries || !(error instanceof TypeError)) throw error;
          await delay(retryDelay, controller.signal);
          continue;
        }
        controller.signal.throwIfAborted();
        if (safe && attempt < retries && [408, 429, 500, 502, 503, 504].includes(response.status)) {
          await response.body?.cancel();
          await delay(retryDelay, controller.signal);
          continue;
        }
        if (!response.ok) throw new HTTPError(response);
        const value = decode === undefined ? response : await decode(response);
        controller.signal.throwIfAborted();
        return value;
      }
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  return request as FetchClient;
}
