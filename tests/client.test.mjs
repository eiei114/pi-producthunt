import assert from "node:assert/strict";
import test from "node:test";

const response = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });

const post = (slug, { name, tagline, topics = [] }) => ({
  id: `id-${slug}`,
  slug,
  name,
  tagline,
  topics: { edges: topics.map((topic) => ({ node: { name: topic } })) },
});

const postsResponse = (posts) =>
  response({
    data: {
      posts: {
        edges: posts.map((node) => ({ node })),
        pageInfo: { hasNextPage: false, endCursor: null },
        totalCount: posts.length,
      },
    },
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

test("getPosts sends the UTC bounds for a day-only request", async () => {
  let request;

  await withMockedFetch(async (_url, init) => {
    request = JSON.parse(init.body);
    return postsResponse([]);
  }, async () => {
    const { getPosts } = await import("../lib/client.ts");
    await getPosts({ date: "2026-11-30" }, { token: "test-token" });

    assert.match(request.query, /query ProductHuntPosts\b/);
    assert.deepEqual(request.variables, {
      postedAfter: "2026-11-30T00:00:00.000Z",
      postedBefore: "2026-12-01T00:00:00.000Z",
      order: "RANKING",
      first: 10,
    });
  });
});

test("getPosts overrides one day bound and preserves pagination metadata", async () => {
  let request;

  await withMockedFetch(async (_url, init) => {
    request = JSON.parse(init.body);
    return response({
      data: {
        posts: {
          edges: [{ node: post("sample-launch", { name: "Sample Launch" }) }],
          pageInfo: { hasNextPage: true, endCursor: "cursor-next" },
          totalCount: 23,
        },
      },
    });
  }, async () => {
    const { getPosts } = await import("../lib/client.ts");
    const result = await getPosts({
      date: "2026-11-30",
      postedAfter: "2026-11-30T12:00:00.000Z",
      limit: 4,
      after: "cursor-current",
      featured: false,
    }, { token: "test-token" });

    assert.deepEqual(request.variables, {
      postedAfter: "2026-11-30T12:00:00.000Z",
      postedBefore: "2026-12-01T00:00:00.000Z",
      order: "RANKING",
      first: 4,
      after: "cursor-current",
      featured: false,
    });
    assert.deepEqual(result.pageInfo, { hasNextPage: true, endCursor: "cursor-next" });
    assert.equal(result.totalCount, 23);
  });
});

test("searchPosts matches names, taglines, and topic names case-insensitively", async () => {
  const posts = [
    post("name-match", { name: "AI Canvas", tagline: "Sketch faster" }),
    post("tagline-match", { name: "Quiet Notes", tagline: "An AI writing partner" }),
    post("topic-match", { name: "Build Better", tagline: "Ship with confidence", topics: ["AI & Machine Learning"] }),
    post("no-match", { name: "Local Photos", tagline: "A private gallery", topics: ["Design"] }),
  ];

  await withMockedFetch(async () => postsResponse(posts), async () => {
    const { searchPosts } = await import("../lib/client.ts");
    const result = await searchPosts({ query: "  aI  ", limit: 10 }, { token: "test-token" });

    assert.deepEqual(result.posts.map((item) => item.slug), ["name-match", "tagline-match", "topic-match"]);
  });
});

test("searchPosts uses searchPool for fetched candidates and limit for returned matches", async () => {
  const candidates = [
    post("first-match", { name: "AI launch one" }),
    post("second-match", { name: "AI launch two" }),
    post("third-match", { name: "AI launch three" }),
    post("outside-pool", { name: "AI launch four" }),
  ];
  let request;

  await withMockedFetch(async (_url, init) => {
    request = JSON.parse(init.body);
    const fetchedCandidates = candidates.slice(0, request.variables.first);
    return postsResponse(fetchedCandidates);
  }, async () => {
    const { searchPosts } = await import("../lib/client.ts");
    const result = await searchPosts({ query: "ai", searchPool: 3, limit: 2 }, { token: "test-token" });

    assert.equal(request.variables.first, 3);
    assert.deepEqual(result.posts.map((item) => item.slug), ["first-match", "second-match"]);
    assert.equal(result.totalCount, 2);
    assert.ok(!result.posts.some((item) => item.slug === "third-match"), "limit truncates matching fetched candidates");
    assert.ok(!result.posts.some((item) => item.slug === "outside-pool"));
  });
});

test("searchPosts forwards the cursor and clamps the requested candidate bound", async () => {
  let request;

  await withMockedFetch(async (_url, init) => {
    request = JSON.parse(init.body);
    return postsResponse([]);
  }, async () => {
    const { searchPosts } = await import("../lib/client.ts");
    await searchPosts({ query: "ai", searchPool: 500, after: "cursor-next-page" }, { token: "test-token" });

    assert.deepEqual(request.variables, { first: 100, after: "cursor-next-page" });
  });
});

test("searchPosts rejects a blank query without making a request", async () => {
  let requestCount = 0;

  await withMockedFetch(async () => {
    requestCount += 1;
    throw new Error("Unexpected fetch for a blank query");
  }, async () => {
    const { searchPosts } = await import("../lib/client.ts");

    await assert.rejects(searchPosts({ query: " \t\n " }, { token: "test-token" }), {
      message: "Search query is required.",
    });
    assert.equal(requestCount, 0);
  });
});

test("getPostComments maps post, comments, authors, replies, and pagination", async () => {
  let request;

  await withMockedFetch(async (_url, init) => {
    request = JSON.parse(init.body);
    return response({
      data: {
        post: {
          id: "post-42",
          slug: "calm-notes",
          name: "Calm Notes",
          comments: {
            edges: [
              {
                node: {
                  id: "comment-1",
                  body: "The workflow is wonderfully simple.",
                  votesCount: 7,
                  createdAt: "2026-11-18T12:30:00Z",
                  user: { id: "user-1", name: "Avery", username: "avery" },
                  replies: { totalCount: 3 },
                },
              },
            ],
            pageInfo: { hasNextPage: true, endCursor: "cursor-next" },
            totalCount: 12,
          },
        },
      },
    });
  }, async () => {
    const { getPostComments } = await import("../lib/client.ts");
    const result = await getPostComments(
      {
        ref: "https://www.producthunt.com/posts/calm-notes",
        limit: 4,
        after: "cursor-current",
      },
      { token: "test-token" },
    );

    assert.deepEqual(result, {
      post: { id: "post-42", slug: "calm-notes", name: "Calm Notes" },
      comments: [
        {
          id: "comment-1",
          body: "The workflow is wonderfully simple.",
          votesCount: 7,
          createdAt: "2026-11-18T12:30:00Z",
          user: { id: "user-1", name: "Avery", username: "avery" },
          repliesCount: 3,
        },
      ],
      pageInfo: { hasNextPage: true, endCursor: "cursor-next" },
      totalCount: 12,
      rateLimit: { limit: undefined, remaining: undefined, reset: undefined },
    });
    assert.match(request.query, /query ProductHuntPostComments/);
    assert.deepEqual(request.variables, {
      postSlug: "calm-notes",
      order: "NEWEST",
      first: 4,
      after: "cursor-current",
    });
  });
});

test("getPost preserves the rate limit from the GraphQL response", async () => {
  let request;

  await withMockedFetch(async (_url, init) => {
    request = JSON.parse(init.body);
    return new Response(
      JSON.stringify({
        data: {
          post: {
            id: "post-42",
            slug: "calm-notes",
            name: "Calm Notes",
            tagline: "Notes that stay out of the way",
            description: "A calm place for quick notes.",
            website: "https://example.com/calm-notes",
            thumbnail: { url: "https://example.com/calm-notes.png" },
            topics: { edges: [{ node: { id: "topic-1", name: "Productivity", slug: "productivity" } }] },
            makers: [{ id: "user-1", name: "Avery", username: "avery" }],
            user: { id: "user-1", name: "Avery", username: "avery" },
          },
        },
      }),
      {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-rate-limit-limit": "900",
          "x-rate-limit-remaining": "850",
          "x-rate-limit-reset": "1200",
        },
      },
    );
  }, async () => {
    const { getPost } = await import("../lib/client.ts");
    const result = await getPost("calm-notes", { token: "test-token" });

    assert.match(request.query, /query ProductHuntPost\b/);
    assert.equal(result.slug, "calm-notes");
    assert.equal(result.name, "Calm Notes");
    assert.equal(result.description, "A calm place for quick notes.");
    assert.deepEqual(result.makers, [{ id: "user-1", name: "Avery", username: "avery" }]);
    assert.deepEqual(result.rateLimit, { limit: "900", remaining: "850", reset: "1200" });
  });
});

test("getPostComments reports a missing post", async () => {
  await withMockedFetch(async () => response({ data: { post: null } }), async () => {
    const { getPostComments } = await import("../lib/client.ts");

    await assert.rejects(getPostComments({ ref: "missing-post" }, { token: "test-token" }), {
      message: "Product Hunt post not found.",
    });
  });
});

test("researchTopic fetches comments in bounded batches without changing result order or fallbacks", async () => {
  const previousToken = process.env.PRODUCTHUNT_ACCESS_TOKEN;
  const previousFetch = globalThis.fetch;
  process.env.PRODUCTHUNT_ACCESS_TOKEN = "test-token";

  const posts = Array.from({ length: 10 }, (_, index) => ({
    id: `id-${index}`,
    slug: `post-${index}`,
    name: `Product ${index}`,
    topics: { edges: [] },
  }));
  let activeRequests = 0;
  let maxConcurrentRequests = 0;
  const requestedSlugs = [];

  globalThis.fetch = async (_url, { body }) => {
    const request = JSON.parse(body);
    if (request.query.includes("ProductHuntSearchPosts")) {
      return response({ data: { posts: { edges: posts.map((node) => ({ node })) } } });
    }

    if (request.query.includes("ProductHuntPostComments")) {
      const slug = request.variables.postSlug;
      requestedSlugs.push(slug);
      activeRequests += 1;
      maxConcurrentRequests = Math.max(maxConcurrentRequests, activeRequests);
      await new Promise((resolve) => setTimeout(resolve, 15));
      activeRequests -= 1;

      if (slug === "post-3") return response({ errors: [{ message: "temporary failure" }] }, 503);
      return response({
        data: {
          post: {
            id: `id-${slug.slice(5)}`,
            slug,
            name: `Product ${slug.slice(5)}`,
            comments: {
              edges: [{ node: { id: `comment-${slug}`, body: "Useful feedback" } }],
              pageInfo: { hasNextPage: false },
              totalCount: 1,
            },
          },
        },
      });
    }

    throw new Error("Unexpected Product Hunt query");
  };

  try {
    const { researchTopic } = await import("../lib/client.ts");
    const result = await researchTopic({ query: "product", limit: 10, searchPool: 10, commentsPerPost: 1 });

    assert.deepEqual(result.posts.map((post) => post.slug), posts.map((post) => post.slug));
    assert.equal(result.posts[3].comments, undefined, "failed comment lookups keep the original post");
    for (const post of result.posts.filter((item) => item.slug !== "post-3")) {
      assert.deepEqual(post.comments?.map((comment) => comment.body), ["Useful feedback"]);
    }
    assert.deepEqual(requestedSlugs.sort(), posts.map((post) => post.slug).sort());
    assert.equal(maxConcurrentRequests, 4);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousToken === undefined) delete process.env.PRODUCTHUNT_ACCESS_TOKEN;
    else process.env.PRODUCTHUNT_ACCESS_TOKEN = previousToken;
  }
});

