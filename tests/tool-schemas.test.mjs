import assert from "node:assert/strict";
import test from "node:test";

const response = (data) =>
  new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json" },
  });

const postNode = {
  id: "id-sample",
  slug: "sample-launch",
  name: "Sample Launch",
  tagline: "A sample launch",
  topics: { edges: [] },
};

const postsResponse = (endCursor) =>
  response({
    data: {
      posts: {
        edges: [{ node: postNode }],
        pageInfo: { hasNextPage: true, endCursor },
        totalCount: 1,
      },
    },
  });

const commentsResponse = (endCursor) =>
  response({
    data: {
      post: {
        id: "id-sample",
        slug: "sample-launch",
        name: "Sample Launch",
        comments: {
          edges: [{ node: { id: "comment-1", body: "Nice launch" } }],
          pageInfo: { hasNextPage: true, endCursor },
          totalCount: 1,
        },
      },
    },
  });

async function registeredTools() {
  const tools = new Map();
  const { default: registerExtension } = await import("../extensions/index.ts");

  registerExtension({
    registerTool(tool) {
      tools.set(tool.name, tool);
    },
    registerCommand() {},
    sendMessage() {},
  });

  return tools;
}

async function withMockedFetch(mockFetch, run) {
  const previousFetch = globalThis.fetch;
  const previousToken = process.env.PRODUCTHUNT_ACCESS_TOKEN;
  globalThis.fetch = mockFetch;
  process.env.PRODUCTHUNT_ACCESS_TOKEN = "test-token";
  try {
    await run();
  } finally {
    globalThis.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.PRODUCTHUNT_ACCESS_TOKEN;
    else process.env.PRODUCTHUNT_ACCESS_TOKEN = previousToken;
  }
}

const paginatedTools = [
  "producthunt_get_posts",
  "producthunt_search_posts",
  "producthunt_get_post_comments",
];

test("paginated tool schemas declare an optional after cursor from pageInfo.endCursor", async () => {
  const tools = await registeredTools();

  for (const name of paginatedTools) {
    const schema = tools.get(name)?.parameters;
    assert.ok(schema, `${name} is registered with a parameter schema`);
    assert.equal(schema.properties.after?.type, "string", `${name} declares an after cursor string`);
    assert.match(
      schema.properties.after.description,
      /pageInfo\.endCursor/,
      `${name} documents that after is the pageInfo.endCursor of a previous result`,
    );
    assert.ok(
      !(schema.required ?? []).includes("after"),
      `${name} keeps after optional so single-page calls are unchanged`,
    );
  }
});

test("producthunt_get_posts execute forwards after and surfaces the next endCursor", async () => {
  const tools = await registeredTools();
  let request;

  await withMockedFetch(async (_url, init) => {
    request = JSON.parse(init.body);
    return postsResponse("posts-cursor-next");
  }, async () => {
    const result = await tools.get("producthunt_get_posts").execute(
      "call-1",
      { limit: 5, after: "posts-cursor-current" },
      undefined,
    );

    assert.match(request.query, /query ProductHuntPosts\b/);
    assert.equal(request.variables.after, "posts-cursor-current");
    assert.equal(result.details.pageInfo?.endCursor, "posts-cursor-next");
    assert.match(
      result.content[0].text,
      /Next page cursor: posts-cursor-next/,
      "the model-visible content carries the cursor, not only details",
    );
  });
});

test("producthunt_search_posts execute forwards after to the ranked search pool", async () => {
  const tools = await registeredTools();
  let request;

  await withMockedFetch(async (_url, init) => {
    request = JSON.parse(init.body);
    return postsResponse("search-cursor-next");
  }, async () => {
    const result = await tools.get("producthunt_search_posts").execute(
      "call-2",
      { query: "sample", limit: 5, after: "search-cursor-current" },
      undefined,
    );

    assert.match(request.query, /query ProductHuntSearchPosts\b/);
    assert.equal(request.variables.after, "search-cursor-current");
    assert.deepEqual(result.details.posts.map((post) => post.slug), ["sample-launch"]);
    assert.equal(result.details.pageInfo?.endCursor, "search-cursor-next");
    assert.match(result.content[0].text, /Next page cursor: search-cursor-next/);
  });
});

test("producthunt_get_post_comments execute forwards after and surfaces the next endCursor", async () => {
  const tools = await registeredTools();
  let request;

  await withMockedFetch(async (_url, init) => {
    request = JSON.parse(init.body);
    return commentsResponse("comments-cursor-next");
  }, async () => {
    const result = await tools.get("producthunt_get_post_comments").execute(
      "call-3",
      { ref: "sample-launch", limit: 5, after: "comments-cursor-current" },
      undefined,
    );

    assert.match(request.query, /query ProductHuntPostComments\b/);
    assert.equal(request.variables.after, "comments-cursor-current");
    assert.equal(result.details.pageInfo?.endCursor, "comments-cursor-next");
    assert.match(result.content[0].text, /Next page cursor: comments-cursor-next/);
  });
});

test("paginated tools send no after variable when no cursor is supplied", async () => {
  const tools = await registeredTools();
  const requests = [];

  await withMockedFetch(async (_url, init) => {
    const request = JSON.parse(init.body);
    requests.push(request);
    return request.query.includes("ProductHuntPostComments")
      ? commentsResponse(null)
      : postsResponse(null);
  }, async () => {
    await tools.get("producthunt_get_posts").execute("call-4", { limit: 5 }, undefined);
    await tools.get("producthunt_get_post_comments").execute("call-5", { ref: "sample-launch" }, undefined);
  });

  assert.equal(requests.length, 2);
  for (const request of requests) {
    assert.equal("after" in request.variables, false, "a cursorless call keeps after out of the GraphQL variables");
  }
});

const manyPostNodes = Array.from({ length: 400 }, (_, index) => ({
  ...postNode,
  id: `id-${index}`,
  slug: `launch-${index}`,
  name: `Product ${index}`,
  tagline: "A tagline long enough to fill the truncation budget " + "x".repeat(120),
}));

test("the next page cursor survives content truncation", async () => {
  const tools = await registeredTools();

  await withMockedFetch(
    async () =>
      response({
        data: {
          posts: {
            edges: manyPostNodes.map((node) => ({ node })),
            pageInfo: { hasNextPage: true, endCursor: "cursor-after-truncation" },
            totalCount: manyPostNodes.length,
          },
        },
      }),
    async () => {
      const result = await tools.get("producthunt_get_posts").execute("call-6", { limit: 50 }, undefined);
      assert.match(result.content[0].text, /\[Truncated:/, "this fixture really exceeds the output budget");
      assert.match(result.content[0].text, /Next page cursor: cursor-after-truncation/);
    },
  );
});

test("an empty page still surfaces its next page cursor", async () => {
  const tools = await registeredTools();

  await withMockedFetch(
    async () =>
      response({
        data: {
          post: {
            id: "id-sample",
            slug: "sample-launch",
            name: "Sample Launch",
            comments: { edges: [], pageInfo: { hasNextPage: true, endCursor: "cursor-with-no-comments" }, totalCount: 0 },
          },
        },
      }),
    async () => {
      const result = await tools.get("producthunt_get_post_comments").execute("call-7", { ref: "sample-launch" }, undefined);
      assert.match(result.content[0].text, /Next page cursor: cursor-with-no-comments/);
    },
  );
});
