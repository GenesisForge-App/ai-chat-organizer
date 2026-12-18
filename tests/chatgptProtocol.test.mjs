import test from "node:test";
import assert from "node:assert/strict";

import {
  buildChatGPTHeaders,
  buildChatUrl,
  buildCreateProjectPayload,
  buildCreateProjectUrl,
  buildDeleteProjectUrl,
  buildListChatsUrl,
  buildListProjectsUrl,
  buildMoveChatPayload,
  buildMoveChatUrl,
  buildRenameProjectPayload,
  buildRenameProjectUrl,
  buildSessionUrl,
  classifyChatGPTError,
  extractCreatedProject,
  extractCursor,
  extractProjectMeta,
  extractSessionAuth,
  nextChatOffset,
  normalizeChat,
  normalizeProject,
} from "../adapters/chatgptProtocol.js";

const PID = "g-p-6b246db138ac8191af28ea0e6d5350d0";

test("headers: Bearer + JSON, ChatGPT-Account-ID only when accountId is present", () => {
  assert.deepEqual(buildChatGPTHeaders({ accessToken: "tok", accountId: "acct" }), {
    Authorization: "Bearer tok",
    "Content-Type": "application/json",
    "ChatGPT-Account-ID": "acct",
  });
  const noAccount = buildChatGPTHeaders({ accessToken: "tok" });
  assert.equal("ChatGPT-Account-ID" in noAccount, false);
  assert.throws(() => buildChatGPTHeaders({}), /accessToken/);
});

test("extractSessionAuth reads accessToken and account.id", () => {
  assert.deepEqual(extractSessionAuth({ accessToken: "t", account: { id: "a" } }), { accessToken: "t", accountId: "a" });
  assert.deepEqual(extractSessionAuth({ accessToken: "t" }), { accessToken: "t", accountId: null });
  assert.equal(extractSessionAuth({}), null);
  assert.equal(extractSessionAuth(null), null);
});

test("URL builders match captured endpoints", () => {
  assert.equal(buildSessionUrl(), "/api/auth/session");
  assert.equal(
    buildListChatsUrl({ offset: 40 }),
    "/backend-api/conversations?offset=40&limit=20&order=updated&is_archived=false&is_starred=false&exclude_conversation_origin=tpp&expand=false&hide_snorlax=false"
  );
  assert.equal(
    buildListProjectsUrl(),
    "/backend-api/gizmos/snorlax/sidebar?conversations_per_gizmo=5&limit=20&owned_only=false&include_local_thread_placeholders=true"
  );
  assert.ok(buildListProjectsUrl({ cursor: "c 1" }).endsWith("&cursor=c+1"));
  assert.equal(buildCreateProjectUrl(), "/backend-api/projects");
  assert.equal(buildRenameProjectUrl(PID), `/backend-api/projects/${PID}`);
  assert.equal(buildDeleteProjectUrl(PID), `/backend-api/gizmos/${PID}`);
  assert.equal(buildMoveChatUrl("chat-1"), "/backend-api/conversation/chat-1");
  assert.throws(() => buildRenameProjectUrl("g-abc123"), /g-p-/);
  assert.throws(() => buildDeleteProjectUrl("g-abc123"), /g-p-/);
  assert.throws(() => buildMoveChatUrl(""), /chatId/);
});

test("create payload is blank: empty instructions, no emoji/theme", () => {
  assert.deepEqual(buildCreateProjectPayload(" Work - Q4 "), {
    emoji: null,
    instructions: "",
    memory_scope: "unset",
    name: "Work - Q4",
    theme: null,
  });
  assert.throws(() => buildCreateProjectPayload(" "), /empty/);
});

test("rename is a full-object payload that preserves cached instructions/emoji/theme", () => {
  const item = {
    gizmo: { gizmo: { id: PID, instructions: "Be terse.", display: { name: "Old", emoji: "📁", theme: "blue" } } },
  };
  const meta = extractProjectMeta(item);
  assert.deepEqual(meta, { instructions: "Be terse.", emoji: "📁", theme: "blue" });
  assert.deepEqual(buildRenameProjectPayload("New", meta), {
    emoji: "📁",
    instructions: "Be terse.",
    name: "New",
    theme: "blue",
  });
  // blank project metadata round-trips with null emoji/theme
  assert.deepEqual(
    buildRenameProjectPayload("N", { instructions: "" }),
    { emoji: null, instructions: "", name: "N", theme: null }
  );
});

test("rename refuses cleanly when cached metadata is missing", () => {
  assert.throws(() => buildRenameProjectPayload("New", null), /not cached/);
  assert.throws(() => buildRenameProjectPayload("New", {}), /not cached/);
  assert.equal(extractProjectMeta({ gizmo: { gizmo: { id: PID } } }), null);
  assert.equal(extractProjectMeta(null), null);
});

