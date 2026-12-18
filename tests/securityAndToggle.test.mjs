import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isSafeNavigationUrl, sanitizeNavigationUrl } from "../core/security.js";
import { createToggleController } from "../core/bootstrap.js";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("sanitizeNavigationUrl allows safe relative and same-origin URLs and blocks unsafe schemes", () => {
  const origin = "https://claude.ai";

  assert.equal(sanitizeNavigationUrl("/chat/123?tab=1", origin), "/chat/123?tab=1");
  assert.equal(sanitizeNavigationUrl("https://claude.ai/chat/123", origin), "https://claude.ai/chat/123");
  assert.equal(isSafeNavigationUrl("https://claude.ai/code/session_abc", origin), true);

  // Local dev preview allowed only when origin matches localhost
  assert.equal(
    sanitizeNavigationUrl("http://localhost:8080/dev/preview.html", "http://localhost:8080"),
    "http://localhost:8080/dev/preview.html"
  );

  // Blocked schemes & cross-origin targets
  assert.equal(sanitizeNavigationUrl("javascript:alert(1)", origin), null);
  assert.equal(sanitizeNavigationUrl("  JAVASCRIPT:alert(1)", origin), null);
  assert.equal(sanitizeNavigationUrl("data:text/html,<script>alert(1)</script>", origin), null);
  assert.equal(sanitizeNavigationUrl("//evil.com/phish", origin), null);
  assert.equal(sanitizeNavigationUrl("https://evil.com/chat/123", origin), null);
  assert.equal(sanitizeNavigationUrl("http://claude.ai/chat/123", origin), null);
  assert.equal(sanitizeNavigationUrl("/chat/\n123", origin), null);
  assert.equal(sanitizeNavigationUrl("", origin), null);
});

test("createToggleController stays lazy until toggled and cleans up across open -> close -> reopen -> mode swap", async () => {
  let activeMode = "claude-chat";
  let mountCount = 0;
  let destroyCount = 0;
  let observeStartCount = 0;
  let observeStopCount = 0;
  let spaStartCount = 0;
  let spaStopCount = 0;
  let escStartCount = 0;
  let escStopCount = 0;
  let triggerRouteChange = null;
  let triggerEscape = null;

  const controller = createToggleController({
    resolveKey: () => activeMode,
    createAdapter: (key) => ({
      id: key,
      observeChanges: () => {
        observeStartCount += 1;
        return () => {
          observeStopCount += 1;
        };
      },
    }),
    mountUI: () => {
      mountCount += 1;
      return {
        refresh: async () => {},
        destroy: () => {
          destroyCount += 1;
        },
      };
    },
    startSpaWatch: (cb) => {
      spaStartCount += 1;
      triggerRouteChange = cb;
      return () => {
        spaStopCount += 1;
        triggerRouteChange = null;
      };
    },
    attachEscapeKey: (cb) => {
      escStartCount += 1;
      triggerEscape = cb;
      return () => {
        escStopCount += 1;
        triggerEscape = null;
      };
    },
  });

  // Idle on load: zero mounts, observers, or watchers
  assert.equal(controller.isOpen(), false);
  assert.equal(mountCount, 0);
  assert.equal(observeStartCount, 0);
  assert.equal(spaStartCount, 0);

  // First click: opens cleanly
  await controller.toggle();
  assert.equal(controller.isOpen(), true);
  assert.equal(controller.getCurrentKey(), "claude-chat");
  assert.equal(mountCount, 1);
  assert.equal(observeStartCount, 1);
  assert.equal(spaStartCount, 1);
  assert.equal(escStartCount, 1);

  // SPA mode swap while open: tears down Chat and mounts Code
  activeMode = "claude-code";
  await triggerRouteChange();
  assert.equal(controller.getCurrentKey(), "claude-code");
  assert.equal(destroyCount, 1);
  assert.equal(observeStopCount, 1);
  assert.equal(mountCount, 2);
  assert.equal(observeStartCount, 2);

  // Escape key closes and cleans up everything
  triggerEscape();
  assert.equal(controller.isOpen(), false);
  assert.equal(destroyCount, 2);
  assert.equal(observeStopCount, 2);
  assert.equal(spaStopCount, 1);
  assert.equal(escStopCount, 1);

  // Reopen works cleanly
  await controller.toggle();
  assert.equal(controller.isOpen(), true);
  assert.equal(mountCount, 3);
  controller.close();
  assert.equal(destroyCount, 3);
  assert.equal(observeStopCount, 3);
  assert.equal(spaStopCount, 2);
  assert.equal(escStopCount, 2);
});

test("createToggleController cancels stale in-flight refresh when closed mid-open", async () => {
  let resolveRefresh;
  let destroyed = 0;
  let stopped = 0;

  const controller = createToggleController({
    resolveKey: () => "gemini",
    createAdapter: () => ({
      id: "gemini",
      observeChanges: () => () => {
        stopped += 1;
      },
    }),
    mountUI: () => ({
      refresh: () => new Promise((r) => { resolveRefresh = r; }),
      destroy: () => {
        destroyed += 1;
      },
    }),
  });

  const openPromise = controller.open();
  controller.close();
  resolveRefresh();
  const result = await openPromise;

  assert.equal(result, null);
  assert.equal(controller.isOpen(), false);
  assert.ok(destroyed >= 1);
  assert.ok(stopped >= 1);
});

test("manifest.json is valid, least-privilege, and every referenced file exists on disk", () => {
  const manifestPath = path.join(ROOT_DIR, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.ok(manifest.description.length > 0 && manifest.description.length <= 132);
  assert.equal(manifest.permissions, undefined);
  assert.equal(manifest.action.default_popup, undefined);

  assert.deepEqual(manifest.host_permissions, [
    "https://gemini.google.com/*",
    "https://claude.ai/*",
    "https://grok.com/*",
    "https://chatgpt.com/*",
  ]);

  const filesToCheck = [
    manifest.background.service_worker,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((cs) => cs.js),
  ];

  for (const rel of filesToCheck) {
    assert.ok(
      fs.existsSync(path.join(ROOT_DIR, rel)),
      `Referenced manifest file missing on disk: ${rel}`
    );
  }
});
