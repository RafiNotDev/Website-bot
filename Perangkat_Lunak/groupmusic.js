import yts from "yt-search";
import { getGroupSession } from "../Perangkat_Keras/Komponen/group-music/manager.js";
import {
  inspectGroupCallTransport,
  startGroupAudio,
  waitForGroupAudioEnd,
  skipGroupAudio,
  leaveGroupAudio
} from "../Perangkat_Keras/Komponen/group-music/call-engine.js";
import { downloadAudioSource } from "../Perangkat_Keras/Komponen/group-music/audio-source.js";

const REST_ENDPOINT = "https://api-cloud.my.id/downloader/play";

async function resolveTrack(query) {
  const input = String(query || "").trim();
  if (!input) throw new Error("Masukkan judul lagu atau link YouTube.");

  let videoUrl = input;
  let fallbackTitle = input;
  if (!/youtube\.com|youtu\.be/i.test(input)) {
    const search = await yts(input);
    const video = search?.videos?.[0];
    if (!video?.url) throw new Error("Lagu tidak ditemukan di YouTube.");
    videoUrl = video.url;
    fallbackTitle = video.title || input;
  }

  const endpoint = new URL(REST_ENDPOINT);
  endpoint.searchParams.set("query", videoUrl);
  const response = await fetch(endpoint, {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error(`REST API musik gagal (HTTP ${response.status}).`);

  const payload = await response.json();
  const result = payload?.result;
  if (!result?.download) throw new Error("REST API tidak mengembalikan URL audio.");

  return {
    title: String(result.title || fallbackTitle).slice(0, 180),
    sourceUrl: videoUrl,
    audioUrl: result.download
  };
}

async function runPlayback(conn, session) {
  if (session.playbackPromise) return session.playbackPromise;

  // This worker runs outside the message handler. VoIP attaches to the same
  // authenticated socket and any initialization error is contained here.
  session.stopRequested = false;
  session.lastError = null;
  session.playbackPromise = (async () => {
    while (!session.stopRequested && session.queue.size > 0) {
      const track = session.queue.shift();
      if (!track) break;
      session.queue.setCurrent(track);
      let downloaded;

      try {
        session.state = "downloading";
        downloaded = await downloadAudioSource(track.audioUrl);
        if (session.stopRequested) break;

        session.state = "initializing-voip";
        const { call } = await startGroupAudio(conn, session.groupJid, downloaded.filePath);
        session.activeCall = call;
        session.state = "playing";
        await waitForGroupAudioEnd(call);
      } catch (error) {
        session.lastError = error?.message || String(error);
        session.state = "error";
        // Kesalahan kompatibilitas/transport tidak diulang untuk setiap lagu.
        break;
      } finally {
        session.activeCall = null;
        session.queue.setCurrent(null);
        if (downloaded?.cleanup) await downloaded.cleanup().catch(() => {});
      }
    }
  })().finally(() => {
    session.activeCall = null;
    session.queue.setCurrent(null);
    session.playbackPromise = null;
    if (session.stopRequested) session.state = "idle";
    else if (session.state !== "error") session.state = "idle";
  });

  // Sengaja tidak di-await oleh handler; proses berjalan di background.
  session.playbackPromise.catch(error => {
    session.lastError = error?.message || String(error);
    session.state = "error";
  });
  return session.playbackPromise;
}

const handler = async (m, { conn, text = "", usedPrefix = ".", command = "gmusic" }) => {
  if (!m.isGroup || !String(m.chat || "").endsWith("@g.us")) {
    return m.reply("Fitur Group Music hanya dapat digunakan di dalam grup WhatsApp.");
  }

  const [subcommand = "status", ...rest] = String(text).trim().split(/\s+/);
  const session = getGroupSession(m.chat);
  const transport = inspectGroupCallTransport(conn);
  const argText = rest.join(" ").trim();

  if (/^(status|info)$/i.test(subcommand)) {
    const queue = session.queue.list();
    return m.reply(
      `*RAFIBOT GROUP MUSIC*\n\n` +
      `Status: ${session.state}\n` +
      `Group Call adapter: ${transport.available ? "siap" : transport.initializing ? "sedang diinisialisasi" : "belum diinisialisasi"}\n` +
      `Antrean: ${queue.items.length}/30\n` +
      `Sedang diputar: ${queue.current?.title || "-"}\n` +
      (session.lastError ? `Error terakhir: ${session.lastError}\n` : "") +
      `\n${transport.message}\n` +
      `Sumber audio: REST API yang sama dengan Perangkat_Lunak/play.js.\n` +
      `Gunakan ${usedPrefix + command} help untuk daftar perintah.`
    );
  }

  if (/^(help|menu)$/i.test(subcommand)) {
    return m.reply(
      `*GROUP MUSIC — PERINTAH*\n\n` +
      `• ${usedPrefix + command} add <judul/link YouTube> — tambah lagu\n` +
      `• ${usedPrefix + command} play <judul> — cari lagu, bot call grup, lalu putar\n` +
      `• ${usedPrefix + command} play — mulai putar antrean ke Group Call\n` +
      `• ${usedPrefix + command} queue — lihat antrean\n` +
      `• ${usedPrefix + command} skip — lewati lagu\n` +
      `• ${usedPrefix + command} stop — hentikan pemutaran (jika didukung sesi)\n` +
      `• ${usedPrefix + command} remove <nomor> — hapus antrean\n` +
      `• ${usedPrefix + command} clear — kosongkan antrean berikutnya\n` +
      `• ${usedPrefix + command} status — cek status pemutaran\n\n` +
      `Group Call memakai mesin VoIP dari GitHub #rafibaileys pada socket utama. Inisialisasi berjalan di latar belakang agar handler pesan tetap responsif.`
    );
  }

  if (/^(add|request)$/i.test(subcommand)) {
    if (!argText) return m.reply(`Contoh: ${usedPrefix + command} add chase atlantic`);
    await m.reply("Permintaan diterima. Pencarian lagu berjalan di latar belakang agar fitur bot lain tetap merespons...");
    setImmediate(() => {
      resolveTrack(argText).then(track => {
        const item = session.queue.add(track, m.sender);
        return m.reply(
          `Lagu ditambahkan ke antrean.\n` +
          `Judul: ${item.title}\n` +
          `Nomor antrean: ${session.queue.size}\n` +
          `Sumber: REST API play.js\n\n` +
          `Ketik ${usedPrefix + command} play untuk mulai memutar di Group Call.`
        );
      }).catch(error => m.reply(`Gagal menambahkan lagu: ${error.message}`)).catch(console.error);
    });
    return;
  }

  if (/^(play|start)$/i.test(subcommand)) {
    if (session.playbackPromise) return m.reply("Group Music sedang berjalan atau sedang menyiapkan lagu.");
    // Mode praktis: .gmusic play <judul> langsung mencari lagu, memasukkannya
    // ke antrean, lalu memulai panggilan grup dan audio tanpa perintah add terpisah.
    if (argText) {
      await m.reply("Permintaan diterima. Lagu sedang dicari di latar belakang; pesan bot lain tetap bisa diproses.");
      setImmediate(() => {
        resolveTrack(argText).then(track => {
          const item = session.queue.add(track, m.sender);
          runPlayback(conn, session).then(() => {
            if (session.state === "error" && session.lastError) {
              return m.reply(`Group Call gagal dimulai: ${session.lastError}\nKetik ${usedPrefix + command} status untuk detail.`);
            }
          }).catch(error => console.error("[GROUP MUSIC]", error));
          return m.reply(`Lagu ditemukan: *${item.title}*\nMenyiapkan Group Call. Gunakan ${usedPrefix + command} status untuk melihat status.`);
        }).catch(error => m.reply(`Gagal menyiapkan lagu: ${error.message}`)).catch(console.error);
      });
      return;
    }

    if (!session.queue.size) return m.reply(`Antrean kosong. Gunakan ${usedPrefix + command} play <judul lagu>.`);
    runPlayback(conn, session).then(() => {
      if (session.state === "error" && session.lastError) {
        return m.reply(`Group Call gagal dimulai: ${session.lastError}\nKetik ${usedPrefix + command} status untuk detail.`);
      }
    }).catch(error => console.error("[GROUP MUSIC]", error));
    return m.reply("Menyiapkan audio dan memulai Group Call melalui socket utama. Cek .gmusic status untuk hasilnya.");
  }

  if (/^skip$/i.test(subcommand)) {
    try {
      await skipGroupAudio(session);
      return m.reply("Perintah skip dikirim ke sesi Group Call.");
    } catch (error) {
      return m.reply(error.message);
    }
  }

  if (/^(stop|leave)$/i.test(subcommand)) {
    if (!session.playbackPromise) return m.reply("Tidak ada pemutaran Group Music yang sedang berjalan.");
    try {
      session.stopRequested = true;
      await leaveGroupAudio(session);
      return m.reply("Perintah berhenti dikirim. Antrean berikutnya tidak akan diputar.");
    } catch (error) {
      session.stopRequested = false;
      return m.reply(error.message);
    }
  }

  if (/^queue$/i.test(subcommand)) {
    const { current, items } = session.queue.list();
    if (!current && !items.length) return m.reply("Antrean Group Music masih kosong.");
    const lines = items.map((item, index) => `${index + 1}. ${item.title}`);
    return m.reply(
      `*ANTREAN GROUP MUSIC*\n` +
      (current ? `Sedang diputar: ${current.title}\n` : "Belum ada lagu yang diputar.\n") +
      (lines.length ? `\n${lines.join("\n")}` : "\nTidak ada permintaan berikutnya.")
    );
  }

  if (/^remove$/i.test(subcommand)) {
    const index = Number.parseInt(argText, 10) - 1;
    if (!Number.isInteger(index) || index < 0) return m.reply(`Contoh: ${usedPrefix + command} remove 2`);
    const removed = session.queue.removeAt(index);
    return m.reply(removed ? `Permintaan "${removed.title}" dihapus.` : "Nomor antrean tidak ditemukan.");
  }

  if (/^(clear|empty)$/i.test(subcommand)) {
    const count = session.queue.clearPending();
    if (!session.playbackPromise) session.state = "idle";
    return m.reply(`Antrean berikutnya dikosongkan. ${count} permintaan dihapus. Lagu yang sedang berjalan tidak dihentikan.`);
  }

  return m.reply(`Subperintah tidak dikenal. Gunakan ${usedPrefix + command} help.`);
};

handler.help = ["gmusic"];
handler.tags = ["group"];
handler.command = /^gmusic$/i;
handler.group = true;

export default handler;
