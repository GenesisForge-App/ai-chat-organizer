import test from "node:test";
import assert from "node:assert/strict";

import {
  GEMINI_RPC,
  buildBatchExecuteBody,
  buildCreateNotebookPayload,
  buildDeleteNotebookPayload,
  buildListChatsPayload,
  buildListNotebooksPayload,
  buildMoveChatPayload,
  buildRenameNotebookPayload,
  ensureChatPrefix,
  ensureNotebookPrefix,
  parseBatchExecuteResponse,
  stripChatPrefix,
  stripNotebookPrefix,
} from "../adapters/geminiProtocol.js";

test("prefix normalization helpers handle prefixed and unprefixed IDs", () => {
  assert.equal(ensureChatPrefix("ea256a4ad964eff0"), "c_ea256a4ad964eff0");
  assert.equal(ensureChatPrefix("c_ea256a4ad964eff0"), "c_ea256a4ad964eff0");
  assert.equal(stripChatPrefix("c_ea256a4ad964eff0"), "ea256a4ad964eff0");

  assert.equal(
    ensureNotebookPrefix("9676c37b-d717-4f4b-b1b9-7a7096bbb524"),
    "notebooks/9676c37b-d717-4f4b-b1b9-7a7096bbb524"
  );
  assert.equal(
    ensureNotebookPrefix("notebooks/9676c37b-d717-4f4b-b1b9-7a7096bbb524"),
    "notebooks/9676c37b-d717-4f4b-b1b9-7a7096bbb524"
  );
  assert.equal(
    stripNotebookPrefix("notebooks/9676c37b-d717-4f4b-b1b9-7a7096bbb524"),
    "9676c37b-d717-4f4b-b1b9-7a7096bbb524"
  );
});

test("buildBatchExecuteBody encodes f.req envelope and at token", () => {
  const payload = buildListChatsPayload();
  const body = buildBatchExecuteBody(GEMINI_RPC.LIST_CHATS, payload, "SNlM0e_TEST_TOKEN");
  const params = new URLSearchParams(body);

  assert.equal(params.get("at"), "SNlM0e_TEST_TOKEN");
  const outer = JSON.parse(params.get("f.req"));
  assert.equal(outer[0][0][0], "MaZiqc");
  assert.deepEqual(JSON.parse(outer[0][0][1]), [
    26,
    null,
    [null, null, 1, null, null, null, null, null, null, 1],
  ]);
  assert.equal(outer[0][0][3], "generic");
});

test("parseBatchExecuteResponse strips anti-XSSI prefix and extracts wrb.fr envelope", () => {
  const inner = JSON.stringify(["notebooks/abc-123", true]);
  const raw = [
    ")]}'",
    "",
    "128",
    JSON.stringify([
      ["wrb.fr", "oMH3Zd", inner, null, null, null, "generic"],
      ["di", 42],
    ]),
    "25",
    JSON.stringify([["af.httprm", 1, "abc", 10]]),
  ].join("\n");

  const parsed = parseBatchExecuteResponse(raw, "oMH3Zd");
  assert.deepEqual(parsed, ["notebooks/abc-123", true]);
  assert.equal(parseBatchExecuteResponse(raw, "UNKNOWN"), null);
});

test("buildMoveChatPayload distinguishes assign/reassign vs remove", () => {
  const assign = buildMoveChatPayload("82c34667433d268e", "9676c37b-d717-4f4b-b1b9-7a7096bbb524");
  assert.deepEqual(assign, [
    null,
    [["bot_id", "bot_project_metadata"]],
    [
      "c_82c34667433d268e",
      null,
      null,
      null,
      null,
      null,
      null,
      "notebooks/9676c37b-d717-4f4b-b1b9-7a7096bbb524",
      null,
      null,
      null,
      null,
      null,
      [2],
    ],
  ]);

  const remove = buildMoveChatPayload("c_82c34667433d268e", null);
  assert.deepEqual(remove, [
    null,
    [["bot_id", "bot_project_metadata"]],
    ["c_82c34667433d268e"],
  ]);
});

test("buildRenameNotebookPayload preserves cached rawNotebookMeta fields", () => {
  const cachedMeta = [
    "Old Title",
    "Custom instructions stay intact",
    "Extra notes",
    null,
    null,
    null,
    null,
    null,
    0,
    0,
    1,
    null,
    [null, null, 0, 1, 0],
    null,
    null,
    0,
    [2, null, null, null, 1],
    null,
    ["🚀", null, null, null, null, null, 1],
  ];

  const payload = buildRenameNotebookPayload("6ff9ccb1-c7e1-44b3-9e10-2349a9994ec9", "New Title", cachedMeta);

  assert.equal(payload[0], "notebooks/6ff9ccb1-c7e1-44b3-9e10-2349a9994ec9");
  assert.equal(payload[1][0], "New Title");
  assert.equal(payload[1][1], "Custom instructions stay intact");
  assert.equal(payload[1][18][0], "🚀");
  // Original cached array must not be mutated
  assert.equal(cachedMeta[0], "Old Title");
});

test("list, create, and delete payload builders match captured schemas", () => {
  assert.deepEqual(buildListChatsPayload({ cursor: "CUR_2" }), [
    20,
    "CUR_2",
    [null, null, 1, null, null, null, null, null, null, 1],
  ]);
  assert.deepEqual(buildListNotebooksPayload({ locale: "en" }), [2, ["en"], 0, null, [2]]);
  assert.deepEqual(buildCreateNotebookPayload("[TEST-EXT] B"), [
    [
      "[TEST-EXT] B",
      "",
      null,
      null,
      null,
      null,
      null,
      null,
      0,
      null,
      1,
      null,
      null,
      null,
      null,
      null,
      [2, null, null, null, 1],
    ],
  ]);
  assert.deepEqual(buildDeleteNotebookPayload("abc-123"), ["notebooks/abc-123"]);
});
