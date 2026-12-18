import test from "node:test";
import assert from "node:assert/strict";

import {
  DELIMITER,
  buildTree,
  joinPath,
  planBranchRename,
  sanitizeSegment,
  splitPath,
} from "../core/tree.js";
import { createActionQueue } from "../core/actions.js";
import { MockAdapter } from "../adapters/mockAdapter.js";

test("splitPath splits strictly on ' / ' delimiter and trims segments", () => {
  assert.deepEqual(splitPath("Work / Engineering / Frontend"), [
    "Work",
    "Engineering",
    "Frontend",
  ]);
  // Raw slash without surrounding spaces is NOT a hierarchy delimiter
  assert.deepEqual(splitPath("UI/UX / Design"), ["UI/UX", "Design"]);
  assert.deepEqual(splitPath(""), []);
  assert.deepEqual(splitPath("Single"), ["Single"]);
});

test("sanitizeSegment replaces raw '/' with ' - ' and normalizes whitespace", () => {
  assert.equal(sanitizeSegment("UI/UX"), "UI - UX");
  assert.equal(sanitizeSegment("Q1/Q2/Q3"), "Q1 - Q2 - Q3");
  assert.equal(sanitizeSegment("  Work / Personal  "), "Work - Personal");
  assert.equal(sanitizeSegment("Clean Name"), "Clean Name");
});

test("joinPath joins segments with DELIMITER and supports optional sanitization", () => {
  assert.equal(joinPath(["Work", "Q4"]), `Work${DELIMITER}Q4`);
  assert.equal(
    joinPath(["Work", "UI/UX", "Specs"], { sanitize: true }),
    "Work / UI - UX / Specs"
  );
});

test("buildTree detects virtual parents and rolls up totalChatCount", () => {
  const projects = [
    { id: "p1", name: "Work / Engineering / Frontend" },
    { id: "p2", name: "Work / Engineering / Backend" },
    { id: "p3", name: "Workshop" },
  ];
  const chats = [
    { id: "c1", title: "CSS Grid", projectId: "p1" },
    { id: "c2", title: "SQL Indexes", projectId: "p2" },
    { id: "c3", title: "Workbench", projectId: "p3" },
    { id: "c4", title: "Loose note", projectId: null },
  ];

  const tree = buildTree(projects, chats);

  const work = tree.nodesByPath.get("Work");
  const eng = tree.nodesByPath.get("Work / Engineering");
  const fe = tree.nodesByPath.get("Work / Engineering / Frontend");
  const workshop = tree.nodesByPath.get("Workshop");

  assert.equal(work.isVirtual, true);
  assert.equal(work.projectId, null);
  assert.equal(work.totalChatCount, 2);

  assert.equal(eng.isVirtual, true);
  assert.equal(eng.projectId, null);
  assert.equal(eng.totalChatCount, 2);

  assert.equal(fe.isVirtual, false);
  assert.equal(fe.projectId, "p1");
  assert.equal(fe.chats.length, 1);

  assert.equal(workshop.isVirtual, false);
  assert.equal(workshop.projectId, "p3");
  assert.equal(tree.uncategorized.length, 1);
});

test("planBranchRename enforces sibling prefix safety", () => {
  const projects = [
    { id: "p1", name: "Work" },
    { id: "p2", name: "Work / Q4" },
    { id: "p3", name: "Work / Q4 / Hiring" },
    { id: "p4", name: "Workshop" },
    { id: "p5", name: "Workshop / Tools" },
    { id: "p6", name: "Work2" },
  ];

  const plan = planBranchRename(projects, "Work", "Office");

  assert.deepEqual(plan, [
    { projectId: "p1", oldName: "Work", newName: "Office" },
    { projectId: "p2", oldName: "Work / Q4", newName: "Office / Q4" },
    { projectId: "p3", oldName: "Work / Q4 / Hiring", newName: "Office / Q4 / Hiring" },
  ]);

  // Verify Workshop and Work2 were never touched
  const touchedIds = new Set(plan.map((item) => item.projectId));
  assert.equal(touchedIds.has("p4"), false);
  assert.equal(touchedIds.has("p5"), false);
  assert.equal(touchedIds.has("p6"), false);
});

test("virtual parent promotion materializes real project before moving chats", async () => {
  const adapter = new MockAdapter({ minDelayMs: 0, maxDelayMs: 0 });
  const initialProjects = await adapter.listProjects();
  const initialChats = await adapter.listChats();

  // "Work" is initially a virtual parent in MockAdapter
  const initialTree = buildTree(initialProjects, initialChats);
  assert.equal(initialTree.nodesByPath.get("Work").isVirtual, true);

  const queue = createActionQueue({
    adapter,
    minDelayMs: 0,
    maxDelayMs: 0,
  });

  const uncatChat = initialChats.find((c) => c.projectId === null);
  assert.ok(uncatChat, "Expected at least one uncategorized chat in MockAdapter");

  const result = await queue.moveChats({
    chatIds: [uncatChat.id],
    targetPath: "Work",
    projects: initialProjects,
  });

  assert.equal(result.cancelled, false);
  assert.equal(result.moved, 1);
  assert.ok(result.materializedProject, "Expected virtual parent 'Work' to be materialized");
  assert.equal(result.materializedProject.name, "Work");

  const updatedProjects = await adapter.listProjects();
  const updatedChats = await adapter.listChats();
  const updatedTree = buildTree(updatedProjects, updatedChats);

  const promotedWork = updatedTree.nodesByPath.get("Work");
  assert.equal(promotedWork.isVirtual, false);
  assert.equal(promotedWork.projectId, result.materializedProject.id);
  assert.equal(promotedWork.chats.some((c) => c.id === uncatChat.id), true);
});
