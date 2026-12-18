import test from "node:test";
import assert from "node:assert/strict";

import {
  CLAUDE_CODE_HEADERS,
  DFRAME_STORE_KEY,
  assignSessionsToSection,
  assignmentKeyToSessionId,
  buildClaudeCodeHeaders,
  buildListCodeSessionsUrl,
  buildUserSettingsPutBody,
  buildUserSettingsPutHeaders,
  buildUserSettingsUrl,
  createCodeSection,
  deleteCodeSection,
  extractCodeSections,
  normalizeCodeSession,
  parseDframeStore,
  renameCodeSection,
  renameCodeSectionsBatch,
  sessionIdToAssignmentKey,
  sessionIdToUrl,
} from "../adapters/claudeCodeProtocol.js";

function makeSampleStore() {
  return {
    version: 1,
    updatedAt: 1700000000000,
    state: {
      sidebarSections: [
        { id: "pinned", kind: "builtin", order: 0 },
        { id: "cg-cowork-1", kind: "manual", v: 2, name: "Cowork Group", order: 1, members: ["cowork:1"] },
        { id: "sessions", kind: "builtin", order: 2 },
      ],
      customGroups: [
        { id: "cg-cowork-1", name: "Cowork Group", mode: "cowork" },
      ],
      customGroupAssignments: {
        "cowork:1": "cg-cowork-1",
      },
      customGroupOrder: {
        "cg-cowork-1": ["cowork:1"],
      },
    },
  };
}

test("ID, assignment key, URL, and header helpers work accurately", () => {
  assert.equal(sessionIdToAssignmentKey("cse_01ABC"), "code:session_01ABC");
  assert.equal(sessionIdToAssignmentKey("session_01ABC"), "code:session_01ABC");
  assert.equal(sessionIdToAssignmentKey("code:session_01ABC"), "code:session_01ABC");
  assert.equal(assignmentKeyToSessionId("code:session_01ABC"), "cse_01ABC");
  assert.equal(sessionIdToUrl("cse_01ABC"), "https://claude.ai/code/session_01ABC");

  const codeHeaders = buildClaudeCodeHeaders("org-99");
  assert.equal(codeHeaders["anthropic-version"], CLAUDE_CODE_HEADERS["anthropic-version"]);
  assert.equal(codeHeaders["anthropic-beta"], "ccr-byoc-2025-07-29");
  assert.equal(codeHeaders["anthropic-client-feature"], "ccr");
  assert.equal(codeHeaders["x-organization-uuid"], "org-99");

  const putHeaders = buildUserSettingsPutHeaders('"sha256:abcdef1234"');
  assert.equal(putHeaders["if-match"], "sha256:abcdef1234");
  assert.equal(putHeaders["x-organization-uuid"], undefined);

  assert.equal(
    buildListCodeSessionsUrl({ cursor: "cur_2" }),
    "/v1/code/sessions?statuses=active&statuses=paused&limit=50&include_pinned_beyond_page=true&omit_bound_device=true&cursor=cur_2"
  );
  assert.equal(buildUserSettingsUrl("org-99"), "/api/claude_code/organizations/org-99/user_settings");
});

test("normalizeCodeSession maps cse_ ID to assignment key and pinned status", () => {
  const assignments = { "code:session_xyz": "cg-111" };
  const session = normalizeCodeSession(
    {
      id: "cse_xyz",
      title: "Refactor Auth",
      status: "active",
      tags: ["remote-control-repl", "ui:pinned"],
      last_event_at: "2026-12-17T10:00:00Z",
    },
    assignments
  );

  assert.deepEqual(session, {
    id: "cse_xyz",
    title: "Refactor Auth",
    url: "https://claude.ai/code/session_xyz",
    projectId: "cg-111",
    nativeFolderId: "cg-111",
    status: "active",
    isPinned: true,
    updatedAt: "2026-12-17T10:00:00Z",
  });
});

test("createCodeSection inserts before 'sessions', preserves cowork groups, and re-indexes order", () => {
  const initial = makeSampleStore();
  const next = createCodeSection(initial, "Work / Backend", "1111-2222", { now: 1700000001000 });

  // Immutability check
  assert.equal(initial.state.customGroups.length, 1);

  assert.deepEqual(extractCodeSections(next), [
    { id: "cg-1111-2222", name: "Work / Backend", mode: "code" },
  ]);

  // Cowork group untouched
  assert.equal(next.state.customGroups.find((g) => g.id === "cg-cowork-1").mode, "cowork");
  assert.deepEqual(next.state.customGroupOrder, { "cg-cowork-1": ["cowork:1"] });

  // Inserted right before "sessions" and re-indexed
  assert.deepEqual(
    next.state.sidebarSections.map((s) => [s.id, s.order]),
    [
      ["pinned", 0],
      ["cg-cowork-1", 1],
      ["cg-1111-2222", 2],
      ["sessions", 3],
    ]
  );
  assert.equal(next.state.sidebarSections[2].kind, "manual");
  assert.equal(next.state.sidebarSections[2].v, 2);
});