test("move payload: g-p- id to move/reassign, empty string to remove, Custom GPT refused", () => {
  assert.deepEqual(buildMoveChatPayload(PID), { gizmo_id: PID });
  assert.deepEqual(buildMoveChatPayload(null), { gizmo_id: "" });
  assert.deepEqual(buildMoveChatPayload(""), { gizmo_id: "" });
  assert.deepEqual(buildMoveChatPayload(undefined), { gizmo_id: "" });
  assert.throws(() => buildMoveChatPayload("g-9f8e7d"), /g-p-/);
});

test("normalizeChat: only g-p- gizmo_id files a chat; Custom GPT ids stay standalone", () => {
  const filed = normalizeChat({ id: "c1", title: " T ", gizmo_id: PID, update_time: "2026-01-02", create_time: "2026-01-01" });
  assert.deepEqual(filed, {
    id: "c1",
    title: "T",
    url: `https://chatgpt.com/g/${PID}/c/c1`,
    projectId: PID,
    nativeFolderId: PID,
    updatedAt: "2026-01-02",
  });
  const custom = normalizeChat({ id: "c2", title: "x", gizmo_id: "g-abc123", create_time: "2026-01-01" });
  assert.equal(custom.projectId, null);
  assert.equal(custom.nativeFolderId, null);
  assert.equal(custom.url, "https://chatgpt.com/c/c2");
  assert.equal(custom.updatedAt, "2026-01-01");
  assert.equal(normalizeChat({ id: "c3", title: "", gizmo_id: null }).title, "Untitled chat");
  assert.equal(normalizeChat({ title: "x" }), null);
  assert.equal(buildChatUrl("c", null), "https://chatgpt.com/c/c");
});

test("normalizeProject extracts id/name and filters out Custom GPTs and non-snorlax types", () => {
  const project = { gizmo: { gizmo: { id: PID, gizmo_type: "snorlax", display: { name: " P " }, is_archived: false } } };
  assert.deepEqual(normalizeProject(project), { id: PID, name: "P", isArchived: false });
  assert.equal(normalizeProject({ gizmo: { gizmo: { id: "g-abc123", gizmo_type: "gpt", display: { name: "GPT" } } } }), null);
  assert.equal(normalizeProject({ gizmo: { gizmo: { id: "g-abc123", display: { name: "GPT" } } } }), null);
  assert.equal(normalizeProject({ gizmo: { gizmo: { id: PID, gizmo_type: "gpt", display: { name: "odd" } } } }), null);
  assert.equal(normalizeProject({}), null);
  // type may be absent on trimmed payloads: g-p- prefix still qualifies
  assert.equal(normalizeProject({ gizmo: { gizmo: { id: PID, display: { name: "Q" } } } }).id, PID);
});

test("extractCreatedProject reads resource.gizmo.id and fails loudly otherwise", () => {
  assert.deepEqual(extractCreatedProject({ resource: { gizmo: { id: PID, display: { name: "N" } } } }), {
    id: PID,
    name: "N",
    isArchived: false,
  });
  assert.throws(() => extractCreatedProject({}), /resource\.gizmo\.id/);
  assert.throws(() => extractCreatedProject({ resource: { gizmo: { id: "g-abc" } } }), /resource\.gizmo\.id/);
});

test("pagination: offset stops on total, short page or empty; cursor stops on null", () => {
  assert.equal(nextChatOffset({ items: new Array(20).fill({}), total: 45 }, 0, 20), 20);
  assert.equal(nextChatOffset({ items: new Array(20).fill({}), total: 45 }, 20, 20), 40);
  assert.equal(nextChatOffset({ items: new Array(5).fill({}), total: 45 }, 40, 20), null);
  assert.equal(nextChatOffset({ items: new Array(20).fill({}), total: 20 }, 0, 20), null);
  assert.equal(nextChatOffset({ items: [], total: 99 }, 60, 20), null);
  assert.equal(nextChatOffset({ items: new Array(7).fill({}) }, 0, 20), null);
  assert.equal(nextChatOffset({ items: new Array(20).fill({}) }, 0, 20), 20);
  assert.equal(extractCursor({ items: [], cursor: "abc" }), "abc");
  assert.equal(extractCursor({ items: [], cursor: null }), null);
  assert.equal(extractCursor({ items: [] }), null);
});

test("classifyChatGPTError maps statuses", () => {
  assert.equal(classifyChatGPTError(401, "").code, "unauthorized");
  assert.equal(classifyChatGPTError(422, { detail: "x" }).code, "invalid_body");
  assert.equal(classifyChatGPTError(429, "").retryable, true);
  assert.equal(classifyChatGPTError(500, "").code, "server");
  assert.equal(classifyChatGPTError(400, "bad").code, "unknown");
});
