import { PRODUCTHUNT_GRAPHQL_ENDPOINT, getProductHuntToken, redactProductHuntToken } from "./config.ts";
import type { RateLimitInfo } from "./types.ts";

export class ProductHuntApiError extends Error {
  readonly status?: number;
  readonly rateLimit?: RateLimitInfo;
  readonly graphQLErrors?: unknown[];

  constructor(message: string, options: { status?: number; rateLimit?: RateLimitInfo; graphQLErrors?: unknown[] } = {}) {
    super(message);
    this.name = "ProductHuntApiError";
    this.status = options.status;
    this.rateLimit = options.rateLimit;
    this.graphQLErrors = options.graphQLErrors;
  }
}

interface GraphQLResponse<T> {
  data?: T | null;
  errors?: unknown[];
}

export interface GraphQLResult<T> {
  data: T;
  rateLimit: RateLimitInfo;
}

export const PRODUCTHUNT_REQUEST_TIMEOUT_MS = 15_000;

export async function executeProductHuntGraphQL<T>(
  query: string,
  variables: Record<string, unknown> = {},
  options: { signal?: AbortSignal; token?: string } = {},
): Promise<GraphQLResult<T>> {
  const token = options.token ?? getProductHuntToken();
  const deadline = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, deadline.signal]) : deadline.signal;
  const timer = setTimeout(() => deadline.abort(), PRODUCTHUNT_REQUEST_TIMEOUT_MS);
  let response: Response | undefined;

  try {
    response = await abortable(
      fetch(PRODUCTHUNT_GRAPHQL_ENDPOINT, {
        method: "POST",
        signal,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ query, variables }),
      }),
      signal,
    );

    const rateLimit = extractRateLimit(response.headers);
    const text = await abortable(response.text(), signal);
    let payload: GraphQLResponse<T> | undefined;

    try {
      payload = text ? (JSON.parse(text) as GraphQLResponse<T>) : undefined;
    } catch {
      throw new ProductHuntApiError(redactProductHuntToken(`Product Hunt returned non-JSON response: ${text}`, token), {
        status: response.status,
        rateLimit,
      });
    }

    if (!response.ok) {
      const message = formatGraphQLErrors(payload?.errors) || `Product Hunt request failed with HTTP ${response.status}`;
      throw new ProductHuntApiError(redactProductHuntToken(message, token), {
        status: response.status,
        rateLimit,
        graphQLErrors: payload?.errors,
      });
    }

    if (payload?.errors?.length) {
      throw new ProductHuntApiError(redactProductHuntToken(formatGraphQLErrors(payload.errors), token), {
        status: response.status,
        rateLimit,
        graphQLErrors: payload.errors,
      });
    }

    if (!payload || payload.data == null) {
      throw new ProductHuntApiError("Product Hunt response did not include data.", { status: response.status, rateLimit });
    }

    return { data: payload.data, rateLimit };
  } catch (error) {
    if (isRequestTimeout(error, deadline.signal, options.signal)) {
      throw new ProductHuntApiError(`Product Hunt request timed out after ${PRODUCTHUNT_REQUEST_TIMEOUT_MS}ms`, {
        status: response?.status,
        rateLimit: response ? extractRateLimit(response.headers) : undefined,
      });
    }

    throw error;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Rejects as soon as `signal` aborts, even when the awaited promise ignores it.
 * Handlers stay attached to the losing promise, so a late failure is not an unhandled rejection.
 */
function abortable<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);

    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );

    if (signal.aborted) onAbort();
  });
}

function isRequestTimeout(error: unknown, deadline: AbortSignal, callerSignal?: AbortSignal): boolean {
  if (callerSignal?.aborted || !deadline.aborted) return false;
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";
}

function extractRateLimit(headers: Headers): RateLimitInfo {
  return {
    limit: headers.get("x-rate-limit-limit") ?? undefined,
    remaining: headers.get("x-rate-limit-remaining") ?? undefined,
    reset: headers.get("x-rate-limit-reset") ?? undefined,
  };
}

function formatGraphQLErrors(errors: unknown[] | undefined): string {
  if (!errors?.length) return "";
  return errors
    .map((error) => {
      if (typeof error === "string") return error;
      if (isRecord(error)) {
        const description = error.error_description;
        const message = error.message;
        const code = error.error;
        return [code, description ?? message].filter((part): part is string => typeof part === "string").join(": ");
      }
      return JSON.stringify(error);
    })
    .join("; ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

