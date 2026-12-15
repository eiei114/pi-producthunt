import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

const AUTH_FILE_NAME = "pi-producthunt-auth.json";
const { PRODUCTHUNT_TOKEN_ENV } = await import("../lib/config.ts");

let registerExtensionPromise;
function extensionFactory() {
  if (!registerExtensionPromise) {
    registerExtensionPromise = import("../extensions/index.ts").then((m) => m.default);
  }
  return registerExtensionPromise;
}

async function loginHarness({ hasUI, inputValue }) {
  const commands = new Map();
  const notifications = [];
  const messages = [];
  let inputCalls = 0;
  const registerExtension = await extensionFactory();

  registerExtension({
    registerTool() {},
    registerCommand(name, command) {
      commands.set(name, command);
    },
    sendMessage(message) {
      messages.push(message);
    },
  });

  const ctx = {
    hasUI,
    ui: {
      input() {
        inputCalls += 1;
        return Promise.resolve(inputValue);
      },
      select() {
        return Promise.resolve(undefined);
      },
      notify(text, level) {
        notifications.push({ text, level });
      },
    },
  };

  const login = commands.get("producthunt:login");
  assert.ok(login, "producthunt:login command is registered");

  return {
    run: () => login.handler([], ctx),
    notifications,
    messages,
    inputCalls: () => inputCalls,
  };
}

async function withIsolatedAuth(run) {
  const previousDir = process.env.PI_PRODUCTHUNT_AGENT_DIR;
  const previousFetch = globalThis.fetch;
  const dir = mkdtempSync(join(tmpdir(), "pi-producthunt-login-"));
  process.env.PI_PRODUCTHUNT_AGENT_DIR = dir;
  globalThis.fetch = () => {
    throw new Error("/producthunt:login must not touch the network");
  };
  try {
    await run({ authFile: join(dir, AUTH_FILE_NAME) });
  } finally {
    if (previousDir === undefined) delete process.env.PI_PRODUCTHUNT_AGENT_DIR;
    else process.env.PI_PRODUCTHUNT_AGENT_DIR = previousDir;
    globalThis.fetch = previousFetch;
    rmSync(dir, { recursive: true, force: true });
  }
}

test("headless /producthunt:login errors without prompting or saving a token", async () => {
  await withIsolatedAuth(async ({ authFile }) => {
    const h = await loginHarness({ hasUI: false, inputValue: "must-not-be-read" });
    await h.run();

    assert.equal(h.inputCalls(), 0, "ctx.ui.input must not be called without a UI");
    assert.equal(existsSync(authFile), false, "no token file must be written without a UI");

    const errors = h.notifications.filter((n) => n.level === "error");
    assert.equal(errors.length, 1, "one error notification is shown");
    assert.match(errors[0].text, /^Product Hunt error: /, "same format as other command errors");
    assert.match(errors[0].text, /producthunt:login requires interactive input/);
    assert.ok(
      errors[0].text.includes(PRODUCTHUNT_TOKEN_ENV),
      `error must name ${PRODUCTHUNT_TOKEN_ENV} as the alternative`,
    );
    assert.ok(
      h.messages.some((m) => m.details?.error === true && m.display === true),
      "the error is also sent through runCommand's message path",
    );
  });
});

test("interactive /producthunt:login still saves the trimmed token and keeps its notice", async () => {
  await withIsolatedAuth(async ({ authFile }) => {
    const h = await loginHarness({ hasUI: true, inputValue: "  secret-token  " });
    await h.run();

    assert.equal(h.inputCalls(), 1);
    const record = JSON.parse(readFileSync(authFile, "utf8"));
    assert.equal(record.accessToken, "secret-token");
    assert.deepEqual(h.notifications, [
      {
        text: "Saved Product Hunt token for pi-producthunt. The token was handled by the extension UI and not sent to the model.",
        level: "info",
      },
    ]);
    assert.equal(h.messages.length, 0);
  });
});

test("empty or cancelled login input is not saved and keeps the not-saved warning", async () => {
  for (const inputValue of ["", undefined]) {
    await withIsolatedAuth(async ({ authFile }) => {
      const h = await loginHarness({ hasUI: true, inputValue });
      await h.run();

      assert.equal(h.inputCalls(), 1);
      assert.equal(existsSync(authFile), false, "empty input must not write a token file");
      assert.deepEqual(h.notifications, [
        { text: "Product Hunt token was not saved.", level: "warning" },
      ]);
      assert.equal(h.messages.length, 0);
    });
  }
});
