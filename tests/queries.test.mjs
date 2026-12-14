import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const {
  postCommentsQuery,
  postDetailsQuery,
  postsQuery,
  searchPostsQuery,
  viewerQuery,
} = await import("../lib/queries.ts");

const clientSource = readFileSync(new URL("../lib/client.ts", import.meta.url), "utf8");

const DOCUMENTS = {
  viewerQuery: { document: viewerQuery, operation: "ProductHuntViewer", variables: [] },
  postsQuery: {
    document: postsQuery,
    operation: "ProductHuntPosts",
    variables: ["featured", "topic", "postedAfter", "postedBefore", "order", "first", "after"],
  },
  searchPostsQuery: {
    document: searchPostsQuery,
    operation: "ProductHuntSearchPosts",
    variables: ["first", "after"],
  },
  postDetailsQuery: { document: postDetailsQuery, operation: "ProductHuntPost", variables: ["id", "slug"] },
  postCommentsQuery: {
    document: postCommentsQuery,
    operation: "ProductHuntPostComments",
    variables: ["postId", "postSlug", "order", "first", "after"],
  },
};

const PAGINATED_DOCUMENTS = ["postsQuery", "searchPostsQuery"];

function collapsed(document) {
  return document.replace(/\s+/g, " ").trim();
}

/** Returns the `$name: Type` definitions of the operation header, or "" when it takes none. */
function variableDefinitions(document) {
  const text = document.trimStart();
  const operation = /^query\s+\w+/.exec(text);
  assert.ok(operation, "document must open with a named query operation");

  const rest = text.slice(operation[0].length).trimStart();
  if (!rest.startsWith("(")) return "";

  let depth = 0;
  for (let index = 0; index < rest.length; index += 1) {
    if (rest[index] === "(") depth += 1;
    else if (rest[index] === ")") {
      depth -= 1;
      if (depth === 0) return rest.slice(1, index);
    }
  }
  throw new Error("variable definitions are never closed");
}

function declaredVariables(document) {
  return [...variableDefinitions(document).matchAll(/\$(\w+)\s*:/g)].map((match) => match[1]).sort();
}

function braceCounts(document) {
  return {
    open: [...document].filter((char) => char === "{").length,
    close: [...document].filter((char) => char === "}").length,
  };
}

/** Extracts `{ document, variables }` from every `executeProductHuntGraphQL(...)` call in client.ts. */
function clientCallSites(source) {
  const sites = [];
  for (const match of source.matchAll(/executeProductHuntGraphQL(?=\s*[<(])/g)) {
    const open = callParenIndex(source, match.index + match[0].length);
    const args = callArguments(source, open);
    sites.push({ document: args[0].trim(), variables: variableKeys(args[1]) });
  }
  return sites;
}

/** Skips the generic parameter list, so `<{ id: string }>(` still lands on the call parens. */
function callParenIndex(source, fromIndex) {
  let angleDepth = 0;
  for (let index = fromIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "<") angleDepth += 1;
    else if (char === ">") angleDepth -= 1;
    else if (char === "(" && angleDepth === 0) return index;
  }
  throw new Error("executeProductHuntGraphQL call has no argument list");
}

