import test from "node:test";
import assert from "node:assert/strict";
import { createQueue } from "../Perangkat_Keras/Komponen/group-music/queue.js";
import { getGroupSession, deleteGroupSession } from "../Perangkat_Keras/Komponen/group-music/manager.js";
import { inspectGroupCallTransport, startGroupAudio, waitForGroupAudioEnd } from "../Perangkat_Keras/Komponen/group-music/call-engine.js";
import { downloadAudioSource } from "../Perangkat_Keras/Komponen/group-music/audio-source.js";

test("queue adds, lists, removes and clears items", () => {
  const q = createQueue();
  q.add("Lagu A", "user-a");
  q.add("Lagu B", "user-b");
  assert.equal(q.size, 2);
  assert.equal(q.removeAt(0).title, "Lagu A");
  assert.equal(q.clear(), 1);
  assert.equal(q.size, 0);
});

test("queue rejects blank titles and caps at 30 items", () => {
  const q = createQueue();
  assert.throws(() => q.add("  "), /Judul lagu/);
  for (let i = 0; i < 30; i++) q.add(`Track ${i}`, "user");
  assert.throws(() => q.add("Track 31", "user"), /Antrean penuh/);
});

test("clearing pending tracks does not clear the currently playing track", () => {
  const q = createQueue();
  q.add({ title: "Now", audioUrl: "https://audio.test/now.mp3" }, "user");
  q.add({ title: "Next", audioUrl: "https://audio.test/next.mp3" }, "user");
  const current = q.shift();
  q.setCurrent(current);
  assert.equal(q.clearPending(), 1);
  assert.equal(q.list().current.title, "Now");
  assert.equal(q.size, 0);
});

test("sessions are isolated per group", () => {
  const a = getGroupSession("111@g.us");
  const b = getGroupSession("222@g.us");
  a.queue.add("Lagu A", "user");
  assert.equal(a.queue.size, 1);
  assert.equal(b.queue.size, 0);
  deleteGroupSession("111@g.us");
  deleteGroupSession("222@g.us");
});

test("uninitialized transport is reported without opening another session", async () => {
  const status = inspectGroupCallTransport({});
  assert.equal(status.available, false);
  assert.match(status.message, /socket utama/);
  await assert.rejects(() => startGroupAudio({}, "111@g.us", "/tmp/audio.mp3"), /Socket WhatsApp utama belum siap/);
});

test("audio downloader rejects non-http URLs before making a request", async () => {
  await assert.rejects(() => downloadAudioSource("file:///etc/passwd"), /Protokol URL audio tidak didukung/);
});


test("Group Call completion can be observed through an ended event", async () => {
  const listeners = new Map();
  const fakeCall = {
    once(event, callback) { listeners.set(event, callback); },
    off(event) { listeners.delete(event); }
  };
  const finished = waitForGroupAudioEnd(fakeCall);
  listeners.get("ended")?.("complete");
  assert.equal(await finished, "complete");
});
