import test from "node:test";
import assert from "node:assert/strict";

import {
  buildAddChatPayload,
  buildAddChatUrl,
  buildCreateProjectPayload,
  buildCreateProjectUrl,
  buildDeleteProjectUrl,
  buildGrokHeaders,
  buildListChatsUrl,
  buildListProjectsUrl,
  buildRemoveChatUrl,
  buildRenameProjectPayload,
  buildRenameProjectUrl,
  classifyGrokError,
  extractCreatedProject,
  extractNextPageToken,
  normalizeChat,
  normalizeProject,
  selectChatIdsInProject,
} from "../adapters/grokProtocol.js";

test("header helper sets json content-type and an injectable x-xai-request-id", () => {
  assert.deepEqual(buildGrokHeaders(() => "uuid-1"), {
    "content-type": "application/json",
    "x-xai-request-id": "uuid-1",
  });
  const real = buildGrokHeaders();
  assert.match(real["x-xai-request-id"], /^[0-9a-f-]{36}$/);
});

test("list URL builders include pageSize, optional pageToken and workspaceId", () => {
  assert.equal(buildListChatsUrl(), "/rest/app-chat/conversations?pageSize=60");
  assert.equal(
    buildListChatsUrl({ pageToken: "tok+1/=" }),
    "/rest/app-chat/conversations?pageSize=60&pageToken=tok%2B1%2F%3D"
  );
  assert.equal(
    buildListChatsUrl({ pageSize: 4, workspaceId: "p1" }),
    "/rest/app-chat/conversations?pageSize=4&workspaceId=p1"
  );
  assert.equal(
    buildListProjectsUrl(),
    "/rest/workspaces?pageSize=50&orderBy=ORDER_BY_LAST_USE_TIME&kind=WORKSPACE_KIND_ALL"
  );
  assert.equal(
    buildListProjectsUrl({ pageToken: "abc" }),
    "/rest/workspaces?pageSize=50&orderBy=ORDER_BY_LAST_USE_TIME&kind=WORKSPACE_KIND_ALL&pageToken=abc"
  );
});

test("project URL and payload builders match verified wire shapes", () => {
  assert.equal(buildCreateProjectUrl(), "/rest/workspaces");
  assert.deepEqual(buildCreateProjectPayload("  Work - Q4 "), {
    name: "Work - Q4",
    kind: "WORKSPACE_KIND_UNIFIED",
  });
  assert.equal(buildRenameProjectUrl("p 1"), "/rest/workspaces/p%201");
  assert.equal(buildDeleteProjectUrl("p1"), "/rest/workspaces/p1");
  assert.throws(() => buildCreateProjectPayload("  "), /empty/);
  assert.throws(() => buildRenameProjectUrl(""), /projectId/);
});

test("rename is a partial name-only body and needs no cached project metadata", () => {
  assert.deepEqual(buildRenameProjectPayload(" New Name "), { name: "New Name" });
  assert.deepEqual(Object.keys(buildRenameProjectPayload("x")), ["name"]);
  assert.throws(() => buildRenameProjectPayload(""), /empty/);
});

test("add/reassign and remove chat builders use a single conversationId", () => {
  assert.equal(buildAddChatUrl("p2"), "/rest/workspaces/p2/conversations");
  assert.deepEqual(buildAddChatPayload("c1"), { conversationId: "c1" });
  assert.equal(buildRemoveChatUrl("p2", "c1"), "/rest/workspaces/p2/conversations/c1");
  assert.throws(() => buildAddChatPayload(""), /chatId/);
  assert.throws(() => buildRemoveChatUrl("p2", ""), /chatId/);
});

test("extractNextPageToken reads top-level nextPageToken only", () => {
  assert.equal(extractNextPageToken({ conversations: [], nextPageToken: "t2" }), "t2");
  assert.equal(extractNextPageToken({ workspaces: [], nextPageToken: "w2" }), "w2");
  assert.equal(extractNextPageToken({ conversations: [] }), null);
  assert.equal(extractNextPageToken({ nextPageToken: "" }), null);
  assert.equal(extractNextPageToken(null), null);
});

test("normalizeChat maps workspaceId to projectId (null when standalone)", () => {
  assert.deepEqual(
    normalizeChat({ conversationId: "c1", title: " Hi ", workspaceId: "p1", modifyTime: "2026-01-02T00:00:00Z", createTime: "2026-01-01T00:00:00Z" }),
    {
      id: "c1",
      title: "Hi",
      url: "https://grok.com/c/c1",
      projectId: "p1",
      nativeFolderId: "p1",
      updatedAt: "2026-01-02T00:00:00Z",
    }
  );
  const standalone = normalizeChat({ conversationId: "c2", title: "", createTime: "2026-01-01T00:00:00Z" });
  assert.equal(standalone.projectId, null);
  assert.equal(standalone.title, "Untitled chat");
  assert.equal(standalone.updatedAt, "2026-01-01T00:00:00Z");
  assert.equal(normalizeChat({ title: "x" }), null);
  assert.equal(normalizeChat(null), null);
});

test("normalizeProject and extractCreatedProject use workspaceId and name", () => {
  assert.deepEqual(normalizeProject({ workspaceId: "p1", name: " A " }), { id: "p1", name: "A" });
  assert.equal(normalizeProject({ name: "x" }), null);
  assert.deepEqual(extractCreatedProject({ workspaceId: "p9", name: "N", kind: "WORKSPACE_KIND_UNIFIED" }), {
    id: "p9",
    name: "N",
  });
  assert.throws(() => extractCreatedProject({}), /workspaceId/);
});

test("selectChatIdsInProject returns only chats filed in the Project", () => {
  const chats = [
    { id: "a", projectId: "p1" },
    { id: "b", projectId: null },
    { id: "c", projectId: "p2" },
    { id: "d", projectId: "p1" },
  ];
  assert.deepEqual(selectChatIdsInProject(chats, "p1"), ["a", "d"]);
  assert.deepEqual(selectChatIdsInProject(chats, "none"), []);
  assert.deepEqual(selectChatIdsInProject(undefined, "p1"), []);
});

test("classifyGrokError maps statuses", () => {
  assert.equal(classifyGrokError(401, "").code, "auth");
  assert.equal(classifyGrokError(404, { message: "gone" }).code, "not_found");
  assert.equal(classifyGrokError(429, "").retryable, true);
  assert.equal(classifyGrokError(503, "").code, "server");
  assert.equal(classifyGrokError(400, "bad").code, "unknown");
});
