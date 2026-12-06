import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'

import FormData from 'form-data'
import fetch from 'node-fetch'
import { fileTypeFromBuffer } from 'file-type'

import {
    generateWAMessageFromContent,
    prepareWAMessageMedia
} from '@adiwajshing/baileys'

import WAProto from '@adiwajshing/baileys/WAProto/index.js'

const proto = WAProto.proto

const MAX_FILE_SIZE = 50 * 1024 * 1024
const TIMEOUT = 120000

// ======================================================
// UTILITIES
// ======================================================

function formatBytes(bytes) {
    if (!bytes) return '0 Bytes'

    const units = ['Bytes', 'KB', 'MB', 'GB']
    const index = Math.floor(Math.log(bytes) / Math.log(1024))

    return `${(bytes / Math.pow(1024, index)).toFixed(2)} ${units[index]}`
}

function safeFilename(name) {
    return String(name || `rafibot-${Date.now()}`)
        .replace(/[^\w.-]/g, '_')
}

function getTarget(m) {
    return m.quoted || m
}

function getMessageInfo(m) {
    const target = getTarget(m)
    const msg = target.msg || target

    return {
        target,
        msg,
        mimetype: msg.mimetype || target.mimetype || m.mimetype || '',
        mtype: target.mtype || m.mtype || '',
        ptt: Boolean(msg.ptt || target.ptt || m.ptt),
        fileName: msg.fileName || msg.filename || target.fileName
    }
}

async function request(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(TIMEOUT)
    })

    if (!response.ok) {
        const error = await response.text().catch(() => '')
        throw new Error(`HTTP ${response.status}: ${error.slice(0, 150)}`)
    }

    return response
}

async function getMedia(m) {
    const target = getTarget(m)

    let buffer

    if (typeof target.download === 'function') {
        buffer = await target.download()
    } else if (typeof m.download === 'function') {
        buffer = await m.download()
    }

    if (!buffer || !Buffer.isBuffer(buffer)) {
        throw new Error('Media tidak ditemukan. Reply atau kirim file terlebih dahulu.')
    }

    if (!buffer.length) {
        throw new Error('File kosong.')
    }

    if (buffer.length > MAX_FILE_SIZE) {
        throw new Error('Ukuran file maksimal 50 MB.')
    }

    return buffer
}

function getMediaKind(info, detected) {
    const type = String(info.mtype).toLowerCase()
    const mime = String(detected?.mime || info.mimetype).toLowerCase()

    if (
        type.includes('sticker') ||
        mime === 'image/webp'
    ) {
        return 'sticker'
    }

    if (type.includes('video') || mime.startsWith('video/')) {
        return 'video'
    }

    if (
        type.includes('audio') ||
        mime.startsWith('audio/') ||
        info.ptt
    ) {
        return 'audio'
    }

    return 'file'
}

function getExtension(filename, fallback) {
    const ext = path.extname(filename || '')
    return ext || fallback
}

// ======================================================
// FFMPEG
// ======================================================

async function runFFmpeg(args) {
    await new Promise((resolve, reject) => {
        const ffmpeg = spawn('ffmpeg', args)

        let error = ''

        ffmpeg.stderr.on('data', chunk => {
            error += chunk.toString()
        })

        ffmpeg.on('error', reject)

        ffmpeg.on('close', code => {
            if (code === 0) {
                resolve()
            } else {
                reject(new Error(
                    error.slice(-1500) || `FFmpeg keluar dengan kode ${code}`
                ))
            }
        })
    })
}

