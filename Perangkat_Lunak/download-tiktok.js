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

// ================= FFmpeg =================

function runFFmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, {
      stdio: ['ignore', 'ignore', 'pipe']
    })

    let stderr = ''

    proc.stderr.on('data', d => {
      stderr += d.toString()
    })

    proc.once('error', reject)

    proc.once('close', code => {
      if (code === 0) return resolve()

      reject(
        new Error(stderr.slice(-1800) || `FFmpeg exited ${code}`)
      )
    })
  })
}

// ================= WATERMARK =================

async function addWatermark(buffer) {
  const result = await sticker(
    buffer,
    false,
    PACK,
    AUTHOR
  )

  if (!result)
    throw new Error('Gagal menambahkan watermark.')

  return Buffer.isBuffer(result)
    ? result
    : Buffer.from(result)
}

// ================= VIDEO STICKER =================


async function convertWebp(input, output, preset) {
  const filter =
    `fps=${preset.fps},` +
    `scale=${preset.size}:${preset.size}:force_original_aspect_ratio=increase:flags=lanczos,` +
    `crop=${preset.size}:${preset.size},` +
    `setsar=1,` +
    `format=yuva420p`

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


// Kompresi otomatis + watermark
async function buildSticker(input, output) {
  let smallest = null

  for (const preset of PRESETS) {
    const raw = await convertWebp(
      input,
      output,
      preset
    )

    const branded = await addWatermark(raw)

    if (!smallest || branded.length < smallest.length)
      smallest = branded

    if (branded.length <= MAX_STICKER_SIZE)
      return branded
  }

  if (!smallest)
    throw new Error('Gagal membuat sticker.')

  throw new Error(
    `Sticker masih terlalu besar (${(smallest.length / 1024).toFixed(0)} KB). ` +
    'Coba gunakan video yang lebih pendek.'
  )
}

// ================= AUDIO =================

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

  return fs.readFile(output)
}

// ================= REPLY HELPERS =================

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

  if (!text || !/tiktok\.com/i.test(text)) {
    return m.reply(
      `*Contoh penggunaan:*\n\n` +
      `.${cmd} https://vt.tiktok.com/xxxx`
    )
  }

  let work

  try {
    await react('⏰', m.chat, m.key)

    // ================= DOWNLOAD API =================

    const { data: api } = await axios.get(
      'https://api-cloud.my.id/downloader/tiktok',
      {
        params: {
          url: text.trim()
        },
        timeout: 60000
      }
    )

    if (!api?.result)
      throw new Error('API TikTok tidak memberikan hasil.')

    const data = api.result

    const caption =
      `*Title:* ${data.title || '-'}\n` +
      `*Author:* ${data.username || '-'}\n` +
      `*Tanggal Publish:* ${data.created_at || '-'} WIB\n` +
      `*Negara:* ${
        data.region === 'ID' ? 'INDONESIA' :
        data.region === 'SG' ? 'SINGAPURA' :
        data.region === 'TH' ? 'THAILAND' :
        'NEGARA LAIN'
      }`

    // ================= VIDEO =================

    if (data.type === 'video') {
      const videoUrl = data.hd

      if (!videoUrl)
        throw new Error('Link video HD tidak tersedia.')

      // TikTok ke PTV
      if (cmd === 'ttptv') {
        await conn.sendMessage(m.chat, {
          video: { url: videoUrl },
          caption,
          ptv: true
        }, { quoted: m })

        return
      }

      // TikTok ke SWGC
      if (cmd === 'ttswgc') {
        await swgc(conn, m.chat, {
          video: { url: videoUrl },
          caption
        })

        return
      }

      // ================= TIKTOK SOUND STICKER =================

      if (cmd === 'ttstc') {
        work = await fs.mkdtemp(
          path.join(os.tmpdir(), 'ttstc-')
        )

        const input = path.join(work, 'input.mp4')
        const output = path.join(work, 'sticker.webp')
        const audio = path.join(work, 'audio.ogg')

        // Download video
        const response = await axios.get(videoUrl, {
          responseType: 'arraybuffer',
          timeout: 60000,
          maxContentLength: MAX_INPUT_BYTES,
          maxBodyLength: MAX_INPUT_BYTES
        })

        const videoBuffer = Buffer.from(response.data)

        if (!videoBuffer.length)
          throw new Error('Video kosong.')

        if (videoBuffer.length > MAX_INPUT_BYTES)
          throw new Error('Video melebihi batas 15 MB.')

        await fs.writeFile(input, videoBuffer)

        // Convert video menjadi sticker WebP
        const stickerBuffer = await buildSticker(
          input,
          output
        )

        // Extract audio menjadi OGG Opus
        const audioBuffer = await extractAudio(
          input,
          audio
        )

        if (!audioBuffer.length)
          throw new Error('Audio TikTok kosong.')

        if (audioBuffer.length > MAX_AUDIO_BYTES)
          throw new Error('Audio melebihi batas 10 MB.')

        // Kirim sound sticker
        await conn.sendMessage(m.chat, {
          sticker: stickerBuffer,
          stickerAudio: audioBuffer,
          stickerAudioMimetype: 'audio/ogg; codecs=opus'
        }, { quoted: m })

        return
      }

      // TikTok downloader biasa
      await conn.sendMessage(m.chat, {
        video: { url: videoUrl },
        caption
      }, { quoted: m })

      if (data.music) {
        await replymusik(data.music, m.chat, m)
      }

      return
    }

    // ================= PHOTO =================

    if (data.type === 'photo') {
      if (!Array.isArray(data.images) || !data.images.length)
        throw new Error('Foto TikTok tidak ditemukan.')

      for (const url of data.images) {
        await replygambar(caption, m.chat, m, url)
      }

      if (data.music) {
        await replymusik(data.music, m.chat, m)
      }

      return
    }

    throw new Error('Media TikTok tidak ditemukan.')

  } catch (error) {
    await sendError(m, error)

  } finally {
    if (work) {
      await fs.rm(work, {
        recursive: true,
        force: true
      }).catch(() => {})
    }

    await react('✅', m.chat, m.key)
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