import fetch from 'node-fetch'
import { spawn } from 'child_process'
import sharp from 'sharp'
import { prepareWAMessageMedia } from '#rafibaileys'
import axios from "axios"
import moment from "moment-timezone";
import * as baileys from "#rafibaileys";
const { generateWAMessageContent, generateWAMessageFromContent, proto } = baileys
import crypto from "crypto";
import { sticker } from "../Perangkat_Keras/Komponen/sticker.js"

let handler = (m) => m;
handler.before = async (m, { conn, text, args }) => {

           // Item Variabel Bot //

let imagepp = await conn.profilePictureUrl(m.sender, 'image').catch(_ => "https://files.catbox.moe/itl427.jpg")   
let anu = { key: {participant: `0@s.whatsapp.net`, ...(m.chat ? { remoteJid: `status@broadcast` } : {}) }, message: { 'contactMessage': { 'displayName': await conn.getName(m.sender), 'vcard': `BEGIN:VCARD\nVERSION:3.0\nN:XL;${await conn.getName(m.sender)},;;;\nFN:${await conn.getName(m.sender)}\nitem1.TEL;waid=${m.sender}:${m.sender}\nitem1.X-ABLabel:Mobile\nEND:VCARD`, 'jpegThumbnail': imagepp, thumbnail: imagepp,sendEphemeral: true}}}
           // Bagian Function Bot //
           

async function ReplyGambarLink(
  teks,
  jid = m.chat,
  foto = imagepp,
  title = `Nama Bot: ${setting.namabot}\nNama Owner: ${setting.namaowner}`,
  deskripsi = `Mau JadiBot?, Pencet Link Di Bawah`,
  quotedd = anu,
  link = "https://rafibukandeveloper-manajemen-bott.up.railway.app/"
) {
  try {
    const THUMBNAIL = foto

    if (!conn?.sendMessage) {
      throw new Error('Socket WhatsApp tidak tersedia')
    }

    if (!THUMBNAIL) {
      throw new Error('URL thumbnail tidak tersedia')
    }

    async function fetchBuffer(url, timeout = 20000) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeout)

      try {
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0',
            Accept: 'image/*'
          }
        })

        if (!res.ok) {
          throw new Error(`Fetch gagal: ${res.status}`)
        }

        return Buffer.from(await res.arrayBuffer())
      } finally {
        clearTimeout(timer)
      }
    }

    // THUMBNAIL BIASA
    let thumbnailBuffer = await fetchBuffer(THUMBNAIL)

    thumbnailBuffer = await sharp(thumbnailBuffer)
      .resize(720, 720, {
        fit: 'cover',
        position: 'center'
      })
      .jpeg({ quality: 90 })
      .toBuffer()

    // THUMBNAIL KUALITAS TINGGI
    let highQualityThumbnail = null

    try {
      const { imageMessage } = await prepareWAMessageMedia(
        { image: thumbnailBuffer },
        {
          upload: conn.waUploadToServer,
          mediaTypeOverride: 'thumbnail-link'
        }
      )

      if (imageMessage) {
        imageMessage.width = 720
        imageMessage.height = 720
        highQualityThumbnail = imageMessage
      }
    } catch (e) {
      console.log('HQ Thumbnail Error:', e.message)
    }

    // KIRIM LINK PREVIEW
    const invisible = '\u200B'.repeat(10)

    return await conn.sendMessage(
      jid,
      {
        text: `${link}${invisible}\n\n${teks}`,
        contextInfo: {
                mentionedJid: conn.parseMention(teks),
                forwardingScore: 9999999,
                isForwarded: true,
                   forwardedNewsletterMessageInfo: {
                   newsletterJid: global.setting.idch,
                   serverMessageId: null,
                   newsletterName: global.setting.namach,
                   },
                },
        linkPreview: {
          'matched-text': link,
          title: title,
          description: deskripsi,
          canonicalUrl: link,
          previewType: 0,
          jpegThumbnail: thumbnailBuffer,

          ...(highQualityThumbnail
            ? { highQualityThumbnail }
            : {}),

          linkPreviewMetadata: {
            linkMediaDuration: 0,
            socialMediaPostType: 4
          }
        }
      },
      {
        quoted: quotedd
      }
    )

  } catch (e) {
    console.error('ReplyGambarLink Error:', e)

    return await conn.sendMessage(
      jid,
      {
        text: `${link}\n\n${teks}`
      },
      {
        quoted: quotedd
      }
    )
  }
}

