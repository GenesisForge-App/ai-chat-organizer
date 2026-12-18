# Gemini batchexecute `f.req` capture (2026-12-17)

Captured on `https://gemini.google.com/app` (build `boq_gemini-web-uiserver_20261216.15_p0`) by hooking `fetch` in the page and recording only the `f.req` form field. No `at` token, cookies, headers or response bodies were stored. Pagination cursors are redacted as `<CURSOR>`. Only `[TEST-EXT]` items were touched. All were deleted afterwards.

Envelope for every call: `f.req = [[[RPC_ID, "<JSON-string of args>", null, "generic"]]]`. The args shown below are the decoded inner JSON string.

| RPC | Action | Inner args |
|---|---|---|
| `MaZiqc` | List chats, page 1 (on load) | `[26,null,[null,null,1,null,null,null,null,null,null,1]]` |
| `MaZiqc` | List chats, page 2+ (sidebar scrolled to the bottom) | `[20,"<CURSOR>",[null,null,1,null,null,null,null,null,null,1]]` (cursor = opaque token from the previous response; page size 20) |
| `MaZiqc` | Refresh seen after a delete | `[1,"<CURSOR>", ...]` (same shape, page size 1) |
| `CNgdBe` | List notebooks | `[2,["en"],0]`, `[1,["en"],0]`, `[2,["en"],0,null,[2]]` (all seen on load; the last also after a delete) |
| `oMH3Zd` | Create notebook (`[TEST-EXT] B`) | `[["[TEST-EXT] B","",null,null,null,null,null,null,0,null,1,null,null,null,null,null,[2,null,null,null,1]]]` |
| `kHv0Vd` | Rename notebook | `["notebooks/<NOTEBOOK_UUID>",["<NEW_TITLE>","","",null,null,null,null,null,0,0,1,null,[null,null,0,1,0],null,null,0,[2,null,null,null,1],null,["📔",null,null,null,null,null,1]]]` |
| `MUAZcd` | Move chat into notebook (also used to reassign to another notebook) | `[null,[["bot_id","bot_project_metadata"]],["c_<CHAT_ID>",null,null,null,null,null,null,"notebooks/<NOTEBOOK_UUID>",null,null,null,null,null,[2]]]` |
| `MUAZcd` | Remove chat from notebook (back to Uncategorized) | `[null,[["bot_id","bot_project_metadata"]],["c_<CHAT_ID>"]]` |
| `Nwkn9` | Delete notebook | `["notebooks/<NOTEBOOK_UUID>"]` |

Related calls seen:
- `GzXR5e`, delete chat: `["c_<CHAT_ID>"]`.
- `qWymEb`, seen alongside the chat delete: `["c_<CHAT_ID>",[1,null,0,1]]`.

## Notes

- Assigning to A and reassigning to B use the same `MUAZcd` shape. Only the `notebooks/<uuid>` slot (index 7 of the third element) changes. Removal is the same RPC with only the chat id.
- Chat ids are prefixed `c_`. Notebook ids are prefixed `notebooks/`.
- The `kHv0Vd` args send the full notebook object, not just the title. Title is element 0 of the second element. The other fields are the defaults shown above, so they probably need to be read from the notebook first when renaming a real one.
- The chat-delete RPC (`GzXR5e`) was captured but was not on the required list.
- Mishap: the first rename sent `"[TEST-EXT] A[TEST-EXT] A Renamed"` because select-all did not work. It was a throwaway notebook and was renamed correctly afterwards. That second rename was not recorded. Its shape is the same as the first.

## Result

All 6 RPCs were captured: `MaZiqc` (page 1 and page 2), `CNgdBe`, `oMH3Zd`, `kHv0Vd`, `MUAZcd` (assign, reassign, remove), `Nwkn9`.

Cleanup: `[TEST-EXT] A Renamed`, `[TEST-EXT] B` and the `[TEST-EXT] ping` chat (auto-titled "Simple Ping Pong") are deleted. The sidebar no longer lists them.
