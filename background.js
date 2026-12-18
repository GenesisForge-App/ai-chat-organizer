/**
 * Manifest V3 service worker for Universal AI Chat Organizer.
 * Stateless top-level listener: clicking the toolbar icon toggles the organizer
 * drawer on supported tabs without auto-opening on page visits.
 */

const TOGGLE_MESSAGE = { type: "AI_CHAT_ORGANIZER_TOGGLE" };

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;

  try {
    await chrome.tabs.sendMessage(tab.id, TOGGLE_MESSAGE);
  } catch {
    // Unsupported site or stale tab without an attached content script:
    // flash a brief neutral badge and ignore cleanly with zero unhandled rejections.
    try {
      await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: "#475569" });
      await chrome.action.setBadgeText({ tabId: tab.id, text: "—" });
      setTimeout(() => {
        chrome.action.setBadgeText({ tabId: tab.id, text: "" }).catch(() => {});
      }, 900);
    } catch {
      // Tab may have been closed; ignore.
    }
  }
});
