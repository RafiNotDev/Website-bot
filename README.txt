PAKET INTEGRASI BAILEYS

Isi paket:
- package.json: dependensi ditambah axios, pino, dan ws.
- Perangkat_Keras/Power_Suply.js: entrypoint utama hasil perbaikan Motherboard.js.
- Perangkat_Keras/Motherboard.js: salinan dengan isi yang sama untuk referensi nama file upload.
- Perangkat_Keras/Chipset.js: handler pesan dengan import media dan validasi input diperbaiki.
- Perangkat_Keras/Komponen/simple.js: wrapper socket, cache pesan, dan integrasi store.
- Perangkat_Keras/Komponen/store.js: cache chat/kontak/metadata grup.
- Perangkat_Keras/Komponen/converter.js: utilitas FFmpeg.

CARA MEMASANG:
1. Cadangkan project lama.
2. Salin folder Perangkat_Keras dari paket ini ke project, gabungkan/replace file yang sama.
3. Gunakan package.json dari paket ini atau gabungkan tiga dependensi baru (axios, pino, ws) ke package.json lama.
4. Jalankan npm install.
5. Pastikan file project yang memang sudah ada tetap dipertahankan, terutama Pengaturan.js, Komponen/sticker.js,
   Komponen/cloudDBAdapter.js, Komponen/mongoDB.js, Komponen/jadibot.js, server.js, serta folder plugin.

CATATAN:
- File Motherboard.js dan Power_Suply.js di paket ini identik. Power_Suply.js disertakan karena package.json
  project menunjuk ke Perangkat_Keras/Power_Suply.js sebagai entrypoint.
- Pemeriksaan sintaks dan uji mandiri store/converter dilakukan. Koneksi WhatsApp live belum dapat diuji
  karena dependensi Baileys fork dan file pendukung project tidak tersedia di lingkungan pengujian ini.
