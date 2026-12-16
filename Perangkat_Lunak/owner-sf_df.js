import fs from "fs";
import path from "path";

const BASE_DIR = path.resolve("./");

function getSafePath(input) {
  const target = path.resolve(BASE_DIR, input);

  if (
    target === BASE_DIR ||
    !target.startsWith(BASE_DIR + path.sep)
  ) {
    throw new Error("Akses di luar folder project ditolak!");
  }

  if (path.extname(target).toLowerCase() !== ".js") {
    throw new Error("Hanya file JavaScript (.js) yang diizinkan!");
  }

  return target;
}

let handler = async (m, {
  text,
  usedPrefix,
  command
}) => {
  const cmd = String(command).toLowerCase();

  const isSave = [
    "sf",
    "savefile",
    "simpanfile"
  ].includes(cmd);

  const isDelete = [
    "df",
    "deletefile",
    "hapusfile"
  ].includes(cmd);

  if (!text || !text.trim()) {
    throw `Masukkan lokasi file!

Contoh:
${usedPrefix + command} Perangkat_Keras/Chipset.js

Reply file JavaScript atau pesan kode.

Untuk menghapus:
.df Perangkat_Keras/Chipset.js`;
  }

  const filename = text.trim();
  const target = getSafePath(filename);

  // =====================================
  // SIMPAN / UPDATE FILE
  // =====================================

  if (isSave) {
    if (!m.quoted) {
      throw "Reply file JavaScript atau pesan kode terlebih dahulu!";
    }

    const quoted = m.quoted;

    let content = "";
    let isDocument = false;

    // Ambil informasi file dari quoted message.
    const fileName =
      quoted.fileName ||
      quoted.msg?.fileName ||
      quoted.message?.documentMessage?.fileName ||
      "";

    const mimetype =
      quoted.mimetype ||
      quoted.msg?.mimetype ||
      quoted.message?.documentMessage?.mimetype ||
      "";

    // Prioritaskan dokumen JavaScript.
    if (
      fileName.toLowerCase().endsWith(".js") ||
      mimetype === "application/javascript" ||
      mimetype === "text/javascript"
    ) {
      isDocument = true;
    }

    if (isDocument) {
      if (typeof quoted.download !== "function") {
        throw "Fungsi download file tidak tersedia pada simple.js!";
      }

      const buffer = await quoted.download();

      if (!buffer || !buffer.length) {
        throw "Gagal mengunduh file atau file kosong!";
      }

      content = buffer.toString("utf8");
    }

    // Alternatif: mengambil kode dari pesan teks.
    else if (
      typeof quoted.text === "string" &&
      quoted.text.trim()
    ) {
      content = quoted.text;
    }

    else {
      throw "Pesan yang di-reply bukan file JavaScript atau teks kode!";
    }

    if (!content.trim()) {
      throw "Isi kode kosong, penyimpanan dibatalkan!";
    }

    // Pastikan folder tersedia.
    fs.mkdirSync(path.dirname(target), {
      recursive: true
    });

    const isUpdate = fs.existsSync(target);

    if (
      isUpdate &&
      !fs.statSync(target).isFile()
    ) {
      throw "Lokasi tujuan bukan sebuah file!";
    }

    // Simpan atau timpa file lama.
    fs.writeFileSync(target, content, "utf8");

    return m.reply(
      `${isUpdate
        ? "♻️ *FILE BERHASIL DIPERBARUI*"
        : "✅ *FILE BERHASIL DISIMPAN*"}

📁 *Lokasi:*
${filename}

📦 *Ukuran:*
${Buffer.byteLength(content, "utf8")} Bytes

📄 *Format:*
JavaScript (.js)

📌 *Sumber:*
${isDocument ? "Dokumen JavaScript" : "Pesan teks"}

${isUpdate
  ? "Kode lama berhasil digantikan dengan kode terbaru."
  : "File baru berhasil dibuat."}`
    );
  }

  // =====================================
  // HAPUS FILE
  // =====================================

  if (isDelete) {
    if (!fs.existsSync(target)) {
      throw `File tidak ditemukan:\n${filename}`;
    }

    if (!fs.statSync(target).isFile()) {
      throw "Lokasi tersebut bukan file!";
    }

    fs.unlinkSync(target);

    return m.reply(
      `🗑️ *FILE BERHASIL DIHAPUS*

📁 *Lokasi:*
${filename}`
    );
  }
};

// =====================================
// HANDLER
// =====================================

handler.help = [
  "sf",
  "savefile",
  "simpanfile",
  "df",
  "deletefile",
  "hapusfile"
];

handler.tags = ["developer"];

handler.command =
  /^(sf|savefile|simpanfile|df|deletefile|hapusfile)$/i;

handler.developer = true;

export default handler;