import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { sticker } from '../Perangkat_Keras/Komponen/sticker.js'

const MAX_VIDEO_SECONDS = 20
const MAX_AUDIO_SECONDS = 10
const MAX_FILE_SIZE = 15 * 1024 * 1024
const MAX_STICKER_SIZE = 1024 * 1024
const SESSION_TTL = 3 * 60 * 1000

const PACK = global.stickpack || 'Sound Sticker'
const AUTHOR = global.stickauth || 'RafiNotDev'

const sessions = new Map()

// Jalankan FFmpeg
function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const proc = spawn(cmd, args)
    let stderr = ''

    proc.stderr.on('data', d => {
      stderr += d.toString()
    })

    proc.on('error', reject)

    proc.on('close', code => {
      if (code === 0) return resolve()
      reject(new Error(stderr.slice(-1500) || `${cmd} exit ${code}`))
    })
  })
}

// Session chat + sender
function sessionKey(m) {
  return `${m.chat}:${m.sender}`
}

function parseText(text = '') {
  const [params, ...captionParts] = text.split('|')
  return {
    args: params.trim().split(/\s+/).filter(Boolean),
    caption: captionParts.join('|').trim()
  }
}

function mimeOf(q) {
  return q?.mimetype || q?.msg?.mimetype || q?.mediaType || ''
}

function isImage(mime) {
  return /^image\//i.test(mime)
}

function isVideo(mime) {
  return /^video\//i.test(mime)
}

function isAudio(mime) {
  return /^audio\//i.test(mime) || /audio|mp3|opus|ogg|m4a/i.test(mime)
}

// Download media
async function downloadMedia(q) {
  if (!q?.download)
    throw new Error('Media tidak dapat di-download.')

  const buffer = await q.download()

  if (!Buffer.isBuffer(buffer) || !buffer.length)
    throw new Error('Media kosong atau gagal di-download.')

  if (buffer.length > MAX_FILE_SIZE)
    throw new Error('Ukuran media input maksimal 15 MB.')

  return buffer
}

// Preset kompresi bertingkat
const PRESETS = [
  { size: 512, fps: 15, quality: 75 },
  { size: 512, fps: 12, quality: 65 },
  { size: 480, fps: 10, quality: 55 },
  { size: 384, fps: 10, quality: 45 },
  { size: 320, fps: 8, quality: 35 },
  { size: 256, fps: 6, quality: 25 }
]

// Convert foto/video ke WebP
async function convertWebp(input, output, animated, duration, preset) {
  const filter = animated
    ? `fps=${preset.fps},scale=${preset.size}:${preset.size}:force_original_aspect_ratio=decrease,pad=${preset.size}:${preset.size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`
    : `scale=${preset.size}:${preset.size}:force_original_aspect_ratio=decrease,pad=${preset.size}:${preset.size}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`

  const args = [
    '-y',
    '-i', input,
    '-vf', filter,
    ...(animated ? ['-t', String(duration), '-loop', '0'] : []),
    '-an',
    '-c:v', 'libwebp',
    '-lossless', '0',
    '-q:v', String(preset.quality),
    '-compression_level', '6',
    '-preset', 'default',
    '-vsync', '0',
    output
  ]

  await run('ffmpeg', args)
  return fs.readFile(output)
}

// Kompres otomatis sampai <= 1MB atau pilih ukuran terkecil
async function autoCompress(input, output, animated, duration) {
  let smallest = null

  for (const preset of PRESETS) {
    const buffer = await convertWebp(
      input,
      output,
      animated,
      duration,
      preset
    )

    if (!smallest || buffer.length < smallest.length)
      smallest = buffer

    if (buffer.length <= MAX_STICKER_SIZE)
      return buffer
  }

  return smallest
}

// Watermark
async function addWM(buffer) {
  const result = await sticker(buffer, false, PACK, AUTHOR)
  if (!result) throw new Error('Gagal menambahkan watermark.')
  return Buffer.isBuffer(result) ? result : Buffer.from(result)
}

// Kompres otomatis setelah watermark juga

async function buildFinalSticker(input, output, animated, duration) {
  let smallest = null

  for (const preset of PRESETS) {
    // Selalu render ulang dari media asli, bukan WebP hasil sebelumnya.
    const raw = await convertWebp(
      input,
      output,
      animated,
      duration,
      preset
    )

    // Tambahkan watermark pada setiap kandidat
    const branded = await addWM(raw)

    if (!smallest || branded.length < smallest.length) {
      smallest = branded
    }

    // Cek ukuran SETELAH watermark
    if (branded.length <= MAX_STICKER_SIZE) {
      return branded
    }
  }

  // Kalau semua preset masih di atas 1 MB,
  // ambil kandidat paling kecil yang berhasil dibuat.
  if (smallest) {
    if (smallest.length <= MAX_STICKER_SIZE)
      return smallest

    throw new Error(
      `Sticker masih terlalu besar (${(smallest.length / 1024).toFixed(0)} KB). ` +
      'Coba gunakan video lebih pendek atau media yang lebih sederhana.'
    )
  }

  throw new Error('Semua proses konversi sticker gagal.')
}