function callArguments(source, openIndex) {
  const args = [];
  let depth = 0;
  let start = openIndex + 1;

  for (let index = openIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(" || char === "[" || char === "{") depth += 1;
    else if (char === ")" || char === "]" || char === "}") depth -= 1;
    else if (char === "," && depth === 1) {
      args.push(source.slice(start, index));
      start = index + 1;
    }

    if (index > openIndex && depth === 0) {
      args.push(source.slice(start, index));
      return args;
    }
  }
  throw new Error("executeProductHuntGraphQL call is never closed");
}

function variableKeys(argument) {
  const literal = argument.trim();
  assert.equal(literal[0], "{", "expected a variables object after the query document");
  return topLevelKeys(literal.slice(0, literal.lastIndexOf("}") + 1));
}

function topLevelKeys(objectLiteral) {
  const inner = objectLiteral.slice(1, -1);
  const keys = [];
  let depth = 0;
  let start = 0;

  const collect = (entry) => {
    const text = entry.trim();
    if (!text) return;
    assert.ok(!text.startsWith("..."), `cannot pin a spread variables entry: ${text}`);
    const match = /^(\w+)\s*:/.exec(text) ?? /^(\w+)$/.exec(text);
    assert.ok(match, `cannot read a variable key from "${text}"`);
    keys.push(match[1]);
  };

  for (let index = 0; index < inner.length; index += 1) {
    const char = inner[index];
    if (char === "{" || char === "[" || char === "(") depth += 1;
    else if (char === "}" || char === "]" || char === ")") depth -= 1;
    else if (char === "," && depth === 0) {
      collect(inner.slice(start, index));
      start = index + 1;
    }
  }
  collect(inner.slice(start));

  return keys;
}

test("every document declares its operation name first", () => {
  for (const [name, pinned] of Object.entries(DOCUMENTS)) {
    assert.match(
      pinned.document.trimStart(),
      new RegExp(`^query ${pinned.operation}[\\s({]`),
      `${name} must open with "query ${pinned.operation}"`,
    );
  }
});

test("every document declares exactly the pinned variables", () => {
  for (const [name, pinned] of Object.entries(DOCUMENTS)) {
    assert.deepEqual(
      declaredVariables(pinned.document),
      [...pinned.variables].sort(),
      `${name} variable declarations changed`,
    );
  }
});

test("paginated documents keep the pageInfo and totalCount contract", () => {
  for (const name of PAGINATED_DOCUMENTS) {
    const document = collapsed(DOCUMENTS[name].document);
    assert.match(document, /pageInfo \{ hasNextPage endCursor \}/, `${name} lost the pagination cursor fields`);
    assert.match(document, /(^|\s)totalCount(\s|$)/, `${name} lost totalCount`);
  }
});

test("every document has balanced braces", () => {
  for (const [name, pinned] of Object.entries(DOCUMENTS)) {
    const { open, close } = braceCounts(pinned.document);
    assert.equal(open, close, `${name} braces are unbalanced: ${open} "{" vs ${close} "}"`);
    assert.ok(open > 0, `${name} has no selection set`);
  }
});

test("client.ts sends each document only the variables it declares", () => {
  const sites = clientCallSites(clientSource);
  assert.deepEqual(
    sites.map((site) => site.document).sort(),
    Object.keys(DOCUMENTS).sort(),
    "client.ts must send exactly the pinned documents",
  );

  for (const site of sites) {
    const declared = declaredVariables(DOCUMENTS[site.document].document);
    const undeclared = site.variables.filter((key) => !declared.includes(key));
    assert.deepEqual(undeclared, [], `${site.document} is called with variables it does not declare`);
  }
});

test("document parsing detects added, removed and truncated edits", () => {
  const added = declaredVariables(postsQuery.replace("$after: String", "$after: String, $extra: String"));
  assert.deepEqual(added, [...DOCUMENTS.postsQuery.variables, "extra"].sort());

  const removed = declaredVariables(postsQuery.replace("$after: String", ""));
  assert.deepEqual(removed, DOCUMENTS.postsQuery.variables.filter((name) => name !== "after").sort());

  const truncated = postsQuery.replace("pageInfo { hasNextPage endCursor }", "pageInfo { hasNextPage endCursor");
  const truncatedBraces = braceCounts(truncated);
  assert.notEqual(truncatedBraces.open, truncatedBraces.close);
});

test("variables parsing reads every client.ts entry shape", () => {
  assert.deepEqual(topLevelKeys("{ first: searchPool, after: params.after }"), ["first", "after"]);
  assert.deepEqual(topLevelKeys("{ query }"), ["query"]);
  assert.deepEqual(topLevelKeys("{}"), []);
  assert.throws(() => topLevelKeys("{ ...shared }"), /spread/);
});
