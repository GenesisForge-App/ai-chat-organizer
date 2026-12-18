import { createActionQueue } from "./actions.js";
import { createSelectionState, searchChats } from "./search.js";
import { sanitizeNavigationUrl } from "./security.js";
import { buildTree } from "./tree.js";

const STYLES = `
  :host {
    all: initial;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    color: #e5e7eb;
    font-size: 13px;
    line-height: 1.4;
    z-index: 2147483640;
    position: fixed;
    top: 0;
    right: 0;
    height: 100vh;
    pointer-events: none;
  }

  * {
    box-sizing: border-box;
  }

  .shell {
    position: relative;
    height: 100%;
    display: flex;
    align-items: stretch;
    pointer-events: none;
  }

  .toggle-tab {
    pointer-events: auto;
    position: fixed;
    right: 0;
    top: 50%;
    transform: translateY(-50%);
    background: #18181b;
    color: #f4f4f5;
    border: 1px solid #3f3f46;
    border-right: none;
    border-radius: 8px 0 0 8px;
    padding: 12px 8px;
    cursor: pointer;
    writing-mode: vertical-rl;
    text-orientation: mixed;
    font-weight: 600;
    font-size: 12px;
    letter-spacing: 0.04em;
    box-shadow: -4px 0 16px rgba(0, 0, 0, 0.35);
    transition: background 0.15s ease, right 0.2s ease;
  }

  .toggle-tab:hover {
    background: #27272a;
  }

  .drawer {
    pointer-events: auto;
    width: 380px;
    max-width: 92vw;
    height: 100vh;
    background: #111114;
    border-left: 1px solid #27272a;
    box-shadow: -8px 0 28px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    transform: translateX(0);
    transition: transform 0.2s ease;
  }

  .drawer.collapsed {
    transform: translateX(100%);
    pointer-events: none;
  }

  .header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 14px;
    border-bottom: 1px solid #27272a;
    background: #18181b;
    gap: 8px;
  }

  .title-wrap {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .title {
    font-weight: 600;
    font-size: 14px;
    color: #fafafa;
  }

  .subtitle {
    font-size: 11px;
    color: #a1a1aa;
  }

  .header-actions {
    display: flex;
    gap: 6px;
  }

  button {
    font-family: inherit;
    font-size: 12px;
    cursor: pointer;
    border: 1px solid #3f3f46;
    background: #27272a;
    color: #f4f4f5;
    border-radius: 6px;
    padding: 5px 9px;
    transition: background 0.12s ease, border-color 0.12s ease;
  }

  button:hover:not(:disabled) {
    background: #3f3f46;
  }

  button:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  button.primary {
    background: #2563eb;
    border-color: #2563eb;
    color: #ffffff;
  }

  button.primary:hover:not(:disabled) {
    background: #1d4ed8;
  }

  button.danger {
    background: #dc2626;
    border-color: #dc2626;
    color: #ffffff;
  }

  button.danger:hover:not(:disabled) {
    background: #b91c1c;
  }

  button.icon-btn {
    padding: 2px 6px;
    font-size: 11px;
    background: transparent;
    border-color: transparent;
    color: #a1a1aa;
  }

  button.icon-btn:hover:not(:disabled) {
    background: #27272a;
    color: #f4f4f5;
  }

  .toolbar {
    padding: 10px 14px;
    border-bottom: 1px solid #27272a;
    display: flex;
    flex-direction: column;
    gap: 8px;
    background: #141418;
  }

  .search-row {
    display: flex;
    gap: 6px;
  }

  .search-input,
  .select-input,
  .text-input {
    width: 100%;
    background: #09090b;
    color: #f4f4f5;
    border: 1px solid #3f3f46;
    border-radius: 6px;
    padding: 6px 9px;
    font-size: 12px;
    font-family: inherit;
    outline: none;
  }

  .search-input:focus,
  .select-input:focus,
  .text-input:focus {
    border-color: #3b82f6;
  }

  .bulk-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    padding: 6px 8px;
    background: #1e293b;
    border: 1px solid #334155;
    border-radius: 6px;
    font-size: 12px;
  }

  .bulk-bar.hidden {
    display: none;
  }

  .bulk-count {
    font-weight: 600;
    color: #93c5fd;
    margin-right: auto;
  }

  .progress-bar {
    padding: 8px 14px;
    background: #172554;
    border-bottom: 1px solid #1e3a8a;
    color: #bfdbfe;
    font-size: 12px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .progress-bar.hidden {
    display: none;
  }

  .content {
    flex: 1;
    overflow-y: auto;
    padding: 10px 10px 24px;
  }

  .section-label {
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #71717a;
    padding: 8px 6px 4px;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .folder-node {
    margin-bottom: 2px;
  }

  .folder-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 6px;
    border-radius: 6px;
    cursor: pointer;
    user-select: none;
    border: 1px solid transparent;
  }

  .folder-row:hover {
    background: #1f1f24;
  }

  .folder-row.drag-over {
    background: #1e3a8a;
    border-color: #60a5fa;
  }

  .chevron {
    width: 14px;
    text-align: center;
    font-size: 10px;
    color: #a1a1aa;
    flex-shrink: 0;
  }

  .folder-name {
    font-weight: 500;
    color: #f4f4f5;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
  }

  .badge {
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 999px;
    background: #27272a;
    color: #a1a1aa;
    flex-shrink: 0;
  }

  .badge.virtual {
    background: #2e1065;
    color: #c4b5fd;
    border: 1px solid #5b21b6;
  }

  .folder-actions {
    display: flex;
    gap: 2px;
    opacity: 0;
    transition: opacity 0.1s ease;
  }

  .folder-row:hover .folder-actions {
    opacity: 1;
  }

  .folder-children {
    padding-left: 14px;
    border-left: 1px solid #27272a;
    margin-left: 11px;
  }

  .chat-row {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 4px 6px;
    border-radius: 5px;
    cursor: grab;
    color: #d4d4d8;
  }

  .chat-row:hover {
    background: #1f1f24;
  }

  .chat-row.selected {
    background: #1e293b;
  }

  .chat-row.move-locked {
    cursor: default;
  }

  .chat-row.move-locked input[type="checkbox"] {
    cursor: not-allowed;
    opacity: 0.35;
  }

  .chat-row input[type="checkbox"] {
    accent-color: #3b82f6;
    cursor: pointer;
    flex-shrink: 0;
  }

  .chat-title {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    flex: 1;
    font-size: 12.5px;
  }

  .chat-path-hint {
    font-size: 10.5px;
    color: #71717a;
    max-width: 120px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .uncategorized-drop {
    margin-top: 10px;
    padding: 4px;
    border-radius: 6px;
    border: 1px dashed transparent;
  }

  .uncategorized-drop.drag-over {
    background: #1e3a8a;
    border-color: #60a5fa;
  }

  .empty-state {
    color: #71717a;
    font-size: 12px;
    padding: 12px 6px;
    text-align: center;
  }

  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.65);
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: auto;
    z-index: 2147483647;
  }

  .modal-backdrop.hidden {
    display: none;
  }

  .modal {
    width: 360px;
    max-width: 90vw;
    background: #18181b;
    border: 1px solid #3f3f46;
    border-radius: 10px;
    padding: 16px;
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .modal-title {
    font-size: 15px;
    font-weight: 600;
    color: #fafafa;
  }

  .modal-message {
    font-size: 13px;
    color: #d4d4d8;
    line-height: 1.5;
  }

  .double-confirm-row {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px;
    background: #450a0a;
    border: 1px solid #991b1b;
    border-radius: 6px;
    font-size: 12px;
    color: #fecaca;
  }

  .safe-delete-options {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .safe-delete-option {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 8px;
    background: #09090b;
    border: 1px solid #3f3f46;
    border-radius: 6px;
    font-size: 12px;
    color: #e4e4e7;
    cursor: pointer;
  }

  .safe-delete-option input[type="radio"] {
    margin-top: 2px;
    accent-color: #3b82f6;
  }

  .hidden {
    display: none !important;
  }

  .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 4px;
  }
`;

