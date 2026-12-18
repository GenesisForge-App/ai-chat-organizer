/**
 * MAIN-world bridge for Gemini (`https://gemini.google.com/*`).
 * Exposes `WIZ_global_data` tokens (`SNlM0e`, `FdrFJe`, `cfb2h`) to the
 * isolated-world content script via namespaced `window.postMessage`.
 */
(() => {
  if (window.__AI_CHAT_ORGANIZER_GEMINI_BRIDGE__) {
    return;
  }
  window.__AI_CHAT_ORGANIZER_GEMINI_BRIDGE__ = true;

  const REQUEST_TYPE = "AI_CHAT_ORGANIZER_GEMINI_TOKENS_REQ";
  const RESPONSE_TYPE = "AI_CHAT_ORGANIZER_GEMINI_TOKENS_RES";

  function readWizTokens() {
    const wiz = window.WIZ_global_data ?? {};
    return {
      at: wiz.SNlM0e ?? null,
      fSid: wiz.FdrFJe ?? null,
      bl: wiz.cfb2h ?? null,
      hl: document.documentElement?.lang || "en",
    };
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.type !== REQUEST_TYPE) return;

    window.postMessage(
      {
        type: RESPONSE_TYPE,
        requestId: data.requestId,
        tokens: readWizTokens(),
      },
      window.location.origin
    );
  });
})();
