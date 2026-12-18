import { DELIMITER, joinPath, planBranchRename, sanitizeSegment, splitPath } from "./tree.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomBetween(min, max) {
  if (max <= 0) return 0;
  const span = Math.max(0, max - min);
  return min + Math.floor(Math.random() * (span + 1));
}

/**
 * Sequential, throttled action queue for platform-agnostic mutations.
 *
 * Enforces:
 * - Sequential execution with 400-800 ms randomized delay between requests.
 * - Virtual parent materialization before moving chats into a virtual folder.
 * - Capability-based confirmation hooks (moveIsOneWay, deleteDeletesChats).
 */
export function createActionQueue({
  adapter,
  confirm = async () => true,
  onProgress = () => {},
  minDelayMs = 400,
  maxDelayMs = 800,
} = {}) {
  if (!adapter) {
    throw new Error("createActionQueue requires an adapter");
  }

  let running = false;

  async function throttle(index, total) {
    if (index < total - 1 && maxDelayMs > 0) {
      await sleep(randomBetween(minDelayMs, maxDelayMs));
    }
  }

  /**
   * Ensure a virtual parent folder is materialized as a real native Project.
   * Returns the existing or newly created project.
   *
   * @param {string} folderPath
   * @param {Array<{ id: string, name: string }>} projects
   * @returns {Promise<{ id: string, name: string, materialized: boolean }>}
   */
  async function ensureFolderMaterialized(folderPath, projects) {
    const normalizedPath = joinPath(splitPath(folderPath));
    const existing = projects.find((p) => joinPath(splitPath(p.name)) === normalizedPath);
    if (existing) {
      return { ...existing, materialized: false };
    }
    const created = await adapter.createProject(normalizedPath);
    return { ...created, materialized: true };
  }

  /**
   * Create a new folder (optionally nested under `parentPath`).
   * Sanitizes the new segment so raw "/" becomes " - ".
   */
  async function createFolder({ parentPath = "", segmentName }) {
    const cleanSegment = sanitizeSegment(segmentName);
    if (!cleanSegment) {
      throw new Error("Folder name cannot be empty");
    }
    const fullPath = parentPath
      ? `${joinPath(splitPath(parentPath))}${DELIMITER}${cleanSegment}`
      : cleanSegment;

    return adapter.createProject(fullPath);
  }

  /**
   * Move one or more chats into a target folder path (or null for uncategorized).
   * Materializes virtual parents automatically and prompts when `moveIsOneWay` is true.
   */
  async function moveChats({ chatIds, targetPath, projects }) {
    const uniqueIds = Array.from(new Set(chatIds));
    if (uniqueIds.length === 0) {
      return { moved: 0, materializedProject: null, cancelled: false };
    }

    if (adapter.capabilities.moveIsOneWay) {
      if (targetPath === null) {
        throw new Error(`Removing chats back to Uncategorized is not supported on ${adapter.name}.`);
      }
      const ok = await confirm({
        type: "move-one-way",
        title: "One-way move confirmation",
        message: `Moving ${uniqueIds.length} chat(s) into "${targetPath}" on ${adapter.name} is one-way and cannot be undone (the original standalone chat will be archived and scheduled for deletion in 14 days). Continue?`,
        confirmLabel: "Move chats",
        requireDoubleConfirm: false,
      });
      if (!ok) {
        return { moved: 0, materializedProject: null, cancelled: true };
      }
    }

    running = true;
    let materializedProject = null;
    try {
      let targetProjectId = null;

      if (targetPath !== null) {
        const result = await ensureFolderMaterialized(targetPath, projects);
        targetProjectId = result.id;
        if (result.materialized) {
          materializedProject = { id: result.id, name: result.name };
          if (uniqueIds.length > 0 && maxDelayMs > 0) {
            await sleep(randomBetween(minDelayMs, maxDelayMs));
          }
        }
      }

      if (typeof adapter.moveChats === "function" && uniqueIds.length > 1) {
        const chunkSize = 50;
        const totalChunks = Math.ceil(uniqueIds.length / chunkSize);
        for (let c = 0; c < totalChunks; c++) {
          const chunk = uniqueIds.slice(c * chunkSize, (c + 1) * chunkSize);
          onProgress({
            action: "move",
            completed: c * chunkSize,
            total: uniqueIds.length,
            currentId: chunk[0],
            label: `Moving ${chunk.length} chat(s) (batch ${c + 1} of ${totalChunks})...`,
          });
          await adapter.moveChats(chunk, targetProjectId);
          await throttle(c, totalChunks);
        }
      } else {
        for (let i = 0; i < uniqueIds.length; i++) {
          const chatId = uniqueIds[i];
          onProgress({
            action: "move",
            completed: i,
            total: uniqueIds.length,
            currentId: chatId,
            label: `Moving chat ${i + 1} of ${uniqueIds.length}...`,
          });
          await adapter.moveChat(chatId, targetProjectId);
          await throttle(i, uniqueIds.length);
        }
      }

      onProgress({
        action: "move",
        completed: uniqueIds.length,
        total: uniqueIds.length,
        currentId: null,
        label: `Moved ${uniqueIds.length} chat(s)`,
      });

      return { moved: uniqueIds.length, materializedProject, cancelled: false };
    } finally {
      running = false;
    }
  }

  /**
   * Rename a folder branch (real or virtual) sequentially with throttling.
   */
  async function renameBranch({ oldPath, newSegmentName, projects }) {
    const oldSegments = splitPath(oldPath);
    if (oldSegments.length === 0) {
      return { renamed: 0, cancelled: false };
    }

    const cleanSegment = sanitizeSegment(newSegmentName);
    if (!cleanSegment) {
      throw new Error("New folder name cannot be empty");
    }

    const newSegments = [...oldSegments.slice(0, -1), cleanSegment];
    const newPath = joinPath(newSegments);
    const plan = planBranchRename(projects, oldPath, newPath);

    if (plan.length === 0) {
      return { renamed: 0, cancelled: false };
    }

    running = true;
    try {
      if (typeof adapter.renameProjectsBatch === "function" && plan.length > 1) {
        onProgress({
          action: "rename",
          completed: 0,
          total: plan.length,
          currentId: plan[0].projectId,
          label: `Renaming ${plan.length} folder(s)...`,
        });
        await adapter.renameProjectsBatch(plan);
      } else {
        for (let i = 0; i < plan.length; i++) {
          const step = plan[i];
          onProgress({
            action: "rename",
            completed: i,
            total: plan.length,
            currentId: step.projectId,
            label: `Renaming folder ${i + 1} of ${plan.length}...`,
          });
          await adapter.renameProject(step.projectId, step.newName);
          await throttle(i, plan.length);
        }
      }

      onProgress({
        action: "rename",
        completed: plan.length,
        total: plan.length,
        currentId: null,
        label: `Renamed ${plan.length} folder(s)`,
      });

      return { renamed: plan.length, cancelled: false };
    } finally {
      running = false;
    }
  }

  /**
   * Delete a native project.
   * - When `deleteDeletesChats: true` AND `moveIsOneWay: false` (e.g. Gemini):
   *   Offers safe-delete evacuation ("Move chats to Uncategorized first, then delete Notebook")
   *   as default, plus secondary double-confirmed permanent delete.
   * - When `deleteDeletesChats: true` AND `moveIsOneWay: true` (e.g. Claude):
   *   Hides evacuation (unassigning is unsupported) and requires double-confirmation permanent delete.
   */
  async function deleteFolder({ projectId, projectName, chatIds = [] }) {
    const destructive = Boolean(adapter.capabilities.deleteDeletesChats);
    const canEvacuate = destructive && !adapter.capabilities.moveIsOneWay;
    const folderTerm = adapter.capabilities.folderTerm || "Folder";
    const retainedWarning =
      adapter.capabilities.retainedAssetsWarning ||
      "any attached files or custom instructions inside it will still be deleted";

    const decision = await confirm({
      type: "delete-folder",
      title: canEvacuate
        ? `Safe delete ${folderTerm}`
        : destructive
          ? "Permanent deletion warning"
          : `Delete ${folderTerm}`,
      message: canEvacuate
        ? `Deleting "${projectName}" on ${adapter.name} permanently deletes everything inside it (${retainedWarning}). Choose how to handle its ${chatIds.length} chat(s):`
        : destructive
          ? `Deleting "${projectName}" on ${adapter.name} will PERMANENTLY DELETE the ${folderTerm} along with all moved chats, threads, files, and sessions inside it. This cannot be undone.`
          : `Delete ${folderTerm} "${projectName}"? Items inside will move back to Uncategorized (none will be deleted).`,
      confirmLabel: canEvacuate
        ? "Proceed"
        : destructive
          ? `Delete ${folderTerm} & chats`
          : `Delete ${folderTerm}`,
      requireDoubleConfirm: destructive,
      safeDeleteOptions: canEvacuate
        ? {
            folderTerm,
            chatCount: chatIds.length,
            defaultMode: "move-then-delete",
            moveThenDeleteLabel: `Move ${chatIds.length} chat(s) to Uncategorized first, then delete ${folderTerm} (${retainedWarning})`,
            deleteAllLabel: `Delete ${folderTerm} and all chats permanently`,
          }
        : null,
    });

    const confirmed = typeof decision === "object" ? Boolean(decision?.confirmed) : Boolean(decision);
    if (!confirmed) {
      return { deleted: false, movedChats: 0, cancelled: true };
    }

    const mode =
      typeof decision === "object" && decision?.mode
        ? decision.mode
        : canEvacuate
          ? "move-then-delete"
          : destructive
            ? "delete-all"
            : "delete-only";

    running = true;
    let movedChats = 0;
    try {
      if (canEvacuate && mode === "move-then-delete" && chatIds.length > 0) {
        if (typeof adapter.moveChats === "function" && chatIds.length > 1) {
          const chunkSize = 50;
          const totalChunks = Math.ceil(chatIds.length / chunkSize);
          for (let c = 0; c < totalChunks; c++) {
            const chunk = chatIds.slice(c * chunkSize, (c + 1) * chunkSize);
            onProgress({
              action: "move",
              completed: movedChats,
              total: chatIds.length,
              currentId: chunk[0],
              label: `Evacuating ${chunk.length} chat(s) to Uncategorized (batch ${c + 1} of ${totalChunks})...`,
            });
            await adapter.moveChats(chunk, null);
            movedChats += chunk.length;
            await throttle(c, totalChunks);
          }
        } else {
          for (let i = 0; i < chatIds.length; i++) {
            onProgress({
              action: "move",
              completed: i,
              total: chatIds.length,
              currentId: chatIds[i],
              label: `Moving chat ${i + 1} of ${chatIds.length} to Uncategorized...`,
            });
            await adapter.moveChat(chatIds[i], null);
            movedChats += 1;
            await throttle(i, chatIds.length);
          }
        }
        if (maxDelayMs > 0) {
          await sleep(randomBetween(minDelayMs, maxDelayMs));
        }
      }

      onProgress({
        action: "delete",
        completed: 0,
        total: 1,
        currentId: projectId,
        label: `Deleting "${projectName}"...`,
      });
      await adapter.deleteProject(projectId);
      onProgress({
        action: "delete",
        completed: 1,
        total: 1,
        currentId: null,
        label: `Deleted "${projectName}"`,
      });

      return { deleted: true, movedChats, mode, cancelled: false };
    } finally {
      running = false;
    }
  }

  return {
    isRunning: () => running,
    ensureFolderMaterialized,
    createFolder,
    moveChats,
    renameBranch,
    deleteFolder,
  };
}
