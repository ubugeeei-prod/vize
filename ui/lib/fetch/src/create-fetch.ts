/** Make HTTP requests with explicit response decoding, cancellation, deadlines, and bounded retries. */

/** Options shared by a client. The transport is resolved at call time, never at module evaluation. */
export interface FetchClientOptions {
  /** Web Fetch implementation. Inject one in a server, test, or specialized runtime. */
  readonly fetch?: typeof globalThis.fetch;
  /** Resolve relative inputs against this absolute URL. */
  readonly baseURL?: string | URL;
  /** Default headers on the baseURL origin only; explicit request headers take precedence. */
  readonly headers?: HeadersInit;
}

/** Options for an HTTP operation. Native body, credentials, cache, and signal options retain their meaning. */
export interface FetchOptions extends RequestInit {
  /** Nonnegative integer deadline in milliseconds, including retries, decoding, and raw response reads. */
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

/** A user decoder or injected transport may ignore cancellation; its caller still has a deadline. */
function abortable<Value>(signal: AbortSignal, run: () => Value | Promise<Value>): Promise<Value> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    Promise.resolve()
      .then(() => {
        signal.throwIfAborted();
        return run();
      })
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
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
    if (timeout !== undefined && !Number.isSafeInteger(finiteNonnegative(timeout, "timeout")))
      throw new RangeError("timeout must be a nonnegative safe integer");
    const url =
      typeof input === "string" && defaults.baseURL !== undefined
        ? new URL(input, defaults.baseURL)
        : input;
    const headers = new Headers();
    if (input instanceof Request) input.headers.forEach((value, key) => headers.set(key, value));
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
    const external =
      init.signal === undefined
        ? input instanceof Request
          ? input.signal
          : undefined
        : init.signal;
    const signals = external ? [external] : [];
    if (timeout !== undefined) signals.push(AbortSignal.timeout(timeout));
    // Native dependent signals retain body cancellation after returning a Response without manual listeners.
    const signal = AbortSignal.any(signals);
    const original = new Request(url, { ...init, headers, signal });
    const sameOrigin =
      defaults.baseURL === undefined ||
      new URL(original.url).origin === new URL(defaults.baseURL).origin;
    if (sameOrigin)
      new Headers(defaults.headers).forEach((value, key) => {
        if (!headers.has(key)) original.headers.set(key, value);
      });
    const safe = ["GET", "HEAD", "OPTIONS"].includes(original.method);
    const transport = defaults.fetch ?? globalThis.fetch;
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      let response: Response;
      try {
        response = await abortable(signal, () => transport(safe ? original.clone() : original));
      } catch (error) {
        signal.throwIfAborted();
        if (!safe || attempt >= retries || !(error instanceof TypeError)) throw error;
        await delay(retryDelay, signal);
        continue;
      }
      signal.throwIfAborted();
      if (safe && attempt < retries && [408, 429, 500, 502, 503, 504].includes(response.status)) {
        await abortable(signal, () => response.body?.cancel());
        await delay(retryDelay, signal);
        continue;
      }
      if (!response.ok) throw new HTTPError(response);
      const value =
        decode === undefined ? response : await abortable(signal, () => decode(response));
      signal.throwIfAborted();
      return value;
    }
  }
  return request as FetchClient;
}
