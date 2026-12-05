import assert from "node:assert/strict";
import test from "node:test";

const {
  COMMENT_SIGNAL_LABELS,
  analyzeCommentSignals,
  classifyCommentText,
  classifyComments,
  commentSignalWeight,
  summarizeCommentSignalLabel,
} = await import("../lib/comment-signals.ts");
const { formatLaunchDate, formatLaunchTiming } = await import("../lib/launch-timing.ts");
const { stripHtml, truncateSingleLine } = await import("../lib/text.ts");
const { formatPostList, truncateMarkdown } = await import("../lib/format.ts");

test("stripHtml decodes entities and preserves line breaks from br tags", () => {
  assert.equal(stripHtml("Great<br>tool &amp; launch"), "Great\ntool & launch");
  assert.equal(stripHtml("A<BR />B &lt; &gt; &quot; &#39;"), "A\nB < > \" '");
  assert.equal(stripHtml("<p>Hello</p>"), "Hello");
});

test("stripHtml separates adjacent paragraphs without splitting inline-formatted words", () => {
  assert.equal(stripHtml("<p>Looks use<strong>ful</strong></P ><p>Pricing details</p>"), "Looks useful\nPricing details");
});

test("stripHtml decodes the named entities Product Hunt emits", () => {
  assert.equal(stripHtml("Ship &amp; faster &mdash; today"), "Ship & faster — today");
  assert.equal(
    stripHtml("a&nbsp;b &ndash; c &hellip; &apos;d&rarr;e &middot; f"),
    "a\u00a0b – c … 'd→e · f",
  );
});

test("stripHtml decodes decimal and hex numeric references", () => {
  assert.equal(stripHtml("Ship&#x27;s &#39;ok&#39; &#8212; go"), "Ship's 'ok' — go");
});

test("stripHtml decodes mixed-case hex references and keeps emoji output well-formed", () => {
  const result = stripHtml("Launch &#X1F680; now");
  assert.equal(result, "Launch 🚀 now");
  assert.equal(result.isWellFormed(), true);
  const truncated = truncateSingleLine(result, 9);
  assert.equal(truncated.isWellFormed(), true);
  assert.equal(truncated, "Launch …");
});

test("stripHtml leaves out-of-range, surrogate and NUL numeric references verbatim", () => {
  for (const reference of ["&#x110000;", "&#1114112;", "&#xD83D;", "&#55357;", "&#0;", "&#x0;"]) {
    const result = stripHtml(`ok ${reference} 🚀`);
    assert.equal(result, `ok ${reference} 🚀`);
    assert.equal(result.isWellFormed(), true);
  }
});

test("stripHtml decodes entities in a single pass without double-decoding", () => {
  assert.equal(stripHtml("&amp;lt;"), "&lt;");
  assert.equal(stripHtml("&amp;#x27;"), "&#x27;");
});

test("truncateSingleLine collapses whitespace and adds ellipsis", () => {
  assert.equal(truncateSingleLine("  one   two  ", 20), "one two");
  assert.equal(truncateSingleLine("abcdefghijklmnopqrstuvwxyz", 10), "abcdefghi…");
});

test("truncateSingleLine backs off when the cutoff splits an emoji", () => {
  const maxChars = 3;
  const result = truncateSingleLine("A🚀BC", maxChars);
  assert.equal(result.isWellFormed(), true);
  assert.equal(result, "A…");
  assert.ok(result.length <= maxChars);
});

test("truncateSingleLine keeps an emoji that fits before the ellipsis", () => {
  const maxChars = 4;
  const result = truncateSingleLine("A🚀BC", maxChars);
  assert.equal(result.isWellFormed(), true);
  assert.equal(result, "A🚀…");
  assert.equal(result.length, maxChars);
});

test("truncateMarkdown backs off when the cutoff splits an emoji", () => {
  // Cover a slice-splitting index and an index one unit late: the emoji
  // straddles units 1-2 in "A🚀BC" and units 2-3 in "AB🚀C".
  for (const markdown of ["A🚀BC", "AB🚀C"]) {
    const maxChars = markdown.indexOf("🚀") + 1;
    const result = truncateMarkdown(markdown, maxChars);
    assert.equal(result.isWellFormed(), true, markdown);
    const prefix = markdown.slice(0, maxChars - 1);
    assert.equal(result, `${prefix}\n\n[Truncated: ${markdown.length - maxChars} chars omitted]`);
  }
});