test("renameCodeSection and renameCodeSectionsBatch update mode=code groups without touching cowork", () => {
  let store = createCodeSection(makeSampleStore(), "Work / A", "a-id", { now: 1 });
  store = createCodeSection(store, "Work / B", "b-id", { now: 2 });

  const single = renameCodeSection(store, "cg-a-id", "Office / A", { now: 3 });
  assert.equal(single.state.customGroups.find((g) => g.id === "cg-a-id").name, "Office / A");
  assert.equal(single.state.sidebarSections.find((s) => s.id === "cg-a-id").name, "Office / A");

  const batch = renameCodeSectionsBatch(
    store,
    [
      { groupId: "cg-a-id", newName: "Office / A" },
      { groupId: "cg-b-id", newName: "Office / B" },
    ],
    { now: 4 }
  );
  assert.equal(batch.state.customGroups.find((g) => g.id === "cg-a-id").name, "Office / A");
  assert.equal(batch.state.customGroups.find((g) => g.id === "cg-b-id").name, "Office / B");
  assert.equal(batch.state.customGroups.find((g) => g.id === "cg-cowork-1").name, "Cowork Group");
});

test("assignSessionsToSection handles assign, reassign, batch, and unassign (deleting key, NOT null)", () => {
  let store = createCodeSection(makeSampleStore(), "Sec A", "a", { now: 1 });
  store = createCodeSection(store, "Sec B", "b", { now: 2 });

  // Batch assign
  store = assignSessionsToSection(store, ["cse_1", "cse_2"], "cg-a", { now: 3 });
  assert.equal(store.state.customGroupAssignments["code:session_1"], "cg-a");
  assert.equal(store.state.customGroupAssignments["code:session_2"], "cg-a");
  assert.deepEqual(store.state.sidebarSections.find((s) => s.id === "cg-a").members, [
    "code:session_1",
    "code:session_2",
  ]);
  // customGroupOrder untouched for mode="code"
  assert.deepEqual(store.state.customGroupOrder, { "cg-cowork-1": ["cowork:1"] });

  // Reassign cse_1 to Sec B
  store = assignSessionsToSection(store, ["cse_1"], "cg-b", { now: 4 });
  assert.equal(store.state.customGroupAssignments["code:session_1"], "cg-b");
  assert.deepEqual(store.state.sidebarSections.find((s) => s.id === "cg-a").members, ["code:session_2"]);
  assert.deepEqual(store.state.sidebarSections.find((s) => s.id === "cg-b").members, ["code:session_1"]);

  // Unassign cse_1 -> key MUST be deleted (not null)
  store = assignSessionsToSection(store, ["cse_1"], null, { now: 5 });
  assert.equal(Object.hasOwn(store.state.customGroupAssignments, "code:session_1"), false);
  assert.deepEqual(store.state.sidebarSections.find((s) => s.id === "cg-b").members, []);
  // Cowork assignment still preserved
  assert.equal(store.state.customGroupAssignments["cowork:1"], "cg-cowork-1");
});

test("deleteCodeSection removes group, re-indexes order, cleans assignments, and builds PUT body with ONLY dframe-store", () => {
  let store = createCodeSection(makeSampleStore(), "Sec A", "a", { now: 1 });
  store = assignSessionsToSection(store, ["cse_1"], "cg-a", { now: 2 });
  store = deleteCodeSection(store, "cg-a", { now: 3 });

  assert.equal(store.state.customGroups.some((g) => g.id === "cg-a"), false);
  assert.equal(store.state.customGroups.some((g) => g.id === "cg-cowork-1"), true);
  assert.equal(Object.hasOwn(store.state.customGroupAssignments, "code:session_1"), false);
  assert.equal(store.state.customGroupAssignments["cowork:1"], "cg-cowork-1");
  assert.deepEqual(
    store.state.sidebarSections.map((s) => [s.id, s.order]),
    [
      ["pinned", 0],
      ["cg-cowork-1", 1],
      ["sessions", 2],
    ]
  );

  const putBody = buildUserSettingsPutBody(store);
  assert.deepEqual(Object.keys(putBody), ["entries"]);
  assert.deepEqual(Object.keys(putBody.entries), [DFRAME_STORE_KEY]);

  const reparsed = parseDframeStore({ content: putBody });
  assert.equal(reparsed.updatedAt, 3);
});
