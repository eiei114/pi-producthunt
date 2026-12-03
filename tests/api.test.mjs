import assert from "node:assert/strict";
import test from "node:test";

const originalFetch = globalThis.fetch;

const { ProductHuntApiError, executeProductHuntGraphQL } = await import("../lib/api.ts");
const { PRODUCTHUNT_GRAPHQL_ENDPOINT } = await import("../lib/config.ts");

const TOKEN = "test-token.value_1";
const QUERY = "query ProductHuntProbe { viewer { user { id } } }";
const VARIABLES = { first: 1 };
const DATA = { viewer: { user: { id: "user-1" } } };
const RATE_LIMIT_HEADERS = {
  "x-rate-limit-limit": "6250",
  "x-rate-limit-remaining": "6249",
  "x-rate-limit-reset": "1764777600",
};
const RATE_LIMIT = { limit: "6250", remaining: "6249", reset: "1764777600" };
const MISSING_RATE_LIMIT = { limit: undefined, remaining: undefined, reset: undefined };

const jsonResponse = (body, { status = 200, headers } = {}) =>
  new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });

async function withMockedFetch(mockFetch, run) {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  try {
    await run();
  } finally {
    globalThis.fetch = previousFetch;
  }
}

async function execute(response, options = { token: TOKEN }) {
  let request;
  let result;
  let error;

  await withMockedFetch(async (url, init) => {
    request = { url, init };
    return response;
  }, async () => {
    try {
      result = await executeProductHuntGraphQL(QUERY, VARIABLES, options);
    } catch (caught) {
      error = caught;
    }
  });

  assert.equal(globalThis.fetch, originalFetch, "fetch is restored before assertions run");
  return { request, result, error };
}

async function captureApiError(response, options) {
  const { error } = await execute(response, options);
  assert.ok(error instanceof ProductHuntApiError, `expected ProductHuntApiError, got ${error?.name ?? "no error"}`);
  assert.equal(error.name, "ProductHuntApiError");
  return error;
}

test("executeProductHuntGraphQL posts the query and returns data with rate limit headers", async () => {
  const { request, result, error } = await execute(jsonResponse({ data: DATA }, { headers: RATE_LIMIT_HEADERS }));

  assert.equal(error, undefined);
  assert.equal(request.url, PRODUCTHUNT_GRAPHQL_ENDPOINT);
  assert.equal(request.init.method, "POST");
  assert.equal(request.init.headers.Authorization, `Bearer ${TOKEN}`);
  assert.deepEqual(JSON.parse(request.init.body), { query: QUERY, variables: VARIABLES });
  assert.deepEqual(result.data, DATA);
  assert.deepEqual(result.rateLimit, RATE_LIMIT);
});

test("executeProductHuntGraphQL reports undefined rate limit values when the headers are absent", async () => {
  const { result, error } = await execute(jsonResponse({ data: DATA }));

  assert.equal(error, undefined);
  assert.deepEqual(result.data, DATA);
  assert.deepEqual(result.rateLimit, MISSING_RATE_LIMIT);
});

test("executeProductHuntGraphQL throws on a non-JSON body with the response status", async () => {
  const error = await captureApiError(
    jsonResponse("<html><body>502 Bad Gateway</body></html>", { status: 502 }),
  );

  assert.equal(error.status, 502);
  assert.match(error.message, /^Product Hunt returned non-JSON response: /);
  assert.match(error.message, /502 Bad Gateway/);
  assert.equal(error.graphQLErrors, undefined);
  assert.deepEqual(error.rateLimit, MISSING_RATE_LIMIT);
});

test("executeProductHuntGraphQL formats an HTTP failure payload as code: description", async () => {
  const graphQLErrors = [{ error: "invalid_token", error_description: "The access token expired" }];
  const error = await captureApiError(jsonResponse({ errors: graphQLErrors }, { status: 500 }));

  assert.equal(error.status, 500);
  assert.equal(error.message, "invalid_token: The access token expired");
  assert.deepEqual(error.graphQLErrors, graphQLErrors);
});