test("researchTopic propagates cancellation and never starts a later comment batch", async () => {
  const previousToken = process.env.PRODUCTHUNT_ACCESS_TOKEN;
  process.env.PRODUCTHUNT_ACCESS_TOKEN = "test-token";

  const controller = new AbortController();
  const posts = Array.from({ length: 12 }, (_, index) => ({
    id: `id-${index}`,
    slug: `post-${index}`,
    name: `Product ${index}`,
    topics: { edges: [] },
  }));
  const requestedSlugs = [];

  try {
    await withMockedFetch(async (_url, init) => {
      const request = JSON.parse(init.body);
      if (request.query.includes("ProductHuntSearchPosts")) {
        return response({ data: { posts: { edges: posts.map((node) => ({ node })) } } });
      }

      if (request.query.includes("ProductHuntPostComments")) {
        const slug = request.variables.postSlug;
        requestedSlugs.push(slug);
        if (slug === "post-3") controller.abort();

        return new Promise((_resolve, reject) => {
          const signal = init.signal;
          const fail = () =>
            reject(signal?.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted.", "AbortError"));
          if (signal?.aborted) {
            fail();
            return;
          }
          signal?.addEventListener("abort", fail, { once: true });
        });
      }

      throw new Error("Unexpected Product Hunt query");
    }, async () => {
      const { researchTopic } = await import("../lib/client.ts");

      await assert.rejects(
        researchTopic({ query: "product", limit: 12, searchPool: 12, commentsPerPost: 1 }, { signal: controller.signal }),
        (error) => {
          assert.equal(error.name, "AbortError", "research rejects with the cancellation rather than partial results");
          return true;
        },
      );

      assert.deepEqual(requestedSlugs.sort(), ["post-0", "post-1", "post-2", "post-3"], "no later comment batch starts");
    });
  } finally {
    if (previousToken === undefined) delete process.env.PRODUCTHUNT_ACCESS_TOKEN;
    else process.env.PRODUCTHUNT_ACCESS_TOKEN = previousToken;
  }
});

const digestPosts = (count) =>
  Array.from({ length: count }, (_, index) => ({
    id: `id-${index}`,
    slug: `post-${index}`,
    name: `Product ${index}`,
    topics: { edges: [] },
  }));

const commentsResponse = (body) =>
  response({
    data: {
      post: {
        id: "id",
        slug: "slug",
        name: "Name",
        comments: { edges: [{ node: { id: "comment-1", body } }] },
      },
    },
  });

async function withDigestToken(run) {
  const previousToken = process.env.PRODUCTHUNT_ACCESS_TOKEN;
  process.env.PRODUCTHUNT_ACCESS_TOKEN = "test-token";
  try {
    await run();
  } finally {
    if (previousToken === undefined) delete process.env.PRODUCTHUNT_ACCESS_TOKEN;
    else process.env.PRODUCTHUNT_ACCESS_TOKEN = previousToken;
  }
}

test("buildDigest rejects when the signal is already aborted", async () => {
  await withDigestToken(async () => {
    const controller = new AbortController();
    controller.abort();
    let commentRequests = 0;

    await withMockedFetch(async (_url, init) => {
      const request = JSON.parse(init.body);
      // The post list resolves even though the signal is aborted, so only buildDigest's own loop
      // guard can stop the run: nothing else would keep it from requesting comments.
      if (request.query.includes("ProductHuntPosts")) return postsResponse(digestPosts(3));
      if (request.query.includes("ProductHuntPostComments")) {
        commentRequests += 1;
        throw init.signal?.reason instanceof Error
          ? init.signal.reason
          : new DOMException("The operation was aborted.", "AbortError");
      }
      throw new Error("Unexpected Product Hunt query");
    }, async () => {
      const { buildDigest } = await import("../extensions/index.ts");

      await assert.rejects(
        buildDigest("2026-12-05", 3, 2, controller.signal),
        (error) => {
          assert.equal(error.name, "AbortError", "digest rejects with the cancellation rather than partial results");
          return true;
        },
      );
      assert.equal(commentRequests, 0, "no comment request is issued after cancellation");
    });
  });
});

test("buildDigest propagates an abort raised during a comment request and issues no further comment requests", async () => {
  await withDigestToken(async () => {
    const controller = new AbortController();
    const requestedSlugs = [];

    await withMockedFetch(async (_url, init) => {
      const request = JSON.parse(init.body);
      if (request.query.includes("ProductHuntPosts")) {
        return postsResponse(digestPosts(6));
      }

      if (request.query.includes("ProductHuntPostComments")) {
        const slug = request.variables.postSlug;
        requestedSlugs.push(slug);
        if (slug === "post-1") {
          controller.abort();
          return new Promise((_resolve, reject) => {
            const signal = init.signal;
            const fail = () =>
              reject(signal?.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted.", "AbortError"));
            if (signal?.aborted) {
              fail();
              return;
            }
            signal?.addEventListener("abort", fail, { once: true });
          });
        }
        return commentsResponse("Useful feedback");
      }

      throw new Error("Unexpected Product Hunt query");
    }, async () => {
      const { buildDigest } = await import("../extensions/index.ts");

      await assert.rejects(
        buildDigest("2026-12-05", 6, 2, controller.signal),
        (error) => {
          assert.equal(error.name, "AbortError", "digest rejects with the cancellation rather than partial results");
          return true;
        },
      );
      assert.deepEqual(requestedSlugs, ["post-0", "post-1"], "no further comment request is issued after the abort");
    });
  });
});

test("buildDigest stops before the next post when the signal aborts during a successful comment request", async () => {
  await withDigestToken(async () => {
    const controller = new AbortController();
    const requestedSlugs = [];

    await withMockedFetch(async (_url, init) => {
      const request = JSON.parse(init.body);
      if (request.query.includes("ProductHuntPosts")) {
        return postsResponse(digestPosts(4));
      }

      if (request.query.includes("ProductHuntPostComments")) {
        const slug = request.variables.postSlug;
        requestedSlugs.push(slug);
        if (slug === "post-1") controller.abort();
        return commentsResponse("Useful feedback");
      }

      throw new Error("Unexpected Product Hunt query");
    }, async () => {
      const { buildDigest } = await import("../extensions/index.ts");

      await assert.rejects(
        buildDigest("2026-12-05", 4, 2, controller.signal),
        (error) => {
          assert.equal(error.name, "AbortError", "the loop guard rejects even when the in-flight request resolved");
          return true;
        },
      );
      assert.deepEqual(requestedSlugs, ["post-0", "post-1"], "no further comment request is issued after the abort");
    });
  });
});

test("buildDigest keeps a post without comments on an ordinary per-post failure", async () => {
  await withDigestToken(async () => {
    await withMockedFetch(async (_url, init) => {
      const request = JSON.parse(init.body);
      if (request.query.includes("ProductHuntPosts")) {
        return postsResponse(digestPosts(3));
      }

      if (request.query.includes("ProductHuntPostComments")) {
        if (request.variables.postSlug === "post-1") {
          return response({ errors: [{ message: "Comments unavailable." }] }, 500);
        }
        return commentsResponse("Useful feedback");
      }

      throw new Error("Unexpected Product Hunt query");
    }, async () => {
      const { buildDigest } = await import("../extensions/index.ts");
      const result = await buildDigest("2026-12-05", 3, 2, undefined);

      assert.deepEqual(result.posts.map((post) => post.slug), ["post-0", "post-1", "post-2"]);
      assert.equal(result.posts[1].comments, undefined, "the failed post is kept without comments");
      assert.deepEqual(result.posts[0].comments?.map((comment) => comment.body), ["Useful feedback"]);
      assert.deepEqual(result.posts[2].comments?.map((comment) => comment.body), ["Useful feedback"]);
    });
  });
});

test("buildDigest returns posts untouched and issues no comment requests when commentsPerPost <= 0", async () => {
  await withDigestToken(async () => {
    let commentRequests = 0;

    await withMockedFetch(async (_url, init) => {
      const request = JSON.parse(init.body);
      if (request.query.includes("ProductHuntPosts")) {
        return postsResponse(digestPosts(3));
      }
      if (request.query.includes("ProductHuntPostComments")) {
        commentRequests += 1;
      }
      throw new Error("Unexpected Product Hunt query");
    }, async () => {
      const { buildDigest } = await import("../extensions/index.ts");
      const result = await buildDigest("2026-12-05", 3, 0, undefined);

      assert.deepEqual(result.posts.map((post) => post.slug), ["post-0", "post-1", "post-2"]);
      assert.ok(result.posts.every((post) => post.comments === undefined));
      assert.equal(commentRequests, 0);
    });
  });
});
