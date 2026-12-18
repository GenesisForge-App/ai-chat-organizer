import { BaseAdapter } from "./baseAdapter.js";

const INITIAL_PROJECTS = [
  { id: "proj-1", name: "Work / Engineering / Frontend" },
  { id: "proj-2", name: "Work / Engineering / Backend" },
  { id: "proj-3", name: "Work / Product" },
  { id: "proj-4", name: "Workshop" },
  { id: "proj-5", name: "Personal / Finance / Taxes" },
  { id: "proj-6", name: "Personal / Health" },
  { id: "proj-7", name: "Research / AI / Agents" },
  { id: "proj-8", name: "Research / Papers" },
];

const CHAT_TITLES = [
  ["Shadow DOM CSS isolation patterns", "proj-1"],
  ["React 19 transition hooks migration", "proj-1"],
  ["Accessible drag-and-drop keyboard UX", "proj-1"],
  ["Web Components vs Lit benchmarks", "proj-1"],
  ["Tailwind v4 cascade layers notes", "proj-1"],
  ["PostgreSQL partial index tuning", "proj-2"],
  ["Idempotency keys for webhook retries", "proj-2"],
  ["gRPC streaming backpressure handling", "proj-2"],
  ["Zero-downtime schema migration checklist", "proj-2"],
  ["Rate limiter token bucket implementation", "proj-2"],
  ["Q4 roadmap prioritization matrix", "proj-3"],
  ["Onboarding funnel drop-off hypotheses", "proj-3"],
  ["Customer interview synthesis — Enterprise", "proj-3"],
  ["Pricing tier packaging brainstorm", "proj-3"],
  ["Woodworking workbench joinery plans", "proj-4"],
  ["3D printer PETG stringing calibration", "proj-4"],
  ["Soldering station fume extractor build", "proj-4"],
  ["Garage French cleat wall layout", "proj-4"],
  ["2026 quarterly estimated tax worksheet", "proj-5"],
  ["Home office deduction checklist", "proj-5"],
  ["Index fund rebalancing strategy", "proj-5"],
  ["RSU vesting tax withholding notes", "proj-5"],
  ["Half-marathon 12-week training block", "proj-6"],
  ["High-protein meal prep ideas", "proj-6"],
  ["Sleep hygiene and caffeine cutoff", "proj-6"],
  ["Shoulder mobility routine", "proj-6"],
  ["Tool-use evaluation harness design", "proj-7"],
  ["Multi-agent memory compaction strategies", "proj-7"],
  ["Browser automation selector stability", "proj-7"],
  ["Prompt injection defense-in-depth", "proj-7"],
  ["Structured output grammar constraints", "proj-7"],
  ["Attention sink paper summary", "proj-8"],
  ["Speculative decoding throughput math", "proj-8"],
  ["LoRA vs full fine-tuning tradeoffs", "proj-8"],
  ["Quick regex for ISO-8601 timestamps", null],
  ["Gift ideas for Mom's birthday", null],
  ["Weekend trip to Kyoto itinerary", null],
  ["Explain Raft consensus simply", null],
  ["Compare Mac mini vs Mac Studio specs", null],
  ["Sourdough hydration percentage calculator", null],
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockAdapter extends BaseAdapter {
  /**
   * @param {object} [options]
   * @param {number} [options.minDelayMs]
   * @param {number} [options.maxDelayMs]
   * @param {object} [options.capabilities]
   */
  constructor({ minDelayMs = 80, maxDelayMs = 200, capabilities = {} } = {}) {
    super({
      id: "mock",
      name: "Mock Platform",
      capabilities,
    });
    this.minDelayMs = minDelayMs;
    this.maxDelayMs = maxDelayMs;
    this._nextProjectId = INITIAL_PROJECTS.length + 1;
    this._projects = INITIAL_PROJECTS.map((p) => ({ ...p }));
    const now = Date.now();
    this._chats = CHAT_TITLES.map(([title, projectId], index) => ({
      id: `chat-${index + 1}`,
      title,
      projectId,
      updatedAt: new Date(now - index * 3600_000 * 5).toISOString(),
      url: `#chat-${index + 1}`,
    }));
  }

  async _delay() {
    if (this.maxDelayMs <= 0) return;
    const span = Math.max(0, this.maxDelayMs - this.minDelayMs);
    const ms = this.minDelayMs + Math.floor(Math.random() * (span + 1));
    await sleep(ms);
  }

  async listProjects() {
    await this._delay();
    return this._projects.map((p) => ({ ...p }));
  }

  async listChats() {
    await this._delay();
    return this._chats.map((c) => ({ ...c }));
  }

  async createProject(name) {
    await this._delay();
    const trimmed = String(name ?? "").trim();
    if (!trimmed) {
      throw new Error("Project name cannot be empty");
    }
    const existing = this._projects.find((p) => p.name === trimmed);
    if (existing) {
      return { ...existing };
    }
    const project = {
      id: `proj-${this._nextProjectId++}`,
      name: trimmed,
    };
    this._projects.push(project);
    return { ...project };
  }

  async renameProject(projectId, newName) {
    await this._delay();
    const project = this._projects.find((p) => p.id === projectId);
    if (!project) {
      throw new Error(`Project not found: ${projectId}`);
    }
    const trimmed = String(newName ?? "").trim();
    if (!trimmed) {
      throw new Error("New project name cannot be empty");
    }
    project.name = trimmed;
    return { ...project };
  }

  async deleteProject(projectId) {
    await this._delay();
    const index = this._projects.findIndex((p) => p.id === projectId);
    if (index === -1) {
      throw new Error(`Project not found: ${projectId}`);
    }
    this._projects.splice(index, 1);

    if (this.capabilities.deleteDeletesChats) {
      this._chats = this._chats.filter((c) => c.projectId !== projectId);
    } else {
      for (const chat of this._chats) {
        if (chat.projectId === projectId) {
          chat.projectId = null;
        }
      }
    }
  }

  async moveChat(chatId, projectId) {
    await this._delay();
    const chat = this._chats.find((c) => c.id === chatId);
    if (!chat) {
      throw new Error(`Chat not found: ${chatId}`);
    }
    if (projectId !== null && !this._projects.some((p) => p.id === projectId)) {
      throw new Error(`Target project not found: ${projectId}`);
    }
    chat.projectId = projectId;
    chat.updatedAt = new Date().toISOString();
    return { id: chat.id, projectId: chat.projectId };
  }
}
