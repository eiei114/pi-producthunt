import type { AuthValidationResult, ProductHuntAuthDiagnostics } from "./auth-diagnostics.ts";
import type { CommentSummary, PageInfo, PostCommentsResult, PostConnectionResult, PostDetails, PostListItem, ResearchTopicResult, ViewerResult, WatchlistEntry } from "./types.ts";
import { formatProductCard, formatProductCards as formatProductCardsRaw } from "./product-card.ts";
import { stripHtml, truncateSingleLine } from "./text.ts";
import { displayProductHuntUrl } from "./urls.ts";
import { deriveWatchlistEntries } from "./watchlist.ts";

export { formatProductCard };
export type { ProductCardPost } from "./product-card.ts";

const DEFAULT_MAX_CHARS = 16_000;

export function formatAuthStatusReport(
  diagnostics: ProductHuntAuthDiagnostics,
  validation: AuthValidationResult,
): string {
  const lines = ["# Product Hunt Authentication", ""];

  lines.push("## Token source");
  if (diagnostics.activeSource === "environment") {
    lines.push("- Active source: environment variable (PRODUCTHUNT_ACCESS_TOKEN)");
  } else if (diagnostics.activeSource === "stored") {
    lines.push("- Active source: stored login (/producthunt:login)");
  } else {
    lines.push("- Active source: none");
  }

  lines.push(`- Stored login file: ${diagnostics.storedLoginPresent ? "present" : "absent"} (${diagnostics.authFilePath})`);
  if (diagnostics.storedLoginShadowed) {
    lines.push("- Note: stored login exists but environment token takes precedence.");
  }
  lines.push(`- Precedence: ${diagnostics.precedence}`);

  lines.push("", "## API validation");
  if (validation.ok) {
    const viewer = validation.username
      ? `@${validation.username}`
      : "token accepted; no viewer username returned for this token scope";
    lines.push(`- Status: OK - ${viewer}`);
    const rateLimit = formatRateLimit(validation.rateLimit);
    if (rateLimit) lines.push(rateLimit.trim());
  } else if (validation.failure) {
    lines.push(`- Status: failed (${validation.failure.code})`);
    lines.push(`- Reason: ${validation.failure.message}`);
    lines.push("", "## Recovery");
    validation.failure.recovery.forEach((step) => lines.push(`- ${step}`));
  } else if (diagnostics.failure) {
    lines.push(`- Status: not attempted (${diagnostics.failure.code})`);
    lines.push(`- Reason: ${diagnostics.failure.message}`);
    lines.push("", "## Recovery");
    diagnostics.failure.recovery.forEach((step) => lines.push(`- ${step}`));
  }

  return truncateMarkdown(lines.join(String.fromCharCode(10)));
}


export function formatStatus(result: ViewerResult): string {
  const viewer = result.username ? `@${result.username}` : "token valid; no viewer returned for this token scope";
  return truncateMarkdown(`Product Hunt API status: ${viewer}${formatRateLimit(result.rateLimit)}`);
}

export function formatPostList(title: string, result: PostConnectionResult): string {
  const lines = [`# ${title}`, ""];
  if (result.posts.length === 0) {
    lines.push("No Product Hunt posts found.");
    return truncateMarkdown(lines.join("\n")) + formatPagination(result.pageInfo);
  }

  result.posts.forEach((post, index) => {
    lines.push(`${index + 1}. ${formatPostHeadline(post)}`);
    lines.push(`   - ${post.tagline ?? "No tagline"}`);
    lines.push(`   - votes: ${post.votesCount ?? "?"}, comments: ${post.commentsCount ?? "?"}`);
    lines.push(`   - slug: ${post.slug}`);
    if (post.url) lines.push(`   - url: ${displayProductHuntUrl(post.url, post.slug)}`);
    if (post.topics.length) lines.push(`   - topics: ${post.topics.map((topic) => topic.name).join(", ")}`);
  });

  lines.push(formatRateLimit(result.rateLimit));
  return truncateMarkdown(lines.join("\n")) + formatPagination(result.pageInfo);
}

export function formatPostDetails(post: PostDetails): string {
  const lines = [`# ${post.name}`, ""];
  lines.push(post.tagline ?? "No tagline");
  lines.push("");
  if (post.description) lines.push(post.description, "");
  lines.push(`- slug: ${post.slug}`);
  lines.push(`- votes: ${post.votesCount ?? "?"}`);
  lines.push(`- comments: ${post.commentsCount ?? "?"}`);
  if (post.featuredAt) lines.push(`- featured: ${post.featuredAt}`);
  if (post.url) lines.push(`- Product Hunt: ${displayProductHuntUrl(post.url, post.slug)}`);
  if (post.website) lines.push(`- website: ${post.website}`);
  if (post.topics.length) lines.push(`- topics: ${post.topics.map((topic) => topic.name).join(", ")}`);
  if (post.makers.length) lines.push(`- makers: ${post.makers.map(formatMaker).join(", ")}`);
  return truncateMarkdown(lines.join("\n"));
}

export function formatComments(result: PostCommentsResult): string {
  const lines = [`# Comments: ${result.post.name}`, ""];
  if (!result.comments.length) {
    lines.push("No comments found.");
    return truncateMarkdown(lines.join("\n")) + formatPagination(result.pageInfo);
  }

  result.comments.forEach((comment, index) => {
    lines.push(`## ${index + 1}. ${comment.user ? formatMaker(comment.user) : "Unknown user"}`);
    lines.push(`votes: ${comment.votesCount ?? "?"}, replies: ${comment.repliesCount ?? 0}`);
    lines.push("");
    lines.push(stripHtml(comment.body));
    lines.push("");
  });

  lines.push(formatRateLimit(result.rateLimit));
  return truncateMarkdown(lines.join("\n")) + formatPagination(result.pageInfo);
}