function ReplyT(teks, jid, q) {
let tampilan = global.db.data.settings[conn.user.jid].tampilan

       if ( tampilan === "teks" ) {
return replyteks(teks, jid, q)
} else if ( tampilan === "gambar" ) {
return replygambar(teks, jid, q)
} else if ( tampilan === "adreply") {
return replygambarlink(teks, jid, imagepp, `Nama Bot: ${setting.namabot}\nNama Owner: ${setting.namaowner}`, `Mau JadiBot?, Pencet Link Di Bawah`, q)
} else {
return replybutton(teks, jid, q)
}
}

function ReplyM(teks, jid, q) {
let menu = global.db.data.settings[conn.user.jid].menu
       if ( menu === "teks" ) {
return replyteks(teks, jid, q)
} else if ( menu === "gambar" ) {
return replygambar(teks, jid, q)
} else if ( menu === "adreply") {
return replygambarlink(teks, jid, imagepp, `Nama Bot: ${setting.namabot}\nNama Owner: ${setting.namaowner}`, `Mau JadiBot?, Pencet Link Di Bawah`, q)
} else {
return replybutton(teks, jid, q)
}
}

function ReplyTeks(teks, jid = m.chat, quotedd = anu) {
return conn.sendMessage(jid, {
       text: teks,
       contextInfo: {
                mentionedJid: conn.parseMention(teks),
                forwardingScore: 9999999,
                isForwarded: true,
                   forwardedNewsletterMessageInfo: {
                   newsletterJid: global.setting.idch,
                   serverMessageId: null,
                   newsletterName: global.setting.namach,
                   },
                },
       }, { quoted: quotedd })
}

function ReplyGambar(teks, jid = m.chat, quotedd = anu, foto = imagepp) {
return conn.sendMessage(jid, {
       image: { url: foto },
       caption: teks,
       contextInfo: {
                mentionedJid: conn.parseMention(teks),
                forwardingScore: 9999999,
                isForwarded: true,
                   forwardedNewsletterMessageInfo: {
                   newsletterJid: global.setting.idch,
                   serverMessageId: null,
                   newsletterName: global.setting.namach,
                   },
                },
       }, { quoted: quotedd })
}


async function ReplyButton(teks, jid = m.chat, quotedd = anu, buttons = null) {
  const defaultButtons = [
    {
      display_text: 'SEMUA FITUR BOT',
      id: '.allmenu'
    },
    {
      display_text: 'CHAT OWNER',
      url: `https://wa.me/${setting.owner}`
    },
    {
      display_text: 'CHAT DEVELOPER',
      url: `https://wa.me/${developer.nomor}`
    }
  ]

  const buttonList = buttons || defaultButtons

  const nativeButtons = buttonList.map(btn => {
    let name
    let params = {
      display_text: btn.display_text
    }

    if (btn.copy_code !== undefined) {
      name = 'cta_copy'
      params.copy_code = btn.copy_code
    } else if (btn.url !== undefined) {
      name = 'cta_url'
      params.url = btn.url
      params.merchant_url = btn.url
    } else {
      name = 'quick_reply'
      params.id = btn.id || '.menu'
    }

    return {
      name,
      buttonParamsJson: JSON.stringify(params)
    }
  })

  const message = {
    viewOnceMessage: {
      message: {
        messageContextInfo: {
          deviceListMetadata: {},
          deviceListMetadataVersion: 2
        },
        interactiveMessage:
          proto.Message.InteractiveMessage.create({
            header:
              proto.Message.InteractiveMessage.Header.create({
                hasMediaAttachment: false
              }),

            body:
              proto.Message.InteractiveMessage.Body.create({
                text: teks
              }),

            footer:
              proto.Message.InteractiveMessage.Footer.create({
                text: setting.namabot
              }),

            nativeFlowMessage:
              proto.Message.InteractiveMessage.NativeFlowMessage.create({
                buttons: nativeButtons
              }),

            contextInfo: {
              mentionedJid: conn.parseMention(teks),
              forwardingScore: 99999,
              isForwarded: true,
              forwardedNewsletterMessageInfo: {
                newsletterJid: global.setting.idch,
                serverMessageId: 0,
                newsletterName: global.setting.namach
              }
            }
          })
      }
    }
  }

  const msg = generateWAMessageFromContent(
    jid,
    message,
    {
      userJid: conn.user.jid,
      quoted: quotedd
    }
  )

  await conn.relayMessage(jid, msg.message, {
    messageId: msg.key.id
  })

  return msg
}


