import { createQueue } from "./queue.js";

const sessions = new Map();

export function getGroupSession(groupJid) {
  if (typeof groupJid !== "string" || !groupJid.endsWith("@g.us")) {
    throw new TypeError("Group Music hanya dapat digunakan di grup WhatsApp.");
  }
  if (!sessions.has(groupJid)) {
    sessions.set(groupJid, {
      groupJid,
      state: "idle",
      queue: createQueue(),
      createdAt: new Date().toISOString(),
      lastError: null,
      callLink: null,
      activeCall: null,
      playbackPromise: null,
      stopRequested: false,
      abortController: null
    });
  }
  return sessions.get(groupJid);
}

export function getAllGroupSessions() {
  return [...sessions.values()];
}

export function deleteGroupSession(groupJid) {
  return sessions.delete(groupJid);
}