export function formatDigest(date: string, result: ResearchTopicResult | PostConnectionResult): string {
  const posts = result.posts;
  const lines = [`# Product Hunt Digest ${date}`, ""];
  lines.push("## Top launches");
  posts.forEach((post, index) => {
    lines.push(`${index + 1}. ${formatPostHeadline(post)}`);
    lines.push(`   - tagline: ${post.tagline ?? ""}`);
    lines.push(`   - votes: ${post.votesCount ?? "?"}, comments: ${post.commentsCount ?? "?"}`);
    lines.push(`   - url: ${displayProductHuntUrl(post.url, post.slug)}`);
    lines.push("   - why notable: ");
    const comments = getInlineComments(post);
    if (comments.length) {
      lines.push("   - reaction samples:");
      comments.slice(0, 3).forEach((comment) => {
        lines.push(`     - ${truncateSingleLine(stripHtml(comment.body), 180)}`);
      });
    }
  });

  lines.push("", "## Signals", "- AI:", "- DevTools:", "- Consumer:", "- Design:", "- Productivity:");
  lines.push("", "## User reactions", "- Praise:", "- Complaints:", "- Questions:", "- Pricing concerns:");
  lines.push("", formatWatchlistSection(deriveWatchlistEntries({ query: date, posts })));
  lines.push(formatRateLimit(result.rateLimit));
  return truncateMarkdown(lines.join("\n"));
}

function getInlineComments(post: PostListItem | (PostListItem & { comments?: CommentSummary[] })): CommentSummary[] {
  const maybeComments = (post as { comments?: unknown }).comments;
  return Array.isArray(maybeComments) ? (maybeComments as CommentSummary[]) : [];
}

export function formatResearch(result: ResearchTopicResult): string {
  const lines = [`# Product Hunt Research: ${result.query}`, ""];
  if (!result.posts.length) {
    lines.push("No matching posts found in the current ranking pool.", "");
    lines.push(formatWatchlistSection([], result.query));
    lines.push(formatRateLimit(result.rateLimit));
    return truncateMarkdown(lines.join("\n"));
  }

  result.posts.forEach((post, index) => {
    lines.push(`## ${index + 1}. ${formatPostHeadline(post)}`);
    lines.push(post.tagline ?? "");
    lines.push(`votes: ${post.votesCount ?? "?"}, comments: ${post.commentsCount ?? "?"}`);
    lines.push(`url: ${displayProductHuntUrl(post.url, post.slug)}`);
    if (post.topics.length) lines.push(`topics: ${post.topics.map((topic) => topic.name).join(", ")}`);
    if (post.comments?.length) {
      lines.push("", "### Comment signals");
      post.comments.forEach((comment) => lines.push(`- ${truncateSingleLine(stripHtml(comment.body), 220)}`));
    }
    lines.push("");
  });

  lines.push("## Synthesis prompts", "- Shared positioning pattern:", "- Repeated complaint:", "- Underserved user:", "- Follow-up searches:");
  lines.push("", formatWatchlistSection(deriveWatchlistEntries(result), result.query));
  lines.push(formatRateLimit(result.rateLimit));
  return truncateMarkdown(lines.join("\n"));
}

export function formatTopicWatchlist(result: ResearchTopicResult, maxEntries?: number): string {
  const entries = deriveWatchlistEntries(result, maxEntries);
  return truncateMarkdown(formatWatchlistSection(entries, result.query) + formatRateLimit(result.rateLimit));
}

export function formatProductCards(result: ResearchTopicResult): string {
  return truncateMarkdown(formatProductCardsRaw(result) + formatRateLimit(result.rateLimit));
}

export function formatWatchlistSection(entries: WatchlistEntry[], query?: string): string {
  const lines = [query ? `## Topic watchlist: ${query}` : "## Topic watchlist", ""];
  if (!entries.length) {
    lines.push("No promising products to watch yet.");
    return lines.join("\n");
  }

  entries.forEach((entry, index) => {
    lines.push(`${index + 1}. ${entry.name} (${entry.slug})`);
    lines.push(`   - why promising: ${entry.whyPromising}`);
    lines.push(`   - launch timing: ${entry.launchTiming}`);
    lines.push(`   - next url: ${displayProductHuntUrl(entry.nextUrl, entry.slug)}`);
  });

  return lines.join("\n");
}

export function truncateMarkdown(markdown: string, maxChars = DEFAULT_MAX_CHARS): string {
  if (markdown.length <= maxChars) return markdown;
  let end = maxChars;
  const before = markdown.charCodeAt(end - 1);
  const after = markdown.charCodeAt(end);
  // Move the cutoff before the pair if it falls between its UTF-16 code units.
  if (before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff) {
    end -= 1;
  }
  return `${markdown.slice(0, end)}\n\n[Truncated: ${markdown.length - maxChars} chars omitted]`;
}

function formatPostHeadline(post: PostListItem): string {
  return `${post.name} (${post.slug})`;
}

function formatMaker(maker: { name: string; username?: string | null }): string {
  return maker.username ? `${maker.name} (@${maker.username})` : maker.name;
}

function formatPagination(pageInfo: PageInfo | undefined): string {
  const cursor = pageInfo?.endCursor;
  if (!pageInfo?.hasNextPage || !cursor) return "";
  return `\n\nNext page cursor: ${cursor}\nPass it as \`after\` to fetch the next page.`;
}

function formatRateLimit(rateLimit: { limit?: string; remaining?: string; reset?: string } | undefined): string {
  if (!rateLimit?.remaining) return "";
  return `\n\nRate limit: ${rateLimit.remaining}/${rateLimit.limit ?? "?"} remaining, reset ${rateLimit.reset ?? "?"}s`;
}

