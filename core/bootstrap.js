import { ChatGPTAdapter } from "../adapters/chatgptAdapter.js";
import { ClaudeAdapter } from "../adapters/claudeAdapter.js";
import { ClaudeCodeAdapter } from "../adapters/claudeCodeAdapter.js";
import { GeminiAdapter } from "../adapters/geminiAdapter.js";
import { GrokAdapter } from "../adapters/grokAdapter.js";
import { MockAdapter } from "../adapters/mockAdapter.js";
import { createOrganizerUI } from "./ui.js";

export const TOGGLE_MESSAGE_TYPE = "AI_CHAT_ORGANIZER_TOGGLE";

/**
 * Detect active Claude mode strictly so Chat and Code never mix.
 * @param {Location | { hostname?: string, pathname?: string }} [loc]
 * @param {Document | null} [doc]
 * @returns {"claude-code" | "claude-chat" | null}
 */
export function detectClaudeMode(loc = window.location, doc = typeof document !== "undefined" ? document : null) {
  const pathname = String(loc?.pathname ?? "").toLowerCase();

  // Code mode: /code or /code/* (cross-checked against Mode radiogroup when present)
  const isCodePath = pathname === "/code" || pathname.startsWith("/code/");
  if (isCodePath) {
    if (doc) {
      const checkedRadio = doc.querySelector('[role="radiogroup"][aria-label="Mode"] [role="radio"][aria-checked="true"]');
      const label = (checkedRadio?.getAttribute("aria-label") || checkedRadio?.textContent || "").trim();
      if (label && !label.startsWith("Code") && label.startsWith("Claude")) {
        return "claude-chat";
      }
    }
    return "claude-code";
  }

  // Regular Claude Chat & Chat Projects routes
  const isChatPath =
    pathname === "/" ||
    pathname === "/new" ||
    pathname === "/chats" ||
    pathname === "/recents" ||
    pathname === "/projects" ||
    pathname.startsWith("/chat/") ||
    pathname.startsWith("/project/");

  if (isChatPath) {
    return "claude-chat";
  }

  return null;
}

/**
 * Resolve the adapter key for the current location.
 * @param {Location | { hostname?: string, pathname?: string }} [loc]
 * @param {Document | null} [doc]
 */
export function resolveAdapterKey(loc = window.location, doc = typeof document !== "undefined" ? document : null) {
  const host = String(loc?.hostname ?? "").toLowerCase();
  const pathname = String(loc?.pathname ?? "").toLowerCase();

  if (host === "gemini.google.com") {
    return "gemini";
  }

  if (host === "claude.ai") {
    return detectClaudeMode(loc, doc);
  }

  if (host === "grok.com") {
    return "grok";
  }

  if (host === "chatgpt.com") {
    return "chatgpt";
  }

  if (pathname.endsWith("/dev/preview.html") || pathname.endsWith("preview.html")) {
    return "mock";
  }

  return null;
}

function instantiateAdapter(key) {
  switch (key) {
    case "gemini":
      return new GeminiAdapter();
    case "claude-chat":
      return new ClaudeAdapter();
    case "claude-code":
      return new ClaudeCodeAdapter();
    case "grok":
      return new GrokAdapter();
    case "chatgpt":
      return new ChatGPTAdapter();
    case "mock":
      return new MockAdapter();
    default:
      return null;
  }
}

/**
 * Resolve the appropriate platform adapter for the current host/mode.
 * Falls back to MockAdapter ONLY in `dev/preview.html`.
 */
export function selectAdapterForLocation(loc = window.location, doc = typeof document !== "undefined" ? document : null) {
  return instantiateAdapter(resolveAdapterKey(loc, doc));
}

/**
 * Install a lightweight idempotent SPA navigation listener (`pushState`, `replaceState`, `popstate`, `hashchange`).
 * Only active while the organizer drawer is open; cleanly removed on close.
 */
