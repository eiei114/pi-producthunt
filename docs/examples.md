# Examples

Pi Product Hunt ships one extension entrypoint and typed agent tools for Product Hunt research.

## Local development

Load the checkout into Pi without publishing:

```bash
pi -e .
```

Authenticate and verify access:

```txt
/producthunt:login
/producthunt:status
```

## Interactive commands

`extensions/index.ts` registers human-facing `/producthunt:*` commands. These ask for input when needed:

```txt
/producthunt:today
/producthunt:search
/producthunt:post
/producthunt:comments
/producthunt:digest
/producthunt:research
/producthunt:watchlist
/producthunt:cards
```

Example flow:

```txt
/producthunt:search
```

Then enter a topic such as `AI coding agent` when Pi prompts for it.

## Agent tools

The same extension registers typed tools for autonomous research:

```txt
producthunt_status()
producthunt_get_posts({ limit: 5 })
producthunt_search_posts({ query: "AI coding agent", limit: 10 })
producthunt_get_post({ ref: "example-product-slug" })
producthunt_get_post_comments({ ref: "example-product-slug", limit: 10 })
producthunt_research_topic({ query: "AI coding agent", limit: 5, searchPool: 20, commentsPerPost: 3 })
producthunt_topic_watchlist({ query: "AI coding agent", limit: 5, searchPool: 20 })
producthunt_research_product_cards({ query: "AI coding agent", limit: 5, searchPool: 20 })
producthunt_digest({ limit: 10, commentsPerPost: 3 })
```

`producthunt_get_posts`, `producthunt_search_posts` and `producthunt_get_post_comments` accept an optional `after` cursor. When a result has more pages, the tool output ends with a `Next page cursor:` line carrying the `pageInfo.endCursor`; pass that value as `after` to read the next page:

```txt
producthunt_get_posts({ date: "2026-06-01", limit: 20 })
producthunt_get_posts({ date: "2026-06-01", limit: 20, after: "endCursor-from-the-first-call" })
producthunt_get_post_comments({ ref: "example-product-slug", limit: 20 })
producthunt_get_post_comments({ ref: "example-product-slug", limit: 20, after: "endCursor-from-the-first-comments-call" })
producthunt_search_posts({ query: "AI coding agent", limit: 10, searchPool: 10 })
producthunt_search_posts({ query: "AI coding agent", limit: 10, searchPool: 10, after: "endCursor-from-the-first-search-call" })
```

Each cursor belongs to the tool that produced it: a comments cursor continues `post.comments`, a posts or search cursor continues the `posts` connection.

`producthunt_search_posts` pages over its ranked candidate pool, not over the filtered matches: `after` continues the pool page, and only up to `limit` matches are kept from each pool page. Keep `searchPool` at or below `limit` when paging so no match inside a pool page is dropped, and note that a page with no kept matches can still carry a next page cursor.

## Related docs

- [`watchlist.md`](watchlist.md) — when to use watchlists vs digests
- [`research-pack.md`](research-pack.md) — product card output examples
