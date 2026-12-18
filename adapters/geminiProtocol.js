/**
 * Pure JavaScript protocol helpers for Gemini's Boq `batchexecute` RPCs.
 * Zero DOM or network dependencies — safe to unit-test directly in Node.
 */

export const GEMINI_RPC = Object.freeze({
  LIST_CHATS: "MaZiqc",
  LIST_NOTEBOOKS: "CNgdBe",
  CREATE_NOTEBOOK: "oMH3Zd",
  RENAME_NOTEBOOK: "kHv0Vd",
  MOVE_CHAT: "MUAZcd",
  DELETE_NOTEBOOK: "Nwkn9",
});

export function ensureChatPrefix(chatId) {
  const raw = String(chatId ?? "").trim();
  if (!raw) throw new Error("chatId cannot be empty");
  return raw.startsWith("c_") ? raw : `c_${raw}`;
}

export function stripChatPrefix(chatId) {
  return String(chatId ?? "").trim().replace(/^c_/, "");
}

export function ensureNotebookPrefix(notebookId) {
  const raw = String(notebookId ?? "").trim();
  if (!raw) throw new Error("notebookId cannot be empty");
  return raw.startsWith("notebooks/") ? raw : `notebooks/${raw}`;
}

export function stripNotebookPrefix(notebookId) {
  return String(notebookId ?? "").trim().replace(/^notebooks\//, "");
}

/**
 * Encode a single `batchexecute` form body (`f.req=...&at=...`).
 * @param {string} rpcId
 * @param {Array<any>} payloadArray
 * @param {string} atToken
 * @returns {string}
 */
export function buildBatchExecuteBody(rpcId, payloadArray, atToken) {
  const envelope = [[[rpcId, JSON.stringify(payloadArray), null, "generic"]]];
  const params = new URLSearchParams();
  params.set("f.req", JSON.stringify(envelope));
  if (atToken) {
    params.set("at", String(atToken));
  }
  return params.toString();
}

/**
 * Strip the anti-XSSI `)]}'` prefix and extract all `wrb.fr` payloads matching `rpcId`.
 * Returns the first non-null parsed payload (or `null` if none matched).
 *
 * @param {string} rawText
 * @param {string} rpcId
 * @returns {any}
 */
export function parseBatchExecuteResponse(rawText, rpcId) {
  if (!rawText || typeof rawText !== "string") {
    return null;
  }

  const cleaned = rawText.replace(/^\)\]\}'\s*/, "");
  const lines = cleaned.split(/\r?\n/);
  const matches = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || /^\d+$/.test(trimmed)) {
      continue;
    }
    let parsedLine;
    try {
      parsedLine = JSON.parse(trimmed);
    } catch {
      continue;
    }

    if (!Array.isArray(parsedLine)) {
      continue;
    }

    for (const entry of parsedLine) {
      if (Array.isArray(entry) && entry[0] === "wrb.fr" && entry[1] === rpcId) {
        const innerRaw = entry[2];
        if (typeof innerRaw === "string") {
          try {
            matches.push(JSON.parse(innerRaw));
          } catch {
            matches.push(innerRaw);
          }
        } else {
          matches.push(innerRaw ?? null);
        }
      }
    }
  }

  if (matches.length === 0) {
    return null;
  }

  // Prefer the first non-null match (some Boq responses emit an empty wrapper alongside data)
  return matches.find((m) => m !== null) ?? matches[0];
}

// ---------------------------------------------------------------------------
// RPC Payload Builders
// ---------------------------------------------------------------------------

/**
 * `MaZiqc`: List chats (page 1 default size 26, subsequent pages size 20 with cursor).
 */
export function buildListChatsPayload({ pageSize, cursor = null } = {}) {
  const effectiveSize = pageSize ?? (cursor ? 20 : 26);
  return [effectiveSize, cursor ?? null, [null, null, 1, null, null, null, null, null, null, 1]];
}

/**
 * `CNgdBe`: List notebooks (primary candidate variant `[2, [locale], 0, null, [2]]`).
 */
export function buildListNotebooksPayload({ locale = "en" } = {}) {
  return [2, [locale], 0, null, [2]];
}

/**
 * `oMH3Zd`: Create a blank organizational Notebook (no custom instructions, zero files).
 */
export function buildCreateNotebookPayload(title) {
  const cleanTitle = String(title ?? "").trim();
  if (!cleanTitle) {
    throw new Error("Notebook title cannot be empty");
  }
  return [
    [
      cleanTitle,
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
  ];
}

/**
 * Default 19-element notebook metadata tuple captured from `kHv0Vd`.
 */
function createDefaultRenameTuple(newTitle) {
  return [
    newTitle,
    "",
    "",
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
    ["📔", null, null, null, null, null, 1],
  ];
}

/**
 * `kHv0Vd`: Rename an existing Notebook while preserving cached metadata fields
 * when `rawNotebookMeta` is provided rather than overwriting them with defaults.
 *
 * @param {string} notebookId
 * @param {string} newTitle
 * @param {Array<any> | null} [rawNotebookMeta]
 */
export function buildRenameNotebookPayload(notebookId, newTitle, rawNotebookMeta = null) {
  const cleanTitle = String(newTitle ?? "").trim();
  if (!cleanTitle) {
    throw new Error("New notebook title cannot be empty");
  }

  let metaTuple;
  if (Array.isArray(rawNotebookMeta) && rawNotebookMeta.length > 0) {
    metaTuple = structuredClone(rawNotebookMeta);
    metaTuple[0] = cleanTitle;
  } else {
    metaTuple = createDefaultRenameTuple(cleanTitle);
  }

  return [ensureNotebookPrefix(notebookId), metaTuple];
}

/**
 * `MUAZcd`: Move/reassign a chat into a Notebook, or remove it back to Uncategorized
 * when `notebookId` is null/empty.
 */
export function buildMoveChatPayload(chatId, notebookId = null) {
  const prefixedChatId = ensureChatPrefix(chatId);
  const fieldMask = [["bot_id", "bot_project_metadata"]];

  if (!notebookId) {
    return [null, fieldMask, [prefixedChatId]];
  }

  return [
    null,
    fieldMask,
    [
      prefixedChatId,
      null,
      null,
      null,
      null,
      null,
      null,
      ensureNotebookPrefix(notebookId),
      null,
      null,
      null,
      null,
      null,
      [2],
    ],
  ];
}

/**
 * `Nwkn9`: Delete a Notebook (WARNING: permanently deletes all chats & sources inside it).
 */
export function buildDeleteNotebookPayload(notebookId) {
  return [ensureNotebookPrefix(notebookId)];
}
