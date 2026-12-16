import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import axios from 'axios'
import { sticker } from '../Perangkat_Keras/Komponen/sticker.js'

const MAX_SECONDS = 20
const MAX_INPUT_BYTES = 15 * 1024 * 1024
const MAX_STICKER_SIZE = 1024 * 1024
const MAX_AUDIO_BYTES = 10 * 1024 * 1024

const PACK = global.stickpack || 'Sound Sticker'
const AUTHOR = global.stickauth || 'RafiNotDev'

const PRESETS = [
  { size: 512, fps: 15, quality: 75 },
  { size: 512, fps: 12, quality: 60 },
  { size: 480, fps: 10, quality: 50 },
  { size: 384, fps: 10, quality: 40 },
  { size: 320, fps: 8, quality: 30 },
  { size: 256, fps: 6, quality: 20 },
  { size: 192, fps: 5, quality: 15 },
  { size: 160, fps: 5, quality: 10 }
]

const busy = new Set()

// ================= HELPERS =================

function runFFmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, {
      stdio: ['ignore', 'ignore', 'pipe']
    })

    let stderr = ''

    proc.stderr.on('data', data => {
      stderr = (stderr + data.toString()).slice(-4000)
    })

    proc.once('error', reject)

    proc.once('close', code => {
      if (code === 0) return resolve()

      reject(new Error(
        stderr.slice(-1800) || `FFmpeg exited ${code}`
      ))
    })
  })
}

async function safeReact(emoji, m) {
  try {
    if (typeof react === 'function') {
      await react(emoji, m.chat, m.key)
    }
  } catch (error) {
    console.error('[TIKTOK REACT]', error.message)
  }
}

function isValidTikTokUrl(value) {
  try {
    const url = new URL(value)

    return (
      ['tiktok.com', 'www.tiktok.com', 'vt.tiktok.com',
        'vm.tiktok.com', 'm.tiktok.com'].includes(url.hostname) ||
      url.hostname.endsWith('.tiktok.com')
    )
  } catch {
    return false
  }
}

function getCaption(data) {
  return (
    `*Title:* ${data.title || '-'}\n` +
    `*Author:* ${data.username || '-'}\n` +
    `*Tanggal Publish:* ${data.created_at || '-'} WIB\n` +
    `*Negara:* ${
      data.region === 'ID' ? 'INDONESIA' :
      data.region === 'SG' ? 'SINGAPURA' :
      data.region === 'TH' ? 'THAILAND' :
      'NEGARA LAIN'
    }`
  )
}

// ================= WATERMARK =================

async function addWatermark(buffer) {
  const result = await sticker(
    buffer,
    false,
    PACK,
    AUTHOR
  )

  if (!result) {
    throw new Error('Gagal menambahkan watermark.')
  }

  return Buffer.isBuffer(result)
    ? result
    : Buffer.from(result)
}

// ================= VIDEO TO WEBP =================

async function convertWebp(input, output, preset) {
  const filter =
    `fps=${preset.fps},` +
    `scale=${preset.size}:${preset.size}:force_original_aspect_ratio=increase:flags=lanczos,` +
    `crop=${preset.size}:${preset.size},` +
    `setsar=1,format=yuva420p`

  await runFFmpeg([
    '-y',
    '-i', input,
    '-t', String(MAX_SECONDS),
    '-vf', filter,
    '-an',
    '-c:v', 'libwebp',
    '-lossless', '0',
    '-q:v', String(preset.quality),
    '-compression_level', '6',
    '-loop', '0',
    '-preset', 'default',
    '-vsync', '0',
    output
  ])

  return fs.readFile(output)
}

// ================= AUTO COMPRESS =================

async function buildSticker(input, output) {
  let smallest = null

  for (const preset of PRESETS) {
    const raw = await convertWebp(
      input,
      output,
      preset
    )

    const branded = await addWatermark(raw)

    if (!smallest || branded.length < smallest.length) {
      smallest = branded
    }

    if (branded.length <= MAX_STICKER_SIZE) {
      return branded
    }
  }

  if (smallest && smallest.length <= MAX_STICKER_SIZE) {
    return smallest
  }

  throw new Error(
    `Sticker masih terlalu besar (${(
      (smallest?.length || 0) / 1024
    ).toFixed(0)} KB). Coba video lebih pendek.`
  )
}

// ================= EXTRACT AUDIO =================

async function extractAudio(input, output) {
  await runFFmpeg([
    '-y',
    '-i', input,
    '-t', String(MAX_SECONDS),
    '-vn',
    '-ac', '1',
    '-ar', '48000',
    '-c:a', 'libopus',
    '-b:a', '48k',
    '-application', 'audio',
    '-f', 'ogg',
    output
  ])

  const buffer = await fs.readFile(output)

  if (!buffer.length) {
    throw new Error('Audio TikTok kosong.')
  }

  if (buffer.length > MAX_AUDIO_BYTES) {
    throw new Error('Audio melebihi batas 10 MB.')
  }

  return buffer
}

// ================= DOWNLOAD =================