/**
 * Mount the Shadow DOM collapsible organizer drawer.
 * @param {object} options
 * @param {import("../adapters/baseAdapter.js").BaseAdapter} options.adapter
 * @param {HTMLElement} [options.mountTarget]
 * @param {number} [options.minDelayMs]
 * @param {number} [options.maxDelayMs]
 */
export function createOrganizerUI({
  adapter,
  mountTarget = document.body,
  minDelayMs = 400,
  maxDelayMs = 800,
  onClose = null,
  showFloatingTab = true,
} = {}) {
  const existing = document.getElementById("ai-chat-organizer-root");
  if (existing) {
    existing.remove();
  }

  const host = document.createElement("div");
  host.id = "ai-chat-organizer-root";
  const shadow = host.attachShadow({ mode: "open" });

  const styleEl = document.createElement("style");
  styleEl.textContent = STYLES;
  shadow.appendChild(styleEl);

  const shell = document.createElement("div");
  shell.className = "shell";
  shell.innerHTML = `
    <button class="toggle-tab" type="button" aria-label="Toggle Chat Organizer">Organizer</button>
    <aside class="drawer" aria-label="Universal AI Chat Organizer">
      <div class="header">
        <div class="title-wrap">
          <div class="title">AI Chat Organizer</div>
          <div class="subtitle" data-role="subtitle">Loading...</div>
        </div>
        <div class="header-actions">
          <button type="button" data-action="new-folder">+ Folder</button>
          <button type="button" data-action="refresh" title="Refresh">↻</button>
          <button type="button" data-action="collapse" title="Collapse">✕</button>
        </div>
      </div>

      <div class="toolbar">
        <div class="search-row">
          <input class="search-input" type="search" placeholder="Search chats or folders..." aria-label="Search chats" />
        </div>
        <div class="bulk-bar hidden" data-role="bulk-bar">
          <span class="bulk-count" data-role="bulk-count">0 selected</span>
          <select class="select-input" data-role="bulk-target" style="width: auto; max-width: 160px;"></select>
          <button type="button" class="primary" data-action="bulk-move">Move</button>
          <button type="button" data-action="bulk-clear">Clear</button>
        </div>
      </div>

      <div class="progress-bar hidden" data-role="progress">
        <span data-role="progress-label"></span>
      </div>

      <div class="content" data-role="content"></div>
    </aside>

    <div class="modal-backdrop hidden" data-role="modal-backdrop">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-title" data-role="modal-title"></div>
        <div class="modal-message" data-role="modal-message"></div>
        <div class="safe-delete-options hidden" data-role="safe-delete-options">
          <label class="safe-delete-option">
            <input type="radio" name="safe-delete-mode" value="move-then-delete" checked />
            <span data-role="safe-delete-move-label"></span>
          </label>
          <label class="safe-delete-option">
            <input type="radio" name="safe-delete-mode" value="delete-all" />
            <span data-role="safe-delete-all-label"></span>
          </label>
        </div>
        <label class="double-confirm-row hidden" data-role="double-confirm-wrap">
          <input type="checkbox" data-role="double-confirm-check" />
          <span>I understand this action permanently deletes conversations and cannot be undone.</span>
        </label>
        <div class="modal-actions">
          <button type="button" data-action="modal-cancel">Cancel</button>
          <button type="button" class="primary" data-action="modal-confirm">Confirm</button>
        </div>
      </div>
    </div>
  `;
  shadow.appendChild(shell);
  mountTarget.appendChild(host);

  // DOM references inside Shadow DOM
  const toggleTab = shadow.querySelector(".toggle-tab");
  const drawer = shadow.querySelector(".drawer");
  const subtitleEl = shadow.querySelector('[data-role="subtitle"]');
  const searchInput = shadow.querySelector(".search-input");
  const bulkBar = shadow.querySelector('[data-role="bulk-bar"]');
  const bulkCountEl = shadow.querySelector('[data-role="bulk-count"]');
  const bulkTargetSelect = shadow.querySelector('[data-role="bulk-target"]');
  const progressEl = shadow.querySelector('[data-role="progress"]');
  const progressLabelEl = shadow.querySelector('[data-role="progress-label"]');
  const contentEl = shadow.querySelector('[data-role="content"]');

  const modalBackdrop = shadow.querySelector('[data-role="modal-backdrop"]');
  const modalTitleEl = shadow.querySelector('[data-role="modal-title"]');
  const modalMessageEl = shadow.querySelector('[data-role="modal-message"]');
  const safeDeleteOptionsEl = shadow.querySelector('[data-role="safe-delete-options"]');
  const safeDeleteMoveLabelEl = shadow.querySelector('[data-role="safe-delete-move-label"]');
  const safeDeleteAllLabelEl = shadow.querySelector('[data-role="safe-delete-all-label"]');
  const safeDeleteRadios = shadow.querySelectorAll('input[name="safe-delete-mode"]');
  const doubleConfirmWrap = shadow.querySelector('[data-role="double-confirm-wrap"]');
  const doubleConfirmCheck = shadow.querySelector('[data-role="double-confirm-check"]');
  const modalCancelBtn = shadow.querySelector('[data-action="modal-cancel"]');
  const modalConfirmBtn = shadow.querySelector('[data-action="modal-confirm"]');

  // State
  let projects = [];
  let chats = [];
  let tree = buildTree([], []);
  let query = "";
  let collapsed = false;
  let destroyed = false;
  let refreshGeneration = 0;
  const expandedPaths = new Set();
  const selection = createSelectionState();

  function showConfirmModal({
    title,
    message,
    confirmLabel = "Confirm",
    requireDoubleConfirm = false,
    safeDeleteOptions = null,
  }) {
    return new Promise((resolve) => {
      modalTitleEl.textContent = title;
      modalMessageEl.textContent = message;
      doubleConfirmCheck.checked = false;

      let selectedMode = safeDeleteOptions?.defaultMode ?? "move-then-delete";

      const syncModalState = () => {
        if (safeDeleteOptions) {
          const term = safeDeleteOptions.folderTerm || "Folder";
          const isPermanentAll = selectedMode === "delete-all";
          modalConfirmBtn.textContent = isPermanentAll
            ? `Delete ${term} & chats`
            : `Move chats & delete ${term}`;
          modalConfirmBtn.className = isPermanentAll ? "danger" : "primary";
          doubleConfirmWrap.classList.toggle("hidden", !isPermanentAll);
          modalConfirmBtn.disabled = isPermanentAll ? !doubleConfirmCheck.checked : false;
        } else {
          modalConfirmBtn.textContent = confirmLabel;
          modalConfirmBtn.className = requireDoubleConfirm ? "danger" : "primary";
          doubleConfirmWrap.classList.toggle("hidden", !requireDoubleConfirm);
          modalConfirmBtn.disabled = requireDoubleConfirm ? !doubleConfirmCheck.checked : false;
        }
      };

      if (safeDeleteOptions) {
        safeDeleteOptionsEl.classList.remove("hidden");
        safeDeleteMoveLabelEl.textContent = safeDeleteOptions.moveThenDeleteLabel;
        safeDeleteAllLabelEl.textContent = safeDeleteOptions.deleteAllLabel;
        for (const radio of safeDeleteRadios) {
          radio.checked = radio.value === selectedMode;
        }
      } else {
        safeDeleteOptionsEl.classList.add("hidden");
      }

      syncModalState();
      modalBackdrop.classList.remove("hidden");

      const onRadioChange = (e) => {
        selectedMode = e.target.value;
        doubleConfirmCheck.checked = false;
        syncModalState();
      };

      const onCheck = () => syncModalState();

      const cleanup = () => {
        modalBackdrop.classList.add("hidden");
        modalCancelBtn.removeEventListener("click", onCancel);
        modalConfirmBtn.removeEventListener("click", onConfirm);
        doubleConfirmCheck.removeEventListener("change", onCheck);
        for (const radio of safeDeleteRadios) {
          radio.removeEventListener("change", onRadioChange);
        }
      };

      const onCancel = () => {
        cleanup();
        resolve(safeDeleteOptions ? { confirmed: false, mode: selectedMode } : false);
      };
      const onConfirm = () => {
        cleanup();
        resolve(safeDeleteOptions ? { confirmed: true, mode: selectedMode } : true);
      };

      for (const radio of safeDeleteRadios) {
        radio.addEventListener("change", onRadioChange);
      }
      doubleConfirmCheck.addEventListener("change", onCheck);
      modalCancelBtn.addEventListener("click", onCancel);
      modalConfirmBtn.addEventListener("click", onConfirm);
    });
  }

  function setProgress(label) {
    if (!label) {
      progressEl.classList.add("hidden");
      progressLabelEl.textContent = "";
    } else {
      progressEl.classList.remove("hidden");
      progressLabelEl.textContent = label;
    }
  }

  const actions = createActionQueue({
    adapter,
    confirm: showConfirmModal,
    onProgress: (info) => setProgress(info.label),
    minDelayMs,
    maxDelayMs,
  });

  function updateBulkBar() {
    const count = selection.count();
    if (count === 0) {
      bulkBar.classList.add("hidden");
      return;
    }
    bulkBar.classList.remove("hidden");
    bulkCountEl.textContent = `${count} selected`;

    const currentValue = bulkTargetSelect.value;
    bulkTargetSelect.replaceChildren();

    if (!adapter.capabilities.moveIsOneWay) {
      const uncatOpt = document.createElement("option");
      uncatOpt.value = "__UNCATEGORIZED__";
      uncatOpt.textContent = "Uncategorized";
      bulkTargetSelect.appendChild(uncatOpt);
    }

    const projectById = new Map(projects.map((p) => [p.id, p]));
    const allPaths = Array.from(tree.nodesByPath.keys()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: "base" })
    );
    for (const path of allPaths) {
      const node = tree.nodesByPath.get(path);
      if (node.projectId && projectById.get(node.projectId)?.isArchived) {
        continue;
      }
      const opt = document.createElement("option");
      opt.value = path;
      opt.textContent = node.isVirtual ? `${path} (virtual)` : path;
      bulkTargetSelect.appendChild(opt);
    }

    if (currentValue) {
      bulkTargetSelect.value = currentValue;
    }
  }

  function createChatRow(chat, { showPathHint = false, projectNameById } = {}) {
    const moveLocked = Boolean(adapter.capabilities.moveIsOneWay && chat.projectId !== null);
    const lockReason = `Already filed in a Project — moving or unassigning is not supported on ${adapter.name}.`;

    const row = document.createElement("div");
    row.className = `chat-row${selection.has(chat.id) ? " selected" : ""}${moveLocked ? " move-locked" : ""}`;
    row.draggable = !moveLocked;
    row.dataset.chatId = chat.id;
    if (moveLocked) {
      row.title = lockReason;
    }

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = !moveLocked && selection.has(chat.id);
    checkbox.disabled = moveLocked;
    if (moveLocked) {
      checkbox.title = lockReason;
    }
    checkbox.addEventListener("click", (e) => e.stopPropagation());
    checkbox.addEventListener("change", () => {
      if (moveLocked) return;
      selection.toggle(chat.id);
      row.classList.toggle("selected", selection.has(chat.id));
      updateBulkBar();
    });

    const titleSpan = document.createElement("span");
    titleSpan.className = "chat-title";
    titleSpan.textContent = chat.title;
    titleSpan.title = moveLocked ? `${chat.title} — ${lockReason}` : chat.title;
    if (chat.url && typeof window !== "undefined") {
      const safeUrl = sanitizeNavigationUrl(chat.url, window.location.origin);
      if (safeUrl) {
        titleSpan.style.cursor = "pointer";
        titleSpan.addEventListener("click", (e) => {
          e.stopPropagation();
          window.location.assign(safeUrl);
        });
      }
    }

    row.appendChild(checkbox);
    row.appendChild(titleSpan);

    if (showPathHint && chat.projectId && projectNameById?.has(chat.projectId)) {
      const hint = document.createElement("span");
      hint.className = "chat-path-hint";
      hint.textContent = projectNameById.get(chat.projectId);
      hint.title = projectNameById.get(chat.projectId);
      row.appendChild(hint);
    }

    if (!moveLocked) {
      row.addEventListener("dragstart", (e) => {
        const draggedIds = selection.has(chat.id) ? selection.toArray() : [chat.id];
        e.dataTransfer.setData("application/x-ai-chat-ids", JSON.stringify(draggedIds));
        e.dataTransfer.effectAllowed = "move";
      });
    }

    return row;
  }

  function attachDropTarget(el, targetPath) {
    el.addEventListener("dragover", (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      el.classList.add("drag-over");
    });
    el.addEventListener("dragleave", () => {
      el.classList.remove("drag-over");
    });
    el.addEventListener("drop", async (e) => {
      e.preventDefault();
      el.classList.remove("drag-over");
      const raw = e.dataTransfer.getData("application/x-ai-chat-ids");
      if (!raw) return;
      try {
        const chatIds = JSON.parse(raw);
        if (!Array.isArray(chatIds) || chatIds.length === 0) return;
        const result = await actions.moveChats({ chatIds, targetPath, projects });
        if (!result.cancelled) {
          selection.clear();
          await refresh();
        }
      } catch (err) {
        console.error("[AI Chat Organizer] Drop move failed:", err);
      } finally {
        setProgress("");
      }
    });
  }

  function renderFolderNode(node) {
    const container = document.createElement("div");
    container.className = "folder-node";

    const isExpanded = expandedPaths.has(node.path);

    const row = document.createElement("div");
    row.className = "folder-row";
    attachDropTarget(row, node.path);

    const chevron = document.createElement("span");
    chevron.className = "chevron";
    chevron.textContent = isExpanded ? "▾" : "▸";

    const nameEl = document.createElement("span");
    nameEl.className = "folder-name";
    nameEl.textContent = node.name;
    nameEl.title = node.path;

    const countBadge = document.createElement("span");
    countBadge.className = "badge";
    countBadge.textContent = String(node.totalChatCount);

    row.appendChild(chevron);
    row.appendChild(nameEl);

    if (node.isVirtual) {
      const vBadge = document.createElement("span");
      vBadge.className = "badge virtual";
      vBadge.textContent = "virtual";
      vBadge.title = "Virtual parent folder (created automatically when you move a chat here)";
      row.appendChild(vBadge);
    }

    row.appendChild(countBadge);

    const actionsWrap = document.createElement("div");
    actionsWrap.className = "folder-actions";

    const renameBtn = document.createElement("button");
    renameBtn.type = "button";
    renameBtn.className = "icon-btn";
    renameBtn.textContent = "✎";
    renameBtn.title = "Rename folder branch";
    renameBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const next = window.prompt(`Rename folder "${node.name}" to:`, node.name);
      if (!next || next.trim() === node.name) return;
      try {
        await actions.renameBranch({
          oldPath: node.path,
          newSegmentName: next,
          projects,
        });
        await refresh();
      } catch (err) {
        console.error("[AI Chat Organizer] Rename failed:", err);
      } finally {
        setProgress("");
      }
    });
    actionsWrap.appendChild(renameBtn);

    if (!node.isVirtual && node.projectId) {
      const deleteBtn = document.createElement("button");
      deleteBtn.type = "button";
      deleteBtn.className = "icon-btn";
      deleteBtn.textContent = "🗑";
      deleteBtn.title = "Delete folder";
      deleteBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        try {
          const result = await actions.deleteFolder({
            projectId: node.projectId,
            projectName: node.path,
            chatIds: node.chats.map((c) => c.id),
          });
          if (result.deleted) {
            await refresh();
          }
        } catch (err) {
          console.error("[AI Chat Organizer] Delete failed:", err);
        } finally {
          setProgress("");
        }
      });
      actionsWrap.appendChild(deleteBtn);
    }

    row.appendChild(actionsWrap);

    row.addEventListener("click", () => {
      if (expandedPaths.has(node.path)) {
        expandedPaths.delete(node.path);
      } else {
        expandedPaths.add(node.path);
      }
      render();
    });

    container.appendChild(row);

    if (isExpanded) {
      const childrenWrap = document.createElement("div");
      childrenWrap.className = "folder-children";

      for (const child of node.children) {
        childrenWrap.appendChild(renderFolderNode(child));
      }

      for (const chat of node.chats) {
        childrenWrap.appendChild(createChatRow(chat));
      }

      if (node.children.length === 0 && node.chats.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent = "Empty folder";
        childrenWrap.appendChild(empty);
      }

      container.appendChild(childrenWrap);
    }

    return container;
  }

  function render() {
    const projectNameById = new Map(projects.map((p) => [p.id, p.name]));
    subtitleEl.textContent = `${adapter.name} · ${chats.length} chats · ${projects.length} folders`;
    updateBulkBar();

    contentEl.replaceChildren();

    if (query.trim()) {
      const matches = searchChats(chats, query, { projectNameById });
      const label = document.createElement("div");
      label.className = "section-label";
      label.textContent = `Search Results (${matches.length})`;

      if (matches.length > 0) {
        const selectAllBtn = document.createElement("button");
        selectAllBtn.type = "button";
        selectAllBtn.className = "icon-btn";
        selectAllBtn.textContent = "Select all";
        selectAllBtn.addEventListener("click", () => {
          const selectable = adapter.capabilities.moveIsOneWay
            ? matches.filter((c) => c.projectId === null)
            : matches;
          selection.selectMany(selectable.map((c) => c.id));
          render();
        });
        label.appendChild(selectAllBtn);
      }

      contentEl.appendChild(label);

      if (matches.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent = `No chats matching "${query}"`;
        contentEl.appendChild(empty);
      } else {
        for (const chat of matches) {
          contentEl.appendChild(createChatRow(chat, { showPathHint: true, projectNameById }));
        }
      }
      return;
    }

    const foldersLabel = document.createElement("div");
    foldersLabel.className = "section-label";
    foldersLabel.textContent = "Folders";
    contentEl.appendChild(foldersLabel);

    if (tree.roots.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "No folders yet. Click + Folder to create one.";
      contentEl.appendChild(empty);
    } else {
      for (const root of tree.roots) {
        contentEl.appendChild(renderFolderNode(root));
      }
    }

    const uncatSection = document.createElement("div");
    uncatSection.className = "uncategorized-drop";
    if (!adapter.capabilities.moveIsOneWay) {
      attachDropTarget(uncatSection, null);
    }

    const uncatLabel = document.createElement("div");
    uncatLabel.className = "section-label";
    uncatLabel.textContent = `Uncategorized (${tree.uncategorized.length})`;
    uncatSection.appendChild(uncatLabel);

    if (tree.uncategorized.length === 0) {
      const empty = document.createElement("div");
      empty.className = "empty-state";
      empty.textContent = "All chats are organized";
      uncatSection.appendChild(empty);
    } else {
      for (const chat of tree.uncategorized) {
        uncatSection.appendChild(createChatRow(chat));
      }
    }

    contentEl.appendChild(uncatSection);
  }

  async function refresh() {
    if (destroyed) return;
    const gen = ++refreshGeneration;
    subtitleEl.textContent = "Syncing...";
    const loadedProjects = await adapter.listProjects();
    if (destroyed || gen !== refreshGeneration) return;
    const loadedChats = await adapter.listChats();
    if (destroyed || gen !== refreshGeneration) return;
    projects = loadedProjects;
    chats = loadedChats;
    tree = buildTree(projects, chats);

    // Expand top-level roots on first load for immediate visibility
    if (expandedPaths.size === 0) {
      for (const root of tree.roots) {
        expandedPaths.add(root.path);
      }
    }

    render();
  }

  function setCollapsed(nextCollapsed) {
    collapsed = nextCollapsed;
    drawer.classList.toggle("collapsed", collapsed);
    toggleTab.style.display = showFloatingTab && collapsed ? "block" : "none";
  }

  // Event wiring
  toggleTab.addEventListener("click", () => setCollapsed(false));
  shadow.querySelector('[data-action="collapse"]').addEventListener("click", () => {
    if (typeof onClose === "function") {
      onClose();
    } else {
      setCollapsed(true);
    }
  });
  shadow.querySelector('[data-action="refresh"]').addEventListener("click", () => {
    refresh().catch((err) => console.error("[AI Chat Organizer] Refresh failed:", err?.message || err));
  });

  shadow.querySelector('[data-action="new-folder"]').addEventListener("click", async () => {
    const name = window.prompt('New folder name (use " / " for nesting, e.g. Work / Q4):');
    if (!name || !name.trim()) return;
    try {
      const segments = name.split(" / ");
      const parentPath = segments.length > 1 ? segments.slice(0, -1).join(" / ") : "";
      const segmentName = segments[segments.length - 1];
      await actions.createFolder({ parentPath, segmentName });
      await refresh();
    } catch (err) {
      console.error("[AI Chat Organizer] Create folder failed:", err);
    }
  });

  searchInput.addEventListener("input", (e) => {
    query = e.target.value;
    render();
  });

  shadow.querySelector('[data-action="bulk-clear"]').addEventListener("click", () => {
    selection.clear();
    render();
  });

  shadow.querySelector('[data-action="bulk-move"]').addEventListener("click", async () => {
    const chatIds = selection.toArray();
    if (chatIds.length === 0) return;
    const rawTarget = bulkTargetSelect.value;
    const targetPath = rawTarget === "__UNCATEGORIZED__" ? null : rawTarget;
    try {
      const result = await actions.moveChats({ chatIds, targetPath, projects });
      if (!result.cancelled) {
        selection.clear();
        await refresh();
      }
    } catch (err) {
      console.error("[AI Chat Organizer] Bulk move failed:", err);
    } finally {
      setProgress("");
    }
  });

  setCollapsed(false);

  return {
    host,
    shadow,
    refresh,
    setCollapsed,
    isModalOpen: () => !modalBackdrop.classList.contains("hidden"),
    destroy: () => {
      destroyed = true;
      refreshGeneration += 1;
      host.remove();
    },
  };
}
