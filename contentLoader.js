(() => {
  if (window.__AI_CHAT_ORGANIZER_LOADED__) {
    return;
  }
  window.__AI_CHAT_ORGANIZER_LOADED__ = true;

  const bootstrapUrl = chrome.runtime.getURL("core/bootstrap.js");
  import(bootstrapUrl).catch((err) => {
    console.error("[AI Chat Organizer] Failed to load bootstrap module:", err);
  });
})();