async function downloadVideo(url, output) {
  const response = await axios.get(url, {
    responseType: 'stream',
    timeout: 60000,
    maxRedirects: 5
  })

  const contentLength = Number(
    response.headers['content-length'] || 0
  )

  if (contentLength > MAX_INPUT_BYTES) {
    response.data.destroy()
    throw new Error('Video melebihi batas 15 MB.')
  }

  const chunks = []
  let total = 0

  for await (const chunk of response.data) {
    total += chunk.length

    if (total > MAX_INPUT_BYTES) {
      response.data.destroy()
      throw new Error('Video melebihi batas 15 MB.')
    }

    chunks.push(chunk)
  }

  const buffer = Buffer.concat(chunks)

  if (!buffer.length) {
    throw new Error('Video kosong.')
  }

  await fs.writeFile(output, buffer)

  return buffer
}

// ================= ERROR =================

async function sendError(m, error) {
  console.error('[TIKTOK]', error)

  return m.reply(
    `❌ Gagal memproses TikTok:\n${error.message || error}`
  )
}

// ================= HANDLER =================

let handler = async (m, { conn, text, command }) => {
  const cmd = String(command || '')
    .toLowerCase()
    .replace(/^\./, '')

  const allowed = [
    'tiktok',
    'ttdl',
    'tt',
    'ttkdl',
    'ttptv',
    'ttswgc',
    'ttstc'
  ]

  if (!allowed.includes(cmd)) return

  const url = String(text || '').trim()

  if (!url || !isValidTikTokUrl(url)) {
    return m.reply(
      `*Contoh penggunaan:*\n\n` +
      `.${cmd} https://vt.tiktok.com/xxxx`
    )
  }

  if (busy.has(m.sender)) {
    return m.reply('Permintaan TikTok sebelumnya masih diproses.')
  }

  let work

  busy.add(m.sender)

  try {
    await safeReact('⏰', m)

    // ================= API =================

    const { data: api } = await axios.get(
      'https://api-cloud.my.id/downloader/tiktok',
      {
        params: { url },
        timeout: 60000
      }
    )

    if (!api?.result) {
      throw new Error('API TikTok tidak memberikan hasil.')
    }

    const data = api.result
    const caption = getCaption(data)

    // ================= VIDEO =================

    if (data.type === 'video') {
      const videoUrl = data.hd || data.video

      if (!videoUrl) {
        throw new Error('Link video TikTok tidak tersedia.')
      }

      // TikTok PTV
      if (cmd === 'ttptv') {
        await conn.sendMessage(m.chat, {
          video: { url: videoUrl },
          caption,
          ptv: true
        }, { quoted: m })

        return
      }

      // TikTok SWGC
      if (cmd === 'ttswgc') {
        if (typeof swgc !== 'function') {
          throw new Error('Helper swgc tidak tersedia.')
        }

        await swgc(conn, m.chat, {
          video: { url: videoUrl },
          caption
        })

        return
      }

      // ================= SOUND STICKER =================

      if (cmd === 'ttstc') {
        if (typeof conn.sendAudioSticker !== 'function') {
          throw new Error(
            'sendAudioSticker tidak tersedia. Periksa wrapper Baileys.'
          )
        }

        work = await fs.mkdtemp(
          path.join(os.tmpdir(), 'ttstc-')
        )

        const input = path.join(work, 'input.mp4')
        const output = path.join(work, 'sticker.webp')
        const audio = path.join(work, 'audio.ogg')

        // Download video
        await downloadVideo(videoUrl, input)

        // Buat sticker dengan watermark dan crop
        const stickerBuffer = await buildSticker(
          input,
          output
        )

        // Ambil audio dari video asli
        const audioBuffer = await extractAudio(
          input,
          audio
        )

        // Kirim format sound sticker asli Baileys
        await conn.sendAudioSticker(
          m.chat,
          stickerBuffer,
          audioBuffer
        )

        return
      }

      // ================= DOWNLOAD BIASA =================

      await conn.sendMessage(m.chat, {
        video: { url: videoUrl },
        caption
      }, { quoted: m })

      if (data.music && typeof replymusik === 'function') {
        await replymusik(videoUrl, m.chat, m)
      }

      return
    }

    // ================= PHOTO =================

    if (data.type === 'photo') {
      if (!Array.isArray(data.images) || !data.images.length) {
        throw new Error('Foto TikTok tidak ditemukan.')
      }

      if (typeof replygambar !== 'function') {
        throw new Error('Helper replygambar tidak tersedia.')
      }

      for (const imageUrl of data.images) {
        await replygambar(
          caption,
          m.chat,
          m,
          imageUrl
        )
      }

      // Perbaikan: gunakan data.music, bukan videoUrl
      if (data.music && typeof replymusik === 'function') {
        await replymusik(videoUrl, m.chat, m)
      }

      return
    }

    throw new Error('Jenis media TikTok tidak dikenali.')

  } catch (error) {
    await sendError(m, error)

  } finally {
    busy.delete(m.sender)

    if (work) {
      await fs.rm(work, {
        recursive: true,
        force: true
      }).catch(() => {})
    }

    await safeReact('✅', m)
  }
}

// ================= CONFIG =================

handler.tags = ['Download']

handler.help = [
  'tiktok',
  'ttdl',
  'tt',
  'ttptv',
  'ttswgc',
  'ttstc'
]

handler.command = [
  'tiktok',
  'ttdl',
  'tt',
  'ttkdl',
  'ttptv',
  'ttswgc',
  'ttstc'
]

handler.limit = 5
handler.daftar = true

export default handler