test("truncateMarkdown keeps an emoji that ends exactly at maxChars", () => {
  const result = truncateMarkdown("A🚀BC", 3);
  assert.equal(result.isWellFormed(), true);
  assert.equal(result, "A🚀\n\n[Truncated: 2 chars omitted]");
});

test("truncateMarkdown does not move the cutoff at a code-point boundary", () => {
  const result = truncateMarkdown("ABC🚀D", 3);
  assert.equal(result.isWellFormed(), true);
  assert.equal(result, "ABC\n\n[Truncated: 3 chars omitted]");
});

test("truncateMarkdown keeps the ASCII budget and omitted count unchanged", () => {
  const markdown = "abcdefghijklmnopqrstuvwxyz";
  const maxChars = 10;
  const result = truncateMarkdown(markdown, maxChars);
  assert.equal(result, "abcdefghij\n\n[Truncated: 16 chars omitted]");
  assert.equal(result.slice(0, maxChars), markdown.slice(0, maxChars));
});

test("formatPostList stays well-formed when a small budget cuts an emoji tagline", () => {
  const markdown = formatPostList("Today", {
    posts: [
      { id: "p1", name: "Rocket", slug: "rocket", tagline: "Ship faster 🚀", topics: [] },
    ],
  });
  const maxChars = markdown.indexOf("🚀") + 1;
  const result = truncateMarkdown(markdown, maxChars);
  assert.equal(result.isWellFormed(), true);
  assert.ok(result.startsWith(markdown.slice(0, maxChars - 1)));
  assert.ok(result.includes(`[Truncated: ${markdown.length - maxChars} chars omitted]`));
});

test("formatLaunchDate accepts ISO timestamps and rejects invalid values", () => {
  assert.equal(formatLaunchDate("2026-06-01T10:00:00Z"), "2026-06-01");
  assert.equal(formatLaunchDate("2024-02-29T23:30:00-08:00"), "2024-02-29");
  assert.equal(formatLaunchDate("2000-02-29"), "2000-02-29");
  assert.equal(formatLaunchDate("not-a-date"), null);
  assert.equal(formatLaunchDate(null), null);
});

test("formatLaunchDate rejects impossible calendar dates", () => {
  for (const date of ["2026-00-01", "2026-13-01", "2026-01-00", "2026-01-32", "2026-04-31", "2026-02-29", "1900-02-29"]) {
    assert.equal(formatLaunchDate(`${date}T10:00:00Z`), null, date);
  }
});

test("formatLaunchTiming prefers featuredAt over createdAt", () => {
  assert.equal(
    formatLaunchTiming({ featuredAt: "2026-06-01T10:00:00Z", createdAt: "2026-05-31T09:00:00Z" }),
    "Featured 2026-06-01",
  );
  assert.equal(
    formatLaunchTiming({ featuredAt: null, createdAt: "2026-05-31T09:00:00Z" }),
    "Launched 2026-05-31",
  );
  assert.equal(formatLaunchTiming({ featuredAt: null, createdAt: null }), "Launch date unavailable");
});

test("formatLaunchTiming skips impossible launch dates", () => {
  assert.equal(
    formatLaunchTiming({ featuredAt: "2026-02-29T10:00:00Z", createdAt: "2026-02-28T09:00:00Z" }),
    "Launched 2026-02-28",
  );
  assert.equal(
    formatLaunchTiming({ featuredAt: "2026-02-29T10:00:00Z", createdAt: "2026-02-30T09:00:00Z" }),
    "Launch date unavailable",
  );
});

test("classifyCommentText prioritizes pricing over positive and question signals", () => {
  assert.equal(classifyCommentText("what is the pricing?"), "pricing");
  assert.equal(classifyCommentText("love this launch"), "positive");
  assert.equal(classifyCommentText("how does support work?"), "question");
  assert.equal(classifyCommentText("plain update"), "none");
});

test("classifyComments prioritizes pricing across the full comment set", () => {
  const comments = [
    { id: "c1", body: "love this launch", user: { name: "User" } },
    { id: "c2", body: "what is the pricing?", user: { name: "User" } },
  ];
  assert.equal(classifyComments(comments), "pricing");
});

test("summarizeCommentSignalLabel returns shared labels across formatters", () => {
  const comments = [{ id: "c1", body: "Need pricing details", user: { name: "User" } }];
  assert.equal(summarizeCommentSignalLabel(comments), "commenters ask about pricing");
  assert.equal(classifyComments(comments), "pricing");
  assert.equal(commentSignalWeight(comments[0]), 4);
});

