/**
 * Anti SWGC - mendeteksi dan meminta revoke pesan SW group mention.
 * Mendukung identitas WhatsApp PN (@s.whatsapp.net) dan LID (@lid).
 */
const SWGC_TYPES = new Set([
  'groupStatusMentionMessage',
  'groupMentionedMessage',
  'statusMentionMessage'
]);

function unwrapMessage(message) {
  let current = message;
  for (let i = 0; i < 8 && current && typeof current === 'object'; i++) {
    if (current.ephemeralMessage?.message) current = current.ephemeralMessage.message;
    else if (current.viewOnceMessage?.message) current = current.viewOnceMessage.message;
    else if (current.viewOnceMessageV2?.message) current = current.viewOnceMessageV2.message;
    else if (current.documentWithCaptionMessage?.message) current = current.documentWithCaptionMessage.message;
    else break;
  }
  return current || {};
}

function detectSwGc(message) {
  const seen = new Set();
  const walk = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || depth > 14 || seen.has(value)) return false;
    seen.add(value);
    for (const [key, child] of Object.entries(value)) {
      if (SWGC_TYPES.has(key)) return true;
      if (key === 'groupMentions' && Array.isArray(child) && child.length) return true;
      if (child && typeof child === 'object' && walk(child, depth + 1)) return true;
    }
    return false;
  };
  return walk(unwrapMessage(message));
}

async function resolvePN(conn, jid) {
  if (!jid || !jid.endsWith('@lid')) return jid;
  try {
    const mapper = conn.signalRepository?.lidMapping;
    if (typeof mapper?.getPNForLID === 'function') {
      return (await mapper.getPNForLID(jid)) || jid;
    }
  } catch (error) {
    console.warn('[ANTISWGC] Gagal resolve LID ke PN:', error?.message || error);
  }
  return jid;
}

let handler = m => m;

handler.before = async function (m, { conn, isAdmin, isBotAdmin, isOwner }) {
  const key = m.key || {};
  const chatId = key.remoteJid || m.chat;
  if (!chatId?.endsWith('@g.us')) return false;

  const chat = global.db?.data?.chats?.[chatId] || global.db?.data?.chats?.[m.chat];
  if (!chat || chat.antiswgc !== true) return false;

  if (key.fromMe === true || m.fromMe) return false;

  const rawMessage = m.message || m.msg || {};
  if (!detectSwGc(rawMessage)) return false;

  // participant pada message key adalah identitas asli pengirim.
  // Simpan LID asli untuk revoke; gunakan PN hasil mapping hanya untuk mention/log.
  const originalParticipant = key.participant || m.participant || m.sender;
  if (!originalParticipant || !key.id) {
    console.error('[ANTISWGC] Key pesan tidak lengkap:', {
      chatId, id: key.id, participant: originalParticipant
    });
    return false;
  }

  const senderPN = await resolvePN(conn, originalParticipant);
  const mentionJid = senderPN || originalParticipant;
  const tag = (senderPN || originalParticipant).split('@')[0];

  if (isAdmin || isOwner) return false;

  if (!isBotAdmin) {
    await conn.sendMessage(chatId, {
      text: '⚠️ AntiSWGC mendeteksi SW group mention, tetapi bot harus menjadi admin agar dapat menghapus pesan.',
      mentions: mentionJid?.includes('@') ? [mentionJid] : []
    });
    return true;
  }

  // Jangan mengganti participant @lid menjadi nomor PN.
  // Revoke harus menunjuk tepat ke key pesan yang diterima dari WhatsApp.
  const deleteKey = {
    remoteJid: chatId,
    fromMe: false,
    id: key.id,
    participant: originalParticipant
  };

  try {
    await conn.sendMessage(chatId, { delete: deleteKey });
    await conn.sendMessage(chatId, {
      text: `🚫 *ANTI SWGC*\n\nPermintaan penghapusan SW group mention dari @${tag} telah dikirim.`,
      mentions: mentionJid?.includes('@') ? [mentionJid] : []
    });
    return true;
  } catch (error) {
    console.error('[ANTISWGC] Gagal mengirim revoke:', {
      chatId,
      deleteKey,
      error: error?.stack || error?.message || error
    });
    try {
      await conn.sendMessage(chatId, {
        text: `⚠️ *ANTI SWGC*\n\nSW group mention dari @${tag} terdeteksi, tetapi permintaan penghapusan gagal dikirim. Periksa log Railway dan pastikan bot admin grup.`,
        mentions: mentionJid?.includes('@') ? [mentionJid] : []
      });
    } catch (notifyError) {
      console.error('[ANTISWGC] Gagal mengirim notifikasi:', notifyError);
    }
    return true;
  }
};

export default handler;
