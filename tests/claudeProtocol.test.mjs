import test from "node:test";
import assert from "node:assert/strict";

import {
  buildCreateProjectPayload,
  buildCreateProjectUrl,
  buildDeleteProjectUrl,
  buildListChatsUrl,
  buildListProjectsUrl,
  buildMoveManyPayload,
  buildMoveManyUrl,
  buildRenameProjectPayload,
  buildRenameProjectUrl,
  classifyClaudeError,
  extractCreatedProject,
  normalizeChat,
  normalizeProject,
  readCookieValue,
  selectChatOrgId,
  validateMoveManyResponse,
} from "../adapters/claudeProtocol.js";

test("URL builders interpolate orgId, projectId, and pagination params cleanly", () => {
  assert.equal(
    buildListProjectsUrl("org-1", { offset: 30 }),
    "/api/organizations/org-1/projects_v2?limit=30&offset=30&filter=is_creator&order_by=latest_activity&is_archived=false&include_has_archived=true"
  );
  assert.equal(buildCreateProjectUrl("org-1"), "/api/organizations/org-1/projects");
  assert.equal(buildRenameProjectUrl("org-1", "proj-9"), "/api/organizations/org-1/projects/proj-9");
  assert.equal(buildDeleteProjectUrl("org-1", "proj-9"), "/api/organizations/org-1/projects/proj-9");
  assert.equal(
    buildListChatsUrl("org-1", { offset: 60 }),
    "/api/organizations/org-1/chat_conversations_v2?limit=30&offset=60&archived=false&light_settings=true&short_summaries=true"
  );
  assert.equal(buildMoveManyUrl("org-1"), "/api/organizations/org-1/chat_conversations/move_many");
});

test("payload builders enforce is_starred: false on create, partial rename, and assign/reassign/remove move_many", () => {
  assert.deepEqual(buildCreateProjectPayload("Work / Q4"), {
    is_starred: false,
    name: "Work / Q4",
    description: "",
    is_private: true,
  });

  assert.deepEqual(buildRenameProjectPayload("Work / Q5"), {
    name: "Work / Q5",
  });

  // Assign / reassign
  assert.deepEqual(buildMoveManyPayload(["chat-1", "chat-2", "chat-1"], "proj-a"), {
    conversation_uuids: ["chat-1", "chat-2"],
    project_uuid: "proj-a",
  });

  // Remove back to standalone (Uncategorized)
  assert.deepEqual(buildMoveManyPayload(["chat-1"], null), {
    conversation_uuids: ["chat-1"],
    project_uuid: null,
  });
});

test("extractCreatedProject and normalizeProject extract top-level uuid and archived state", () => {
  const created = extractCreatedProject({
    uuid: "proj-new-123",
    name: "[TEST-EXT] A",
    description: "",
    archived_at: null,
    is_private: true,
    is_starred: false,
  });
  assert.deepEqual(created, {
    id: "proj-new-123",
    name: "[TEST-EXT] A",
    description: "",
    isArchived: false,
    archivedAt: null,
    isPrivate: true,
    isStarred: false,
  });

  assert.throws(() => extractCreatedProject({ channel: { id: "chan_wrong" } }));

  const archived = normalizeProject({
    uuid: "proj-old",
    name: "Old",
    archived_at: "2026-12-01T00:00:00Z",
    is_private: true,
    is_starred: false,
  });
  assert.equal(archived.isArchived, true);
  assert.equal(archived.archivedAt, "2026-12-01T00:00:00Z");
});

test("normalizeChat maps both standalone and filed chats using project_uuid or project.uuid", () => {
  const standalone = normalizeChat({
    uuid: "chat-1",
    name: "  Quick note  ",
    project: null,
    updated_at: "2026-12-17T10:00:00Z",
  });
  assert.deepEqual(standalone, {
    id: "chat-1",
    title: "Quick note",
    url: "https://claude.ai/chat/chat-1",
    projectId: null,
    nativeFolderId: null,
    updatedAt: "2026-12-17T10:00:00Z",
  });

  const filedByUuid = normalizeChat({
    uuid: "chat-2",
    name: "Filed Chat",
    project_uuid: "proj-a",
    project: { uuid: "proj-a", name: "Work" },
  });
  assert.equal(filedByUuid.projectId, "proj-a");
  assert.equal(filedByUuid.nativeFolderId, "proj-a");

  const filedByNested = normalizeChat({
    uuid: "chat-3",
    name: "Nested Ref",
    project: { uuid: "proj-b", name: "Personal" },
  });
  assert.equal(filedByNested.projectId, "proj-b");
});

test("validateMoveManyResponse succeeds when all moved and throws descriptive error on failed/failed_reasons", () => {
  const ok = validateMoveManyResponse(
    { failed: [], failed_reasons: {}, moved: ["chat-1", "chat-2"] },
    ["chat-1", "chat-2"]
  );
  assert.deepEqual(ok.moved, ["chat-1", "chat-2"]);

  assert.throws(
    () =>
      validateMoveManyResponse(
        {
          failed: ["chat-2"],
          failed_reasons: { "chat-2": "permission_denied" },
          moved: ["chat-1"],
        },
        ["chat-1", "chat-2"]
      ),
    /chat-2 \(permission_denied\)/
  );

  assert.throws(
    () =>
      validateMoveManyResponse(
        { failed: [], failed_reasons: {}, moved: ["chat-1"] },
        ["chat-1", "chat-missing"]
      ),
    /chat-missing/
  );
});

test("cookie parsing, org selection, and error classification work cleanly", () => {
  assert.equal(
    readCookieValue("other=1; lastActiveOrg=org%2Duuid%2D42; foo=bar", "lastActiveOrg"),
    "org-uuid-42"
  );
  assert.equal(readCookieValue("notLastActiveOrg=wrong", "lastActiveOrg"), null);

  assert.equal(
    selectChatOrgId([
      { uuid: "org-api-only", capabilities: ["api"] },
      { uuid: "org-chat", capabilities: ["chat", "claude_pro"] },
    ]),
    "org-chat"
  );

  assert.equal(classifyClaudeError(401).code, "SESSION_EXPIRED");
  assert.equal(classifyClaudeError(429).retryable, true);
  assert.equal(classifyClaudeError(400, "Free plan supports up to 5 projects").code, "PLAN_LIMIT");
});
