import fetch from 'node-fetch'
import { spawn } from 'child_process'
import sharp from 'sharp'
import { prepareWAMessageMedia } from '@adiwajshing/baileys'
let handler = async (m, { conn, text }) => {

let thumbnailBuffer = null
let thumbnailHQ = null
/* ================= LINK ================= */
const THUMBNAIL =
  'https://raw.githubusercontent.com/hamm-r/uploader/main/1780397442761-426.jpg'

/* ================= TIME ================= */
/* ================= FETCH BUFFER ================= */
async function fetchBuffer(url, timeout = 20000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Accept: '*/*'
      }
    })

    if (!res.ok) throw new Error(`Fetch gagal ${res.status}`)

    const arr = await res.arrayBuffer()
    return Buffer.from(arr)
  } finally {
    clearTimeout(timer)
  }
}

/* ================= THUMBNAIL ================= */
async function getThumbnail() {
  try {
    if (thumbnailBuffer?.length) return thumbnailBuffer

    let raw = await fetchBuffer(THUMBNAIL)

    let resized = await sharp(raw)
      .resize(1280, 1280, {
        fit: 'cover',
        position: 'center'
      })
      .jpeg({ quality: 90 })
      .toBuffer()

    thumbnailBuffer = resized
    return resized
  } catch (e) {
    console.log('Thumbnail error:', e.message || e)
    return Buffer.alloc(0)
  }
}

async function getHighQualityThumbnail(conn) {
  try {
    if (thumbnailHQ) return thumbnailHQ

    let thumb = await getThumbnail()
    if (!thumb?.length) return null

    const { imageMessage } = await prepareWAMessageMedia(
      { image: thumb },
      {
        upload: conn.waUploadToServer,
        mediaTypeOverride: 'thumbnail-link'
      }
    )

    imageMessage.width = 1280
    imageMessage.height = 720

    thumbnailHQ = imageMessage
    return imageMessage
  } catch (e) {
    console.log('HQ Thumbnail error:', e.message || e)
    return null
  }
}


async function sendSholatPreview(conn, id, text) {
  try {
    let thumb = await getThumbnail()
    let highQualityThumbnail = await getHighQualityThumbnail(conn)
    let invisible = '\u200B'.repeat(400)

    return await conn.sendMessage(id, {
      text: `${"https://rafibukandeveloper-manajemen-bot.up.railway.app/"}${invisible}

${text}`,
      linkPreview: {
        'matched-text': "https://rafibukandeveloper-manajemen-bot.up.railway.app/",
        matchedText: "https://rafibukandeveloper-manajemen-bot.up.railway.app/",
        canonicalUrl: "https://rafibukandeveloper-manajemen-bot.up.railway.app/",
        title: '❀ ᴀɴʏᴀ ᴍᴅ ❀',
        description: 'Pengingat Sholat • Waku Waku 🕌',
        previewType: 0,
        jpegThumbnail: thumb,
        highQualityThumbnail,
        thumbnailUrl: THUMBNAIL,
        linkPreviewMetadata: {
          linkMediaDuration: 0,
          socialMediaPostType: 4
        }
      },
      favicon: {
        url: THUMBNAIL
      }
    })
  } catch (e) {
    console.log('Send preview gagal:', e.message || e)
  }
}

await sendSholatPreview(conn, m.chat, "hai semua")
}
handler.tags = ['tools']
handler.help = handler.command = ['testing']
handler.register = false
export default handler