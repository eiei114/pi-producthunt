# Changelog

All notable changes to this project will be documented in this file.

This project follows semantic versioning.

## Unreleased

## [0.3.28] - 2026-12-29

### Changed

- Dependabot: chore(deps-dev): bump @types/node from 26.6.11 to 26.6.12 in the npm-dependencies group across 1 directory (#112).

## [0.3.27] - 2026-12-16

### Fixed

- Guard `/producthunt:login` when the host has no interactive UI. It now reports `Product Hunt error: producthunt:login requires interactive input. Set PRODUCTHUNT_ACCESS_TOKEN instead.` through the same command error path as the other commands instead of calling `ctx.ui.input` and silently ending. Interactive hosts keep the existing input, trim, save and notice flow unchanged, and the `PRODUCTHUNT_ACCESS_TOKEN` environment path is untouched. Add `tests/command-login-headless.test.mjs` to pin both branches with a fake ExtensionAPI and an isolated auth directory.

## [0.3.26] - 2026-12-10

### Removed

- Drop `docs/template-checklist.md` from the shipped docs. It was a bootstrap checklist for scaffolding a new Pi extension repo (Vault notes, repository name, GitHub About/topics, first issues), not documentation for using `pi-producthunt`, and it shipped in the npm tarball via the `docs/` package path. The smoke test's corrupted-checklist assertion now covers only `docs/release.md`.

## [0.3.25] - 2026-12-10

### Fixed

- Bound Product Hunt GraphQL requests with a deadline: `executeProductHuntGraphQL` now races the whole call — the `fetch` wait and the body read — against `PRODUCTHUNT_REQUEST_TIMEOUT_MS` (15 s), combined with any caller signal through `AbortSignal.any`. An endpoint that accepts the connection and then stalls fails with `Product Hunt request timed out after 15000ms` instead of hanging `/producthunt:status`, `research` and `digest` with no output, and keeps the status and rate-limit fields when the response headers already arrived. A caller-provided abort still wins and keeps its own reason.

## [0.3.24] - 2026-12-08

### Fixed

- Preserve Product Hunt rate-limit metadata in single-post lookups: `getPost()` now returns the `rateLimit` from the GraphQL response alongside the post details, matching `getPosts`, `searchPosts`, `getPostComments`, `researchTopic` and `getViewer`, so `producthunt_get_post` tool details and `/producthunt:post` callers no longer lose it. `PostDetails` gains an optional `rateLimit` field; the markdown output of `formatPostDetails` is unchanged.

## [0.3.23] - 2026-12-07

### Added

- Expose pagination cursors on the agent tool surface: `producthunt_get_posts`, `producthunt_search_posts` and `producthunt_get_post_comments` now declare an optional `after` string parameter, documented as the `pageInfo.endCursor` returned by the previous result, so agents can page through launch lists, ranked search pools and comments instead of guessing an undocumented field. Post lists and comment lists also print that cursor as a `Next page cursor:` line in the model-visible tool output, after truncation, so the value survives both truncation and serializers that forward only tool content; the empty-result paths print it too. The execute handlers already forwarded `after` to `lib/client.ts`, which stays unchanged, and cursorless calls behave exactly as before.

## [0.3.22] - 2026-12-07

### Fixed

- Show the Product Hunt rate-limit line in digest, research, topic-watchlist and product-card markdown outputs: `formatDigest`, `formatResearch`, `formatTopicWatchlist` and `formatProductCards` now append the same `Rate limit: remaining/limit remaining, reset Ns` line that `formatPostList` and `formatComments` already render, and still omit it when no rate limit is present. Also remove the dead `"query" in result` ternary in `formatDigest`.

## [0.3.21] - 2026-12-05

### Fixed

- Decode numeric HTML entities in Product Hunt comment text: `stripHtml` now decodes decimal and hex references (`&#39;`, `&#x27;`, `&#8212;`, …) plus the named subset Product Hunt emits (`&nbsp;`, `&mdash;`, `&ndash;`, `&hellip;`, `&apos;`, `&rarr;`, `&middot;`), so digest excerpts, comment reaction samples and product-card signal lines read as prose instead of raw escapes. Decoding stays a single pass (`&amp;lt;` remains `&lt;`), and NUL, out-of-range or surrogate code points are left verbatim so output stays well-formed.

## [0.3.20] - 2026-12-05

### Fixed

- Stop digest comment enrichment when the request is cancelled: `buildDigest` now reuses the shared `throwIfCancelled`/`isCancellation` helpers, so a cancelled `/producthunt:digest` rejects instead of swallowing the abort, returning posts without comments, and issuing further comment requests. Ordinary per-post comment failures still fall back to the post without comments.

## [0.3.19] - 2026-12-05

### Changed

- Rewrite the README Release section to the repository's actual manual-dispatch flow. It no longer teaches `npm version patch` plus `git push`: bump `package.json` and `CHANGELOG.md` in a pull request, merge it to `main`, then run **Auto Release** on `main` for the tag and GitHub Release, then separately run **Publish to npm** with that tag as `ref`. Merging publishes nothing.

## [0.3.18] - 2026-12-04

### Fixed

- Reject impossible calendar dates such as `2026-02-30` or `2023-02-29` in `dateRangeForDay`, so the digest command and the `date` parameter of `producthunt_get_posts`/`producthunt_digest` fail with `Invalid date.` instead of silently querying a shifted day. The calendar check is shared with `formatLaunchDate`.

## [0.3.17] - 2026-12-03

### Fixed

- Stop Product Hunt topic research enrichment when the request is cancelled, instead of swallowing the abort and returning apparently complete results while later comment batches keep running.
- Keep truncated Product Hunt output well-formed: `truncateMarkdown` no longer cuts between the two UTF-16 units of an emoji, so a truncated digest, post list, comment or watchlist never shows a lone surrogate instead of the character it intended to keep.

## [0.3.16] - 2026-11-20

### Changed

- Update the pinned Pi SDK development dependencies to 1.5.2 and verify the extension against the actual Pi host.

## [0.3.15] - 2026-11-07

### Changed

- Pin the Pi SDK development dependencies to 1.5.0 and verify the Product Hunt extension against the actual Pi host.
- Update the compatibility notes for Pi SDK 1.5.0, including the move of tool argument validation to `@earendil-works/pi-schema`.

## [0.3.14] - 2026-11-05

### Changed

- Collapse the set-level comment-signal helpers (`analyzeCommentSignals`, `classifyComments`, `summarizeCommentSignalLabel`) onto one shared normalization and priority pass, and have the single-comment `commentSignalWeight` helper reuse the same normalizer and classifier instead of its own duplicated switch.

### Fixed

- Document the shipped 0.3.13 release, which had a matching git tag but no CHANGELOG section.

## [0.3.13] - 2026-11-02

### Changed

- Fetch topic-research comments in batches of four to reduce serial API wait time while preserving result order and per-post fallbacks.

## [0.3.12] - 2026-10-17

### Changed

- Avoid reprocessing comment text while ranking and summarizing watchlist entries.
- Pin the Pi SDK development dependencies to 1.2.0 and verify the extension in the actual Pi RPC host.

## [0.3.10] - 2026-09-30

### Changed

- Update `@earendil-works/pi-*` dependencies to `0.99.1`.

## [0.3.9] - 2026-09-27

- chore: periodic patch bump after 7+ days without npm publish





All notable changes to this project will be documented in this file.

This project follows semantic versioning.

## Unreleased
## [0.3.8] - 2026-09-28

- chore: periodic patch bump after 7+ days without npm publish

## [0.3.7] - 2026-09-28

- chore: periodic patch bump after 7+ days without npm publish

## [0.3.6] - 2026-09-28

- chore: periodic patch bump after 7+ days without npm publish

## [0.3.5] - 2026-09-28

- chore: periodic patch bump after 7+ days without npm publish

## [0.3.4] - 2026-08-22

### Changed

- Merge the 2026-08-22 managed OSS dependency and maintenance PR batch.
## [0.3.3] - 2026-08-04

### Changed

- Bump package version for the Discord release webhook verification.
## [0.3.2] - 2026-07-21

### Changed

- Strip UTM tracking query parameters from Product Hunt URLs in tool/command markdown output while preserving other query parameters.
- Add Buy Me a Coffee sponsor button to README and native GitHub funding link via `.github/FUNDING.yml`.
## [0.3.1] - 2026-07-03

### Fixed

- `getPostComments` now uses `NEWEST` order instead of `RANKING` (Product Hunt API does not accept
  `RANKING` for comments, causing all comment fetches to fail).
- `researchTopic` default search pool reduced from 75 to 20 to stay under the Product Hunt API query
  complexity cap. The `searchPool` parameter is now exposed on `producthunt_topic_watchlist` and
  `producthunt_research_topic` tools/commands for callers who need a wider scan.
- `searchPosts` default search pool reduced from 50 to 20 for the same complexity reason.

### Added

- `searchPool` parameter on `producthunt_topic_watchlist`, `producthunt_research_topic`,
  `producthunt_research_product_cards`, and `/producthunt:watchlist` / `/producthunt:research` / `/producthunt:cards`.
- `docs/watchlist.md` sections describing ranking algorithm, comment signal classification, bounded
  rationale, and search pool guidance.
- Tests for rationale truncation with many topics and pre-truncated rationale display.
## [0.3.0] - 2026-07-02

### Added

- Bounded markdown product cards for research-pack note workflows.
- `producthunt_research_product_cards` agent tool and `/producthunt:cards` command.
- `docs/research-pack.md` with when to prefer product cards over raw tool output.
- Tests for single-card, multi-card, and empty-result formatting.
## [0.2.0] - 2026-06-28

### Added

- Auth diagnostics for `/producthunt:status` and `producthunt_status` report active token source (environment vs stored login).
- Actionable recovery guidance for missing tokens, unreadable auth files, invalid stored tokens, and API validation failures.
- Tests for env, stored, missing, unreadable, and invalid token scenarios.
- Compact topic watchlist output with bounded rationale fields (`why promising`, `launch timing`, `next url`).
- `producthunt_topic_watchlist` agent tool and `/producthunt:watchlist` command for revisit-only shortlists.
- Watchlist derivation from topic research and digest workflows.
- `docs/watchlist.md` explaining when to use watchlist vs full research or digest output.

### Changed

- `inspectStoredAccessToken()` distinguishes missing, unreadable, and invalid stored login files.
## [0.1.4] - 2026-06-27

### Changed

- Aligned README structure with the current Pi extension template while preserving Product Hunt authentication, commands, and agent tool documentation.
## [0.1.3] - 2026-06-05

### Changed

- Patch bump to verify npm publish workflow.
## [0.1.2] - 2026-06-05

### Changed

- Removed stale template scaffolding docs from the published package.
## [0.1.1] - 2026-06-01

### Changed

- Publish workflow now supports npm publishing on merged package version bumps in addition to tags, releases, and manual dispatch.
- Publish workflow now installs a current npm CLI so npm Trusted Publishing OIDC is supported.
- CI and publish workflow commands no longer include literal trailing `\\n` text.
## [0.1.0] - YYYY-MM-DD

### Added

- Initial Pi package template.
- Example extension, Agent Skill, prompt, and theme.
- CI and npm Trusted Publishing workflow.
