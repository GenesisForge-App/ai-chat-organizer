/**
 * Platform-agnostic delimiter folder tree engine.
 * Encodes nested folder hierarchies strictly in native Project/Notebook names
 * using the delimiter " / " (space-slash-space).
 */

export const DELIMITER = " / ";

/**
 * Sanitize a single user-entered folder segment by replacing raw "/" with " - ",
 * collapsing redundant whitespace, and trimming.
 * @param {string} input
 * @returns {string}
 */
export function sanitizeSegment(input) {
  return String(input ?? "")
    .replace(/\//g, " - ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Split a native Project/Notebook name into path segments using " / ".
 * @param {string} fullName
 * @returns {string[]}
 */
export function splitPath(fullName) {
  if (!fullName || typeof fullName !== "string") {
    return [];
  }
  return fullName
    .split(DELIMITER)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

/**
 * Join path segments into a native Project/Notebook name using " / ".
 * @param {string[]} segments
 * @param {{ sanitize?: boolean }} [options]
 * @returns {string}
 */
export function joinPath(segments, { sanitize = false } = {}) {
  const cleaned = segments
    .map((seg) => (sanitize ? sanitizeSegment(seg) : String(seg ?? "").trim()))
    .filter((seg) => seg.length > 0);
  return cleaned.join(DELIMITER);
}

/**
 * Build a recursive folder tree from flat native projects and chats.
 * Automatically detects virtual parent nodes (intermediate segments with no
 * backing native project).
 *
 * @param {Array<{ id: string, name: string }>} projects
 * @param {Array<{ id: string, title: string, projectId: string | null }>} [chats]
 * @returns {{
 *   roots: Array<object>,
 *   uncategorized: Array<object>,
 *   nodesByPath: Map<string, object>,
 *   nodesByProjectId: Map<string, object>,
 * }}
 */
export function buildTree(projects, chats = []) {
  const nodesByPath = new Map();
  const nodesByProjectId = new Map();
  const roots = [];

  const getOrCreateNode = (segments, depth) => {
    const path = segments.slice(0, depth + 1).join(DELIMITER);
    let node = nodesByPath.get(path);
    if (!node) {
      node = {
        name: segments[depth],
        path,
        projectId: null,
        isVirtual: true,
        children: [],
        chats: [],
        totalChatCount: 0,
      };
      nodesByPath.set(path, node);
      if (depth === 0) {
        roots.push(node);
      } else {
        const parentPath = segments.slice(0, depth).join(DELIMITER);
        const parent = nodesByPath.get(parentPath);
        if (parent) {
          parent.children.push(node);
        }
      }
    }
    return node;
  };

  for (const project of projects) {
    const segments = splitPath(project.name);
    if (segments.length === 0) continue;

    let current = null;
    for (let i = 0; i < segments.length; i++) {
      current = getOrCreateNode(segments, i);
    }

    if (current) {
      current.projectId = project.id;
      current.isVirtual = false;
      nodesByProjectId.set(project.id, current);
    }
  }

  const uncategorized = [];
  for (const chat of chats) {
    if (chat.projectId && nodesByProjectId.has(chat.projectId)) {
      nodesByProjectId.get(chat.projectId).chats.push(chat);
    } else {
      uncategorized.push(chat);
    }
  }

  const finalizeNode = (node) => {
    node.children.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    let total = node.chats.length;
    for (const child of node.children) {
      total += finalizeNode(child);
    }
    node.totalChatCount = total;
    return total;
  };

  roots.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
  for (const root of roots) {
    finalizeNode(root);
  }

  return {
    roots,
    uncategorized,
    nodesByPath,
    nodesByProjectId,
  };
}

/**
 * Plan the exact list of native project renames required to rename a folder
 * branch from `oldPath` to `newPath`.
 *
 * Guarantees sibling prefix safety: renaming "Work" will match "Work" and
 * "Work / Q4", but will NEVER match "Workshop" or "Work2".
 *
 * @param {Array<{ id: string, name: string }>} projects
 * @param {string} oldPath
 * @param {string} newPath
 * @returns {Array<{ projectId: string, oldName: string, newName: string }>}
 */
export function planBranchRename(projects, oldPath, newPath) {
  const normalizedOld = joinPath(splitPath(oldPath));
  const normalizedNew = joinPath(splitPath(newPath));

  if (!normalizedOld || !normalizedNew || normalizedOld === normalizedNew) {
    return [];
  }

  const prefix = normalizedOld + DELIMITER;
  const plan = [];

  for (const project of projects) {
    const normalizedName = joinPath(splitPath(project.name));
    if (normalizedName === normalizedOld) {
      plan.push({
        projectId: project.id,
        oldName: project.name,
        newName: normalizedNew,
      });
    } else if (normalizedName.startsWith(prefix)) {
      const suffix = normalizedName.slice(prefix.length);
      plan.push({
        projectId: project.id,
        oldName: project.name,
        newName: `${normalizedNew}${DELIMITER}${suffix}`,
      });
    }
  }

  // Sort shallowest paths first
  plan.sort((a, b) => splitPath(a.oldName).length - splitPath(b.oldName).length);
  return plan;
}