async function convertMedia(buffer, filename, kind) {
    const id = randomBytes(8).toString('hex')
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rafibot-tourl-'))

    const input = path.join(dir, `input-${id}`)
    let output
    let outputName
    let mimetype

    try {
        await fs.writeFile(input, buffer)

        if (kind === 'audio') {
            output = path.join(dir, `output-${id}.mp3`)
            outputName = `${path.parse(filename).name}.mp3`
            mimetype = 'audio/mpeg'

            await runFFmpeg([
                '-y',
                '-i', input,
                '-vn',
                '-map', '0:a:0',
                '-c:a', 'libmp3lame',
                '-b:a', '128k',
                '-ar', '44100',
                '-ac', '2',
                '-id3v2_version', '3',
                output
            ])

        } else if (kind === 'video') {
            output = path.join(dir, `output-${id}.mp4`)
            outputName = `${path.parse(filename).name}.mp4`
            mimetype = 'video/mp4'

            await runFFmpeg([
                '-y',
                '-i', input,
                '-map', '0:v:0',
                '-map', '0:a:0?',
                '-c:v', 'libx264',
                '-preset', 'veryfast',
                '-crf', '23',
                '-pix_fmt', 'yuv420p',
                '-c:a', 'aac',
                '-b:a', '128k',
                '-movflags', '+faststart',
                '-shortest',
                output
            ])

        } else if (kind === 'sticker') {
            // WebP yang sudah valid tidak perlu di-encode ulang.
            const detected = await fileTypeFromBuffer(buffer).catch(() => null)

            if (detected?.mime === 'image/webp') {
                return {
                    buffer,
                    filename: `${path.parse(filename).name}.webp`,
                    mimetype: 'image/webp'
                }
            }

            output = path.join(dir, `output-${id}.webp`)
            outputName = `${path.parse(filename).name}.webp`
            mimetype = 'image/webp'

            await runFFmpeg([
                '-y',
                '-i', input,
                '-an',
                '-c:v', 'libwebp',
                '-quality', '80',
                '-compression_level', '6',
                '-loop', '0',
                output
            ])

        } else {
            const detected = await fileTypeFromBuffer(buffer).catch(() => null)

            return {
                buffer,
                filename: safeFilename(filename),
                mimetype: detected?.mime || 'application/octet-stream'
            }
        }

        const converted = await fs.readFile(output)

        if (!converted.length) {
            throw new Error('Hasil konversi kosong.')
        }

        if (converted.length > MAX_FILE_SIZE) {
            throw new Error('Ukuran hasil konversi melebihi 50 MB.')
        }

        return {
            buffer: converted,
            filename: safeFilename(outputName),
            mimetype
        }

    } finally {
        await fs.rm(dir, {
            recursive: true,
            force: true
        }).catch(() => {})
    }
}

async function prepareFile(m) {
    const info = getMessageInfo(m)
    const originalBuffer = await getMedia(m)

    const detected = await fileTypeFromBuffer(originalBuffer).catch(() => null)

    const kind = getMediaKind(info, detected)

    let filename = safeFilename(
        info.fileName ||
        `file-${Date.now()}${getExtension('', detected?.ext ? `.${detected.ext}` : '')}`
    )

    if (!path.extname(filename) && detected?.ext) {
        filename += `.${detected.ext}`
    }

    return convertMedia(originalBuffer, filename, kind)
}

// ======================================================
// UPLOADERS
// ======================================================