test("executeProductHuntGraphQL falls back to the HTTP status when a failure body carries no errors", async () => {
  const error = await captureApiError(jsonResponse({}, { status: 503 }));

  assert.equal(error.status, 503);
  assert.equal(error.message, "Product Hunt request failed with HTTP 503");
  assert.equal(error.graphQLErrors, undefined);
});

test("executeProductHuntGraphQL throws on GraphQL errors inside a 200 response and joins entries", async () => {
  const graphQLErrors = ["first plain failure", "second plain failure"];
  const error = await captureApiError(
    jsonResponse({ data: DATA, errors: graphQLErrors }, { headers: RATE_LIMIT_HEADERS }),
  );

  assert.equal(error.status, 200);
  assert.equal(error.message, "first plain failure; second plain failure");
  assert.deepEqual(error.graphQLErrors, graphQLErrors);
  assert.deepEqual(error.rateLimit, RATE_LIMIT);
});

test("executeProductHuntGraphQL rejects a payload without data", async () => {
  const error = await captureApiError(jsonResponse({ data: null }));

  assert.equal(error.status, 200);
  assert.equal(error.message, "Product Hunt response did not include data.");
  assert.equal(error.graphQLErrors, undefined);
  assert.deepEqual(error.rateLimit, MISSING_RATE_LIMIT);
});

test("executeProductHuntGraphQL rejects an empty body without an unhandled rejection", async () => {
  const unhandled = [];
  const onUnhandledRejection = (reason) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandledRejection);

  try {
    const error = await captureApiError(new Response("", { status: 200 }));

    assert.equal(error.status, 200);
    assert.equal(error.message, "Product Hunt response did not include data.");
    assert.equal(error.graphQLErrors, undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    process.off("unhandledRejection", onUnhandledRejection);
  }

  assert.deepEqual(unhandled, []);
});

test("executeProductHuntGraphQL attaches rate limit headers to a thrown error", async () => {
  const graphQLErrors = [{ error: "rate_limited", error_description: "Rate limit exceeded" }];
  const error = await captureApiError(
    jsonResponse({ errors: graphQLErrors }, { status: 429, headers: RATE_LIMIT_HEADERS }),
  );

  assert.equal(error.status, 429);
  assert.equal(error.message, "rate_limited: Rate limit exceeded");
  assert.deepEqual(error.rateLimit, RATE_LIMIT);
  assert.deepEqual(error.graphQLErrors, graphQLErrors);
});

test("executeProductHuntGraphQL redacts the token echoed in a non-JSON body", async () => {
  const error = await captureApiError(
    jsonResponse(`gateway refused Bearer ${TOKEN} and ${TOKEN}`, { status: 502 }),
  );
  const expected = "Product Hunt returned non-JSON response: gateway refused Bearer [REDACTED] and [REDACTED]";

  assert.equal(error.status, 502);
  assert.equal(error.message.includes(TOKEN), false);
  assert.equal(error.message, expected);
});

test("executeProductHuntGraphQL redacts the token echoed in GraphQL error messages", async () => {
  for (const status of [401, 200]) {
    const error = await captureApiError(
      jsonResponse(
        { errors: [{ error: "unauthorized", error_description: `Bearer ${TOKEN} is invalid for ${TOKEN}` }] },
        { status },
      ),
    );

    assert.equal(error.status, status);
    assert.equal(error.message.includes(TOKEN), false, `HTTP ${status} leaks the token`);
    assert.equal(error.message, "unauthorized: Bearer [REDACTED] is invalid for [REDACTED]");
  }
});

test("withMockedFetch restores globalThis.fetch when a case throws", async () => {
  await assert.rejects(
    withMockedFetch(async () => jsonResponse({ data: DATA }), async () => {
      throw new Error("case failure");
    }),
    { message: "case failure" },
  );

  assert.equal(globalThis.fetch, originalFetch);
});

test("globalThis.fetch is restored after every case in this file", () => {
  assert.equal(globalThis.fetch, originalFetch);
});
