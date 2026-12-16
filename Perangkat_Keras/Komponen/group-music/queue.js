/** Queue per grup; setiap item menyimpan URL audio hasil resolver REST API play.js. */
export function createQueue() {
  const items = [];
  let current = null;

  return {
    add(track, requester) {
      const data = typeof track === "string" ? { title: track } : (track || {});
      const cleanTitle = String(data.title || "").trim().slice(0, 180);
      if (!cleanTitle) throw new Error("Judul lagu wajib diisi.");
      if (data.audioUrl && typeof data.audioUrl !== "string") throw new Error("URL audio tidak valid.");
      if (items.length >= 30) throw new Error("Antrean penuh (maksimal 30 lagu).");
      const item = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        title: cleanTitle,
        sourceUrl: data.sourceUrl || null,
        audioUrl: data.audioUrl || null,
        requester: String(requester || "unknown"),
        requestedAt: new Date().toISOString()
      };
      items.push(item);
      return item;
    },
    list() { return { current, items: [...items] }; },
    shift() { current = items.shift() || null; return current; },
    /** Restore a failed/interrupted track to the front without losing later requests. */
    restoreFront(track) {
      if (!track) return false;
      const exists = items.some(item => item.id && item.id === track.id);
      if (!exists) items.unshift(track);
      current = null;
      return true;
    },
    setCurrent(item) { current = item || null; return current; },
    clear() { const removed = items.length; items.length = 0; current = null; return removed; },
    clearPending() { const removed = items.length; items.length = 0; return removed; },
    removeAt(index) {
      if (!Number.isInteger(index) || index < 0 || index >= items.length) return null;
      return items.splice(index, 1)[0] || null;
    },
    get size() { return items.length; }
  };
}