const UPLOADERS = [
    {
        name: 'Catbox',
        expired: 'Permanen',

        upload: async file => {
            const form = new FormData()

            form.append('reqtype', 'fileupload')
            form.append('fileToUpload', file.buffer, {
                filename: file.filename,
                contentType: file.mimetype
            })

            const response = await request(
                'https://catbox.moe/user/api.php',
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = (await response.text()).trim()

            if (!/^https?:\/\//i.test(result)) {
                throw new Error(result || 'Catbox upload gagal')
            }

            return result
        }
    },

    {
        name: 'Litterbox',
        expired: '1 jam',

        upload: async file => {
            const form = new FormData()

            form.append('reqtype', 'fileupload')
            form.append('time', '1h')
            form.append('fileToUpload', file.buffer, {
                filename: file.filename,
                contentType: file.mimetype
            })

            const response = await request(
                'https://litterbox.catbox.moe/resources/internals/api.php',
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = (await response.text()).trim()

            if (!/^https?:\/\//i.test(result)) {
                throw new Error(result || 'Litterbox upload gagal')
            }

            return result
        }
    },

    {
        name: '0x0.st',
        expired: 'Sesuai kebijakan server',

        upload: async file => {
            const form = new FormData()

            form.append('file', file.buffer, {
                filename: file.filename,
                contentType: file.mimetype
            })

            const response = await request('https://0x0.st', {
                method: 'POST',
                body: form,
                headers: form.getHeaders()
            })

            const result = (await response.text()).trim()

            if (!/^https?:\/\//i.test(result)) {
                throw new Error(result || '0x0.st upload gagal')
            }

            return result
        }
    },

    {
        name: 'Qu.ax',
        expired: 'Sesuai kebijakan server',

        upload: async file => {
            const form = new FormData()

            form.append('files[]', file.buffer, {
                filename: file.filename,
                contentType: file.mimetype
            })

            const response = await request(
                'https://qu.ax/upload.php',
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = await response.json()
            const url = getUrl(result)

            if (!url) throw new Error('Qu.ax upload gagal')

            return url
        }
    },

    {
        name: 'Pone',
        expired: 'Sesuai kebijakan server',

        upload: async file => {
            const form = new FormData()

            form.append('files[]', file.buffer, {
                filename: file.filename,
                contentType: file.mimetype
            })

            const response = await request(
                'https://pone.rs/upload',
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = await response.json()
            const url = getUrl(result)

            if (!url) throw new Error('Pone upload gagal')

            return url
        }
    },

    {
        name: 'Kappa',
        expired: 'Tidak diketahui',

        upload: async file => {
            if (!global.kappaUploadUrl) {
                throw new Error('Endpoint Kappa belum dikonfigurasi')
            }

            const form = new FormData()

            form.append('file', file.buffer, {
                filename: file.filename,
                contentType: file.mimetype
            })

            const response = await request(global.kappaUploadUrl, {
                method: 'POST',
                body: form,
                headers: form.getHeaders()
            })

            const result = await response.json()
            const url = getUrl(result)

            if (!url) throw new Error('Kappa upload gagal')

            return url
        }
    },

    {
        name: 'Uguu',
        expired: 'Sesuai kebijakan server',

        upload: async file => {
            const form = new FormData()

            form.append('files[]', file.buffer, {
                filename: file.filename,
                contentType: file.mimetype
            })

            const response = await request(
                'https://uguu.se/upload',
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = await response.json()
            const url = getUrl(result)

            if (!url) throw new Error('Uguu upload gagal')

            return url
        }
    },

    {
        name: 'TmpFiles',
        expired: 'Sesuai kebijakan server',

        upload: async file => {
            const form = new FormData()

            form.append('file', file.buffer, {
                filename: file.filename,
                contentType: file.mimetype
            })

            const response = await request(
                'https://tmpfiles.org/api/v1/upload',
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = await response.json()
            let url = getUrl(result)

            if (!url) throw new Error('TmpFiles upload gagal')

            url = url.replace(
                /^https:\/\/tmpfiles\.org\//,
                'https://tmpfiles.org/dl/'
            )

            return url
        }
    },

    {
        name: 'Termai',
        expired: 'Sesuai kebijakan server',

        upload: async file => {
            if (!global.termaiKey) {
                throw new Error('API Key Termai belum dikonfigurasi')
            }

            const form = new FormData()

            form.append('file', file.buffer, {
                filename: file.filename,
                contentType: file.mimetype
            })

            const response = await request(
                `https://c.termai.cc/api/upload?key=${encodeURIComponent(global.termaiKey)}`,
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = await response.json()
            const url = getUrl(result)

            if (!url) throw new Error(result?.message || 'Termai upload gagal')

            return url
        }
    }
]

// ======================================================
// HELPER URL
// ======================================================

function getUrl(data) {
    if (typeof data === 'string') {
        return /^https?:\/\//i.test(data.trim()) ? data.trim() : null
    }

    if (!data || typeof data !== 'object') return null

    const candidates = [
        data.url,
        data.link,
        data.path,
        data.download,
        data.data?.url,
        data.data?.link,
        data.files?.[0]?.url,
        data.files?.[0]?.link
    ]

    return candidates.find(value =>
        typeof value === 'string' && /^https?:\/\//i.test(value)
    ) || null
}

// ======================================================
// UPLOAD ALL
// ======================================================

async function uploadAll(file) {
    const settled = await Promise.allSettled(
        UPLOADERS.map(async uploader => ({
            host: uploader.name,
            url: await uploader.upload(file),
            expired: uploader.expired
        }))
    )

    const success = []
    const failed = []

    settled.forEach((result, index) => {
        if (result.status === 'fulfilled') {
            success.push(result.value)
        } else {
            failed.push({
                host: UPLOADERS[index].name,
                reason: result.reason?.message || 'Upload gagal'
            })

            console.error(
                `[TOURL ${UPLOADERS[index].name}]`,
                result.reason
            )
        }
    })

    return { success, failed }
}

// ======================================================
// FORMAT RESULT
// ======================================================

function makeResult(data, file) {
    const { success, failed } = data

    let output = success.length
        ? '☁️ *UPLOAD BERHASIL!*'
        : '❌ *UPLOAD GAGAL!*'

    output += `\n\n`
    output += `📁 *Nama file:* ${file.filename}\n`
    output += `📦 *Ukuran:* ${formatBytes(file.buffer.length)}\n`
    output += `📄 *Mimetype:* ${file.mimetype}\n`
    output += `✅ *Berhasil:* ${success.length}/${UPLOADERS.length}\n\n`

    output += `━━━━━━━━━━━━━━━━━━\n\n`

    for (const item of success) {
        output += `☁️ *${item.host}*\n`
        output += `⏳ Expired: ${item.expired}\n`
        output += `🔗 ${item.url}\n\n`
        output += `━━━━━━━━━━━━━━━━━━\n\n`
    }

    if (failed.length) {
        output += `⚠️ *Server gagal (${failed.length}):*\n`
        output += failed.map(item => item.host).join(', ')
    }

    return output.trim()
}

// ======================================================
// SEND INTERACTIVE MESSAGE
// ======================================================

async function sendUploadResult(conn, m, data, file) {
    const output = makeResult(data, file)

    const buttons = data.success.slice(0, 3).map((item, index) => ({
        name: 'cta_copy',
        buttonParamsJson: JSON.stringify({
            display_text: `📋 Salin Link ${item.host}`,
            id: `copy_${index}`,
            copy_code: item.url
        })
    }))

    if (!buttons.length) {
        return m.reply(output)
    }

    const content = {
        viewOnceMessage: {
            message: {
                messageContextInfo: {
                    deviceListMetadata: {},
                    deviceListMetadataVersion: 2
                },
                interactiveMessage:
                    proto.Message.InteractiveMessage.create({
                        body:
                            proto.Message.InteractiveMessage.Body.create({
                                text: output
                            }),

                        footer:
                            proto.Message.InteractiveMessage.Footer.create({
                                text: global.wm || 'RafiNotDev'
                            }),

                        header:
                            proto.Message.InteractiveMessage.Header.create({
                                title: '☁️ T O U R L',
                                hasMediaAttachment: false
                            }),

                        nativeFlowMessage:
                            proto.Message.InteractiveMessage.NativeFlowMessage.create({
                                buttons
                            })
                    })
            }
        }
    }

    const msg = generateWAMessageFromContent(
        m.chat,
        content,
        { quoted: m }
    )

    await conn.relayMessage(m.chat, msg.message, {
        messageId: msg.key.id
    })
}

// ======================================================
// HANDLER
// ======================================================

let handler = async (m, { conn }) => {
    try {
        await conn.sendMessage(m.chat, {
            react: {
                text: '⏳',
                key: m.key
            }
        })

        // Deteksi dan konversi format media.
        const file = await prepareFile(m)

        // Upload ke semua server.
        const data = await uploadAll(file)

        // Kirim hasil dan tombol.
        try {
            await sendUploadResult(conn, m, data, file)
        } catch (error) {
            console.error('[TOURL BUTTON ERROR]', error)
            await m.reply(makeResult(data, file))
        }

        await conn.sendMessage(m.chat, {
            react: {
                text: data.success.length ? '✅' : '❌',
                key: m.key
            }
        })

    } catch (error) {
        console.error('[TOURL ERROR]', error)

        await conn.sendMessage(m.chat, {
            react: {
                text: '❌',
                key: m.key
            }
        })

        await m.reply(`❌ *GAGAL!*\n\n${error.message}`)
    }
}

handler.help = ['tourl']
handler.tags = ['tools']
handler.command = ['tourl', 'upload']
handler.limit = true

export default handler