# Gemini Sign-Off Checklist & Multi-Platform Roadmap

For Gemini, the extension is in a **working beta state—very close to done, just not formally signed off yet.** You have all six RPC payloads captured, the adapter and safe-delete flow built, 12/12 unit tests passing, and the extension running in Chrome.

---

## 1. The 5-Minute Sign-Off Checklist Before Calling Gemini "Done"

Before moving on, verify these five items on throwaway `[TEST-EXT]` items so you don't carry a quiet bug into the shared core code:

- [ ] **Disable-and-refresh persistence test:** Create `[TEST-EXT] Root / SubA`, move a throwaway chat into it, **toggle the extension off** in `chrome://extensions`, and refresh Gemini. Confirm the native flat Notebook `[TEST-EXT] Root / SubA` still appears with that chat inside.
- [ ] **Pagination and "Syncing" duration:** Confirm the list loads past **26** chats (`MaZiqc` page 1 size) without spinning all the way to the 50-page guard. If it just feels slow because of sequential calls, consider caching the last-synced list locally later (see below).
- [ ] **Rename check (`kHv0Vd`):** Rename `[TEST-EXT] Root / SubA` to `[TEST-EXT] Root / SubB` and verify the title updates cleanly without errors or lost fields (checking the 15-element `CNgdBe` vs. 19-element `kHv0Vd` tuple assumption).
- [ ] **Safe-delete evacuation test:** Delete `[TEST-EXT] Root / SubB` using *"Move chats to Uncategorized first, then delete Notebook"* and confirm the throwaway chat survives in your main list. Remember that Notebooks sync two ways with **Gemini Notebook** (formerly NotebookLM), where deleting a Notebook removes its sources too.
- [ ] **Reference snapshot saved:** Run the documentation prompt in Antigravity if you haven't already, so `docs/reference-gemini-implementation.md` captures the working code and protocol notes cleanly.

*(You can clean up all `[TEST-EXT]` items right after that pass.)*

---

## 2. Recommended Order for What to Do Next

Reusing the **Claude Code + `chrome-devtools-mcp`** workflow you just set up will make the remaining three platforms much faster than Gemini was, because you won't lose time debugging console-injected `fetch`/`XHR` hooks.

### Next — ChatGPT (`chatgpt.com`)
* Best platform to tackle second.
* There is no official public API for organizing Projects programmatically, so you'll discover the internal web endpoints the same way as Gemini, and Projects remain flat (one level deep).
* Keep two ChatGPT rules in mind when building `chatgptAdapter.js`:
  * Leave custom instructions and files empty on folder-only Projects (moving a chat in applies them).
  * Expect older custom-GPT conversations to reject being moved into a Project (OpenAI scheduled custom GPT retirement for December 11, 2026).

### Third — Grok (`grok.com`)
* Scope the adapter to `grok.com` (not `x.com/i/grok`), where Projects live in the sidebar with drag-and-drop and menu **Add to Project** support.
* Like ChatGPT, keep organizational Projects blank of instructions and files so moving chats in doesn't alter responses.

### Last — Claude (`claude.ai`)
* Save Claude until your bulk-move queue and confirmation modals are battle-tested on the other three.
* Moving existing chats into private Projects entered **beta on December 14, 2026** (Pro, Max, and Ultra plans, rolling out to accounts with the new Projects experience), cannot be undone, and shifts each moved chat into that Project's separate search pool.

### Final Polish & Cross-Browser Pass (Once All 4 Adapters Work)
* **Instant startup caching:** Add stale-while-revalidate caching in `chrome.storage.local` so your drawer renders the last known chat list instantly on reload while syncing in the background (which directly fixes that slow `"Syncing"` experience).
* **Safari support:** Swap `chrome.*` calls to `globalThis.browser ?? globalThis.chrome`, add a small `esbuild` bundle step, and wrap the folder with `xcrun safari-web-extension-converter`.