function watchSpaNavigation(onRouteChange) {
  const notify = () => onRouteChange();

  window.addEventListener("popstate", notify);
  window.addEventListener("hashchange", notify);

  if (!window.__AI_CHAT_ORGANIZER_HISTORY_PATCHED__) {
    window.__AI_CHAT_ORGANIZER_HISTORY_PATCHED__ = true;
    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function (...args) {
      const ret = origPush.apply(this, args);
      window.dispatchEvent(new Event("ai-chat-organizer:navigate"));
      return ret;
    };
    history.replaceState = function (...args) {
      const ret = origReplace.apply(this, args);
      window.dispatchEvent(new Event("ai-chat-organizer:navigate"));
      return ret;
    };
  }

  window.addEventListener("ai-chat-organizer:navigate", notify);

  // Fallback pathname poll for frameworks that update history in MAIN world
  let lastPath = window.location.pathname;
  const pollTimer = setInterval(() => {
    if (window.location.pathname !== lastPath) {
      lastPath = window.location.pathname;
      notify();
    }
  }, 500);

  return () => {
    window.removeEventListener("popstate", notify);
    window.removeEventListener("hashchange", notify);
    window.removeEventListener("ai-chat-organizer:navigate", notify);
    clearInterval(pollTimer);
  };
}

/**
 * Pure lifecycle controller for lazy open / close / toggle / SPA mode switching.
 * Exported for unit testing.
 */
export function createToggleController({
  resolveKey,
  createAdapter,
  mountUI,
  startSpaWatch = () => () => {},
  attachEscapeKey = () => () => {},
}) {
  let isOpen = false;
  let currentKey = null;
  let currentInstance = null;
  let stopSpaWatch = () => {};
  let stopEscapeKey = () => {};
  let mountGeneration = 0;

  const teardownInstance = () => {
    if (!currentInstance) return;
    try {
      currentInstance.stopObserving?.();
    } catch {
      // ignore teardown errors
    }
    try {
      currentInstance.ui?.destroy();
    } catch {
      // ignore teardown errors
    }
    currentInstance = null;
    currentKey = null;
  };

  const syncMode = async () => {
    if (!isOpen) return null;
    const nextKey = resolveKey();
    if (nextKey === currentKey && currentInstance) {
      return currentInstance;
    }

    const gen = ++mountGeneration;
    teardownInstance();

    const nextAdapter = createAdapter(nextKey);
    if (!nextAdapter) {
      return null;
    }

    const ui = mountUI(nextAdapter, () => close());
    const stopObserving =
      typeof nextAdapter.observeChanges === "function"
        ? nextAdapter.observeChanges(() => {
            if (!isOpen || gen !== mountGeneration) return;
            ui.refresh().catch((err) => {
              console.error("[AI Chat Organizer] Refresh on DOM change failed:", err?.message || err);
            });
          })
        : () => {};

    currentKey = nextKey;
    currentInstance = { adapter: nextAdapter, ui, stopObserving };

    await ui.refresh();
    if (!isOpen || gen !== mountGeneration) {
      stopObserving();
      ui.destroy();
      if (currentInstance?.ui === ui) {
        currentInstance = null;
        currentKey = null;
      }
      return null;
    }

    return currentInstance;
  };

  const open = async () => {
    if (isOpen) return currentInstance;
    isOpen = true;
    stopEscapeKey = attachEscapeKey(() => close());
    stopSpaWatch = startSpaWatch(() => {
      syncMode().catch((err) => {
        console.error("[AI Chat Organizer] SPA mode switch error:", err?.message || err);
      });
    });
    return syncMode();
  };

  const close = () => {
    if (!isOpen && !currentInstance) return;
    isOpen = false;
    mountGeneration += 1;
    try {
      stopSpaWatch();
    } catch {
      // ignore
    }
    stopSpaWatch = () => {};
    try {
      stopEscapeKey();
    } catch {
      // ignore
    }
    stopEscapeKey = () => {};
    teardownInstance();
  };

  const toggle = async () => {
    if (isOpen) {
      close();
      return null;
    }
    return open();
  };

  return {
    isOpen: () => isOpen,
    getCurrentKey: () => currentKey,
    open,
    close,
    toggle,
    syncMode,
  };
}

