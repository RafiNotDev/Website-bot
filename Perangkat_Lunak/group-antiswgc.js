let handler = async (m, { args, usedPrefix, command }) => {
  if (!m.isGroup) throw 'Fitur ini hanya dapat digunakan di dalam grup.';

  const chat = global.db.data.chats[m.chat] || (global.db.data.chats[m.chat] = {});
  const action = (args[0] || '').toLowerCase();

  if (!action) {
    const status = chat.antiswgc ? '✅ Aktif' : '❌ Nonaktif';
    return m.reply(
      `📡 *ANTI SWGC*\n\n` +
      `> Status: *${status}*\n\n` +
      `> Bot akan mendeteksi dan menghapus pesan SW group mention dari member secara otomatis.\n` +
      `> Admin grup dan owner dikecualikan.\n\n` +
      `> *Aktifkan:* \`${usedPrefix + command} on\`\n` +
      `> *Nonaktifkan:* \`${usedPrefix + command} off\``
    );
  }

  if (action === 'on') {
    chat.antiswgc = true;
    return m.reply('✅ *AntiSWGC berhasil diaktifkan!*\n\nPesan SW group mention dari member akan dihapus otomatis. Pastikan bot menjadi admin grup.');
  }

  if (action === 'off') {
    chat.antiswgc = false;
    return m.reply('❌ *AntiSWGC berhasil dinonaktifkan.*');
  }

  return m.reply(`Format salah.\nContoh: ${usedPrefix + command} on atau ${usedPrefix + command} off`);
};

handler.help = ['antiswgc <on/off>'];
handler.tags = ['group'];
handler.command = /^antiswgc$/i;
handler.group = true;
handler.admin = true;

export default handler;