// Potong audio, ubah menjadi OGG OPUS
async function convertAudio(input, output, start, duration) {
  await run('ffmpeg', [
    '-y',
    '-ss', String(start),
    '-i', input,
    '-t', String(duration),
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

// ================= HANDLER =================
let handler = async (m, { conn, text, command }) => {
  const cmd = String(command || m.command || '')
    .toLowerCase()
    .replace(/^\./, '')

  const key = sessionKey(m)
  const chat = m.chat

  // Bersihkan sesi expired
  for (const [k, v] of sessions) {
    if (Date.now() - v.created > SESSION_TTL)
      sessions.delete(k)
  }

  // =========================================
  // .SS - FOTO / VIDEO JADI SOUND STICKER
  // =========================================
  if (['ss', 'soundsticker'].includes(cmd)) {
    const q = m.quoted
    const mime = mimeOf(q)

    if (!q || !(isImage(mime) || isVideo(mime))) {
      return m.reply(
        'Reply foto/video dengan command:\n\n' +
        '.ss 10 | Caption sticker\n\n' +
        'Video maksimal 20 detik.'
      )
    }

    const { args, caption } = parseText(text)
    const animated = isVideo(mime)
    const duration = Math.min(
      Math.max(Number(args[0]) || 10, 1),
      MAX_VIDEO_SECONDS
    )

    let tmp

    try {
      const media = await downloadMedia(q)

      tmp = path.join(os.tmpdir(), `soundsticker-${randomBytes(8).toString('hex')}`)
      await fs.mkdir(tmp, { recursive: true })

      const input = path.join(tmp, 'input-media')
      const output = path.join(tmp, 'output.webp')

      await fs.writeFile(input, media)

      const finalSticker = await buildFinalSticker(
        input,
        output,
        animated,
        duration
      )

      sessions.set(key, {
        sticker: finalSticker,
        caption,
        created: Date.now()
      })

      await conn.sendMessage(chat, {
        text:
          '✅ Sticker berhasil dibuat & dioptimalkan!\n\n' +
          'Sekarang kirim audio, lalu reply audio itu dengan:\n\n' +
          '.ssmusic 0 10\n\n' +
          'Angka 1 = mulai audio (detik)\n' +
          'Angka 2 = durasi audio (detik)\n\n' +
          'Sesi berlaku 3 menit.'
      }, { quoted: m })

    } catch (e) {
      console.error('[SOUNDSTICKER]', e)
      m.reply(`❌ Gagal membuat sticker:\n${e.message}`)
    } finally {
      if (tmp) await fs.rm(tmp, { recursive: true, force: true }).catch(() => {})
    }

    return
  }

  // =========================================
  // .SSMUSIC - PASANG AUDIO KE STICKER
  // =========================================
  if (cmd === 'ssmusic') {
    const session = sessions.get(key)

    if (!session)
      return m.reply('Sesi sticker tidak ada atau sudah kedaluwarsa. Buat sticker lagi dengan .ss')

    if (Date.now() - session.created > SESSION_TTL) {
      sessions.delete(key)
      return m.reply('Sesi expired. Buat ulang sticker menggunakan .ss')
    }

    const q = m.quoted

    if (!q || !isAudio(mimeOf(q))) {
      return m.reply(
        'Kirim audio dahulu, lalu REPLY audio tersebut dengan:\n\n' +
        '.ssmusic 0 10'
      )
    }

    const { args } = parseText(text)
    const start = Math.max(Number(args[0]) || 0, 0)
    const duration = Math.min(
      Math.max(Number(args[1]) || 10, 1),
      MAX_AUDIO_SECONDS
    )

    let tmp

    try {
      const media = await downloadMedia(q)

      tmp = path.join(os.tmpdir(), `ssmusic-${randomBytes(8).toString('hex')}`)
      await fs.mkdir(tmp, { recursive: true })

      const input = path.join(tmp, 'audio-input')
      const output = path.join(tmp, 'audio.ogg')

      await fs.writeFile(input, media)

      const audioBuffer = await convertAudio(input, output, start, duration)

      await conn.sendMessage(chat, {
        sticker: session.sticker,
        stickerAudio: audioBuffer,
        stickerAudioMimetype: 'audio/ogg; codecs=opus'
      }, { quoted: m })

      if (session.caption) {
        await conn.sendMessage(chat, {
          text: session.caption
        }, { quoted: m })
      }

      sessions.delete(key)

    } catch (e) {
      console.error('[SSMUSIC]', e)
      m.reply(`❌ Gagal memasang audio:\n${e.message}`)
    } finally {
      if (tmp) await fs.rm(tmp, { recursive: true, force: true }).catch(() => {})
    }
  }
}

handler.help = ['ss', 'ssmusic']
handler.tags = ['sticker']
handler.command = ['ss', 'soundsticker', 'ssmusic']

export default handler