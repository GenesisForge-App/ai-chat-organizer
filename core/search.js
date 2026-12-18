/**
 * Lightweight client-side fuzzy/substring chat search and multi-select helper.
 */

/**
 * Compute a relevance score for `query` against `text`.
 * Returns 0 when there is no match.
 * @param {string} query
 * @param {string} text
 * @returns {number}
 */
export function fuzzyScore(query, text) {
  const q = String(query ?? "").trim().toLowerCase();
  const t = String(text ?? "").toLowerCase();

  if (!q) return 1;
  if (!t) return 0;

  // Fast path: direct substring match
  const exactIdx = t.indexOf(q);
  if (exactIdx !== -1) {
    let score = 100 - Math.min(exactIdx, 50);
    if (exactIdx === 0) score += 40;
    else if (/[\s/\-_]/.test(t[exactIdx - 1])) score += 20;
    return score;
  }

  // Subsequence fuzzy match
  let qi = 0;
  let score = 0;
  let consecutive = 0;

  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      consecutive += 1;
      score += 5 + consecutive * 4;
      if (ti === 0 || /[\s/\-_]/.test(t[ti - 1])) {
        score += 8;
      }
      qi += 1;
    } else {
      consecutive = 0;
    }
  }

  return qi === q.length ? score : 0;
}

/**
 * Filter and rank chats by fuzzy/substring match against title and folder path.
 * @param {Array<{ id: string, title: string, projectId: string | null }>} chats
 * @param {string} query
 * @param {{ projectNameById?: Map<string, string> }} [options]
 * @returns {Array<{ id: string, title: string, projectId: string | null }>}
 */
export function searchChats(chats, query, { projectNameById } = {}) {
  const trimmed = String(query ?? "").trim();
  if (!trimmed) {
    return [...chats];
  }

  const scored = [];
  for (const chat of chats) {
    const titleScore = fuzzyScore(trimmed, chat.title) * 2;
    const folderName = chat.projectId && projectNameById ? projectNameById.get(chat.projectId) ?? "" : "";
    const folderScore = folderName ? fuzzyScore(trimmed, folderName) : 0;
    const totalScore = Math.max(titleScore, folderScore);
    if (totalScore > 0) {
      scored.push({ chat, score: totalScore });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((entry) => entry.chat);
}

/**
 * Create a lightweight multi-select state container for chat IDs.
 */
export function createSelectionState() {
  const selected = new Set();

  return {
    has(id) {
      return selected.has(id);
    },
    toggle(id) {
      if (selected.has(id)) {
        selected.delete(id);
        return false;
      }
      selected.add(id);
      return true;
    },
    select(id) {
      selected.add(id);
    },
    deselect(id) {
      selected.delete(id);
    },
    selectMany(ids) {
      for (const id of ids) {
        selected.add(id);
      }
    },
    clear() {
      selected.clear();
    },
    count() {
      return selected.size;
    },
    toArray() {
      return Array.from(selected);
    },
  };
}