function ReplyButtonGambar(teks, jid = m.chat, quotedd = anu, foto = setting.tampilan, button = tombol) {
return conn.sendMessage(jid, {
  image: { url: foto },
  caption: teks,
  footer: setting.namabot,
  interactiveButtons: button, 
  contextInfo: {
                mentionedJid: conn.parseMention(teks),
                forwardingScore: 99999,
                isForwarded: true,
                   forwardedNewsletterMessageInfo: {
                   newsletterJid: global.setting.idch,
                   serverMessageId: null,
                   newsletterName: global.setting.namach,
                   },
                },
               }, { quoted: quotedd })
}

function ReplyMusik(link, jid = m.chat, quotedd = anu) {
    let userMusik = global.db.data.settings[conn.user.jid].musik
    if ( userMusik === "pesan suara" ) {
return conn.sendMessage(jid, { 
                audio: {url: link}, 
                mimetype: "audio/mpeg",
                ptt: true,
               }, { quoted: quotedd })
}
    if ( userMusik === "fake saluran") {
return conn.sendMessage(jid, { 
                audio: {url: link}, 
                mimetype: "audio/mpeg",
                ptt: true,
                contextInfo: {
mentionedJid: [m.sender], 
    forwardingScore: 99999,
    isForwarded: true,
    forwardedNewsletterMessageInfo: {
      newsletterJid: global.setting.idch,
      serverMessageId: 103,
      newsletterName: global.setting.namach
    },
    }}, { quoted: quotedd })
}
return conn.sendMessage(jid, { 
                audio: {url: link}, 
                mimetype: "audio/mpeg",
                ptt: false,
               }, { quoted: quotedd })
}

async function Jadisticker(url) {
let response = await axios.get(url, { responseType: 'arraybuffer' })
      let Stiker = await sticker(response.data, false, stickpack, stickauth)
      conn.sendFile(m.chat, Stiker, 'hasil.webp', { asSticker: true }, m)
}
function Potopp(jid) {
let pp = conn.profilePictureUrl(jid, 'image').catch(_ => "https://files.catbox.moe/itl427.jpg")
return pp
}

async function Mentions(alone = false) {
let user = m.mentionedJid[0] ? m.mentionedJid[0] : m.quoted ? m.quoted.sender : alone ? m.sender : false
return user
}

function ucpn() {
  const time = moment.tz("Asia/Jakarta").format("HH");
  let res = "Selamat Menjelang Pagi";
  if (time >= 4) {
    res = "Selamat Pagi";
  }
  if (time >= 10) {
    res = "Selamat Siang";
  }
  if (time >= 15) {
    res = "Selamat Sore";
  }
  if (time >= 18) {
    res = "Selamat Malam";
  }
  return res;
}

function Delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
};