test("summarizeCommentSignalLabel uses fallback only when comments exist without a signal", () => {
  assert.equal(summarizeCommentSignalLabel([]), "");
  assert.equal(
    summarizeCommentSignalLabel([{ id: "c1", body: "Thanks for sharing", user: { name: "User" } }]),
    "comment thread worth sampling",
  );
});

test("analyzeCommentSignals matches the classify, weight, and label seams", () => {
  const comments = [
    { id: "c1", body: "how does support work?", user: { name: "User" } },
    { id: "c2", body: "love this launch", user: { name: "User" } },
    { id: "c3", body: "what is the pricing?", user: { name: "User" } },
    { id: "c4", body: "plain update", user: { name: "User" } },
  ];

  const analysis = analyzeCommentSignals(comments);
  assert.equal(analysis.kind, "pricing");
  assert.equal(analysis.kind, classifyComments(comments));
  assert.equal(analysis.label, summarizeCommentSignalLabel(comments));
  assert.equal(analysis.label, COMMENT_SIGNAL_LABELS.pricing);
  assert.equal(
    analysis.weight,
    comments.reduce((total, comment) => total + commentSignalWeight(comment), 0),
    "aggregate weight must equal the sum of the per-comment weights",
  );
  assert.equal(analysis.weight, 7);
});

test("analyzeCommentSignals keeps priority and weights independent of comment order", () => {
  const pricey = { id: "c1", body: "Is there a subscription plan?", user: { name: "User" } };
  const positive = { id: "c2", body: "Need this today", user: { name: "User" } };
  const question = { id: "c3", body: "When is launch?", user: { name: "User" } };

  const forward = analyzeCommentSignals([pricey, positive, question]);
  const reversed = analyzeCommentSignals([question, positive, pricey]);

  assert.equal(forward.kind, "pricing");
  assert.equal(reversed.kind, "pricing");
  assert.equal(forward.weight, reversed.weight);
  assert.equal(forward.label, reversed.label);
});

test("analyzeCommentSignals reports the sampling fallback only for signal-free comments", () => {
  assert.deepEqual(analyzeCommentSignals([]), {
    kind: "none",
    weight: 0,
    label: "",
  });

  const neutral = analyzeCommentSignals([{ id: "c1", body: "Thanks for sharing", user: { name: "User" } }]);
  assert.equal(neutral.kind, "none");
  assert.equal(neutral.weight, 0);
  assert.equal(neutral.label, "comment thread worth sampling");
});

test("analyzeCommentSignals normalizes HTML escaping like the other seams", () => {
  const comments = [{ id: "c1", body: "Great<br>What is the pricing?", user: { name: "User" } }];

  const analysis = analyzeCommentSignals(comments);
  assert.equal(analysis.kind, classifyCommentText("great what is the pricing?"));
  assert.equal(analysis.kind, "pricing");
  assert.equal(analysis.weight, commentSignalWeight(comments[0]));
});

test("analyzeCommentSignals recognizes a pricing word at the start of a second paragraph", () => {
  const comment = { id: "c1", body: "<p>Looks useful</p><p>Pri<em>cing</em> details</p>", user: { name: "User" } };

  assert.equal(classifyComments([comment]), "pricing");
});

test("comment signals recognize 'need this' across a paragraph boundary", () => {
  const comment = { id: "c1", body: "<p>need </p><p>this</p>", user: { name: "Synthetic" } };

  assert.equal(classifyComments([comment]), "positive");
  assert.equal(commentSignalWeight(comment), 2);
  assert.equal(classifyCommentText("needthis"), "none");
});

test("commentSignalWeight classifies one comment through the shared normalizer and classifier", () => {
  // The set-level helpers share one pass; the single-comment helper is not part
  // of that pass, but it must still reuse the same normalization and priority
  // rules, so its weight always agrees with the shared classifier.
  const cases = [
    { comment: { id: "c1", body: "  WHAT IS THE PRICING?  ", user: { name: "User" } }, expected: 4 },
    { comment: { id: "c2", body: "LOVE<br>this launch", user: { name: "User" } }, expected: 2 },
    { comment: { id: "c3", body: "How does support work?", user: { name: "User" } }, expected: 1 },
    { comment: { id: "c4", body: "plain update", user: { name: "User" } }, expected: 0 },
  ];

  for (const { comment, expected } of cases) {
    assert.equal(commentSignalWeight(comment), expected);
    // A one-comment set exercises the shared pass on the same body.
    assert.equal(commentSignalWeight(comment), analyzeCommentSignals([comment]).weight);
  }
});
