/**
 * Abstract adapter contract for AI chat platforms.
 * All UI, tree, search, and action queue modules interact strictly through this interface.
 */

export const DEFAULT_CAPABILITIES = Object.freeze({
  moveIsOneWay: false,
  deleteDeletesChats: false,
  supportsCreateProject: true,
  supportsRenameProject: true,
  supportsDeleteProject: true,
  folderTerm: "Folder",
  retainedAssetsWarning: "any attached files or custom instructions inside it will still be deleted",
});

export class BaseAdapter {
  /**
   * @param {object} [options]
   * @param {string} [options.id]
   * @param {string} [options.name]
   * @param {Partial<typeof DEFAULT_CAPABILITIES>} [options.capabilities]
   */
  constructor({ id = "base", name = "Base Adapter", capabilities = {} } = {}) {
    this.id = id;
    this.name = name;
    this.capabilities = { ...DEFAULT_CAPABILITIES, ...capabilities };
  }

  /**
   * Return all native Projects / Notebooks.
   * @returns {Promise<Array<{ id: string, name: string }>>}
   */
  async listProjects() {
    throw new Error(`${this.constructor.name}.listProjects() is not implemented`);
  }

  /**
   * Return all chats/conversations.
   * @returns {Promise<Array<{ id: string, title: string, projectId: string | null, updatedAt?: string, url?: string }>>}
   */
  async listChats() {
    throw new Error(`${this.constructor.name}.listChats() is not implemented`);
  }

  /**
   * Create a new native Project / Notebook.
   * @param {string} name
   * @returns {Promise<{ id: string, name: string }>}
   */
  async createProject(name) {
    throw new Error(`${this.constructor.name}.createProject(${name}) is not implemented`);
  }

  /**
   * Rename an existing native Project / Notebook.
   * @param {string} projectId
   * @param {string} newName
   * @returns {Promise<{ id: string, name: string }>}
   */
  async renameProject(projectId, newName) {
    throw new Error(`${this.constructor.name}.renameProject(${projectId}, ${newName}) is not implemented`);
  }

  /**
   * Delete an existing native Project / Notebook.
   * @param {string} projectId
   * @returns {Promise<void>}
   */
  async deleteProject(projectId) {
    throw new Error(`${this.constructor.name}.deleteProject(${projectId}) is not implemented`);
  }

  /**
   * Move a chat into a target Project / Notebook (or null for uncategorized if supported).
   * @param {string} chatId
   * @param {string | null} projectId
   * @returns {Promise<{ id: string, projectId: string | null }>}
   */
  async moveChat(chatId, projectId) {
    throw new Error(`${this.constructor.name}.moveChat(${chatId}, ${projectId}) is not implemented`);
  }
}