async function groupStatus(sock, jid, content) {
    const inside = await generateWAMessageContent(content, {
        upload: sock.waUploadToServer
    })
    const messageSecret = crypto.randomBytes(32)
    const m = generateWAMessageFromContent(jid, {
        messageContextInfo: {
            messageSecret
        },
        groupStatusMessageV2: {
            message: {
                ...inside,
                messageContextInfo: {
                    messageSecret
                }
            }
        }
    }, {})
    await sock.relayMessage(jid, m.message, {
        messageId: m.key.id
    })
    return m
}

function Reaction(emoji, q = m.chat, quotedd = m.key) {
conn.sendMessage(q, {
            react: {
                text: emoji,
                key: quotedd
            }
        })
}
function Number(angka) {
const isNumber = angka => typeof angka === 'number' && !isNaN(angka)
return isNumber
}

async function sendAiRichMessage(sock, jid, content = {}, options = {}) {
    const {
        title = '✨ Alya AI Response',
        text = '',
        footer = 'Generated by Alya-Baileys AI',
        codeBlock = '',
        codeLanguage = 'javascript',
        sources = [],
        buttons = []
    } = content;

    let formattedBody = text;

    if (codeBlock) {
        formattedBody += `\n\n*💻 ${codeLanguage.toUpperCase()}*\n\`\`\`${codeLanguage}\n${codeBlock}\n\`\`\``;
    }

    if (Array.isArray(sources) && sources.length > 0) {
        const sourceList = sources.map((s, i) => `${i + 1}. ${s}`).join('\n');
        formattedBody += `\n\n*📚 Referensi:*\n${sourceList}`;
    }

    const nativeButtons = buttons.map((b, i) => ({
        name: b.type || 'quick_reply',
        buttonParamsJson: JSON.stringify({
            display_text: b.text || `Tanya Lagi ${i + 1}`,
            id: b.id || `ai_btn_${i + 1}`,
            ...(b.url ? { url: b.url, merchant_url: b.url } : {}),
            ...(b.copy ? { copy_code: b.copy } : {})
        })
    }));

    if (codeBlock) {
        nativeButtons.unshift({
            name: 'cta_copy',
            buttonParamsJson: JSON.stringify({
                display_text: `Salin Kode ${codeLanguage.toUpperCase()}`,
                copy_code: codeBlock
            })
        });
    }

    const msg = generateWAMessageFromContent(jid, {
        viewOnceMessage: {
            message: {
                messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
                interactiveMessage: proto.Message.InteractiveMessage.create({
                    header: proto.Message.InteractiveMessage.Header.create({
                        title,
                        hasMediaAttachment: false
                    }),
                    body: proto.Message.InteractiveMessage.Body.create({
                        text: formattedBody.trim()
                    }),
                    footer: proto.Message.InteractiveMessage.Footer.create({
                        text: footer
                    }),
                    nativeFlowMessage: proto.Message.InteractiveMessage.NativeFlowMessage.create({
                        buttons: nativeButtons
                    }),
                    contextInfo: {
                        isForwarded: false,
                        forwardingScore: 0
                    }
                })
            }
        }
    }, options);

    await sock.relayMessage(jid, msg.message, {
        messageId: msg.key.id,
        additionalNodes: [
            {
                tag: 'biz',
                attrs: {},
                content: [
                    {
                        tag: 'interactive',
                        attrs: { type: 'native_flow', v: '1' },
                        content: [{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }]
                    }
                ]
            }
        ]
    });

    return msg;
}

     // Pengubah Function Jadi Global //
global.replyteks = ReplyTeks
global.replygambar = ReplyGambar
global.replymusik = ReplyMusik
global.replybutton = ReplyButton
global.replybuttongambar = ReplyButtonGambar
global.replyt = global.replytampilan = ReplyT
global.replym = global.replymenu = ReplyM
global.jadisticker = await Jadisticker
global.fotopp = Potopp
global.airich = await sendAiRichMessage
global.react = Reaction
global.mention = Mentions
global.swgc = groupStatus
global.ucapan = ucpn
global.groub = m.chat
global.nomor = Number
global.delay = Delay
global.replygambarlink = await ReplyGambarLink
global.protoo = proto
global.sendd = generateWAMessageFromContent
}
export default handler