/**
 * Attach Escape key handler while drawer is open (ignores Escape when a modal
 * is open or an input/textarea/select/contenteditable element is focused).
 */
function attachDocumentEscapeHandler(onEscape, getUi) {
  const onKeyDown = (event) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const ui = getUi();
    if (ui?.isModalOpen?.()) return;

    const path = typeof event.composedPath === "function" ? event.composedPath() : [event.target];
    const active = path[0];
    if (active instanceof Element) {
      const tag = active.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || active.isContentEditable) {
        return;
      }
    }
    onEscape();
  };

  document.addEventListener("keydown", onKeyDown);
  return () => document.removeEventListener("keydown", onKeyDown);
}

/**
 * Bootstrap the Universal AI Chat Organizer extension.
 * - When an explicit `adapter` is passed (e.g. `dev/preview.html`), mounts immediately.
 * - In the Chrome extension on live sites, stays completely idle until the user clicks
 *   the Chrome toolbar icon (`AI_CHAT_ORGANIZER_TOGGLE`).
 *
 * @param {object} [options]
 * @param {import("../adapters/baseAdapter.js").BaseAdapter} [options.adapter]
 * @param {HTMLElement} [options.mountTarget]
 */
export async function bootstrap({ adapter, mountTarget } = {}) {
  const target = mountTarget ?? document.body;

  // Explicit adapter passed (e.g. dev/preview.html or unit test): mount immediately
  if (adapter) {
    const ui = createOrganizerUI({ adapter, mountTarget: target });
    await ui.refresh();
    const stopObserving =
      typeof adapter.observeChanges === "function"
        ? adapter.observeChanges(() => {
            ui.refresh().catch((err) => {
              console.error("[AI Chat Organizer] Refresh on DOM change failed:", err?.message || err);
            });
          })
        : () => {};
    return { adapter, ui, stopObserving };
  }

  let activeUi = null;

  const controller = createToggleController({
    resolveKey: () => resolveAdapterKey(window.location, document),
    createAdapter: (key) => instantiateAdapter(key),
    mountUI: (nextAdapter, onClose) => {
      activeUi = createOrganizerUI({
        adapter: nextAdapter,
        mountTarget: target,
        onClose,
        showFloatingTab: false,
      });
      return activeUi;
    },
    startSpaWatch: (onRoute) => {
      if (String(window.location?.hostname ?? "").toLowerCase() === "claude.ai") {
        return watchSpaNavigation(onRoute);
      }
      return () => {};
    },
    attachEscapeKey: (onEscape) => attachDocumentEscapeHandler(onEscape, () => activeUi),
  });

  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    const onMessage = (message, _sender, sendResponse) => {
      if (message?.type !== TOGGLE_MESSAGE_TYPE) return;
      controller
        .toggle()
        .then(() => sendResponse?.({ open: controller.isOpen() }))
        .catch((err) => {
          console.error("[AI Chat Organizer] Toggle failed:", err?.message || err);
          sendResponse?.({ open: controller.isOpen(), error: err?.message || "Toggle failed" });
        });
      return true;
    };
    chrome.runtime.onMessage.addListener(onMessage);
  }

  return controller;
}

if (typeof window !== "undefined" && !window.__AI_CHAT_ORGANIZER_MANUAL_BOOT__) {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      bootstrap().catch((err) => {
        console.error("[AI Chat Organizer] Bootstrap error:", err?.message || err);
      });
    });
  } else {
    bootstrap().catch((err) => {
      console.error("[AI Chat Organizer] Bootstrap error:", err?.message || err);
    });
  }
}
