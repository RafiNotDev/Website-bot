import { promises as fs } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

let moduleDir = dirname(fileURLToPath(import.meta.url))
if (typeof globalThis.__dirname === 'function') {
    try {
        moduleDir = globalThis.__dirname(import.meta.url) || moduleDir
    } catch {
        // Gunakan lokasi modul ESM jika helper global tidak tersedia.
    }
}
const cacheDir = resolve(moduleDir, '../../Cache/Sampah')

/**
 * Jalankan FFmpeg dan simpan hasil sementara ke Cache/Sampah.
 * @param {Buffer|Uint8Array} buffer
 * @param {string[]} args
 * @param {string} ext
 * @param {string} ext2
 * @returns {Promise<{data: Buffer, filename: string, delete: () => Promise<void>} >}
 */
function ffmpeg(buffer, args = [], ext = 'bin', ext2 = 'out') {
    return new Promise(async (resolvePromise, rejectPromise) => {
        let inputPath
        let outputPath
        let child
        let settled = false

        const fail = async (error) => {
            if (settled) return
            settled = true
            await Promise.allSettled([
                inputPath ? fs.unlink(inputPath) : Promise.resolve(),
                outputPath ? fs.unlink(outputPath) : Promise.resolve()
            ])
            rejectPromise(error instanceof Error ? error : new Error(String(error)))
        }

        try {
            if (!Buffer.isBuffer(buffer) && !(buffer instanceof Uint8Array)) {
                throw new TypeError('Input FFmpeg harus berupa Buffer atau Uint8Array')
            }
            if (!buffer.length) throw new Error('Input FFmpeg kosong')

            await fs.mkdir(cacheDir, { recursive: true })
            const safeExt = String(ext || 'bin').replace(/[^a-z0-9]/gi, '') || 'bin'
            const safeOutExt = String(ext2 || 'out').replace(/[^a-z0-9]/gi, '') || 'out'
            const base = randomUUID()
            inputPath = join(cacheDir, `${base}.input.${safeExt}`)
            outputPath = join(cacheDir, `${base}.output.${safeOutExt}`)
            await fs.writeFile(inputPath, buffer)

            const ffmpegArgs = [
                '-hide_banner',
                '-loglevel', 'error',
                '-y',
                '-i', inputPath,
                ...args,
                outputPath
            ]

            child = spawn('ffmpeg', ffmpegArgs, { stdio: ['ignore', 'ignore', 'pipe'] })
            let stderr = ''
            child.stderr?.on('data', chunk => {
                stderr += chunk.toString()
                if (stderr.length > 12000) stderr = stderr.slice(-12000)
            })

            child.once('error', fail)
            child.once('close', async (code, signal) => {
                if (settled) return
                if (code !== 0) {
                    const reason = stderr.trim() || `FFmpeg berhenti dengan code ${code}${signal ? ` (signal ${signal})` : ''}`
                    await fail(new Error(reason))
                    return
                }

                try {
                    const data = await fs.readFile(outputPath)
                    await fs.unlink(inputPath).catch(() => {})
                    settled = true
                    resolvePromise({
                        data,
                        filename: outputPath,
                        async delete() {
                            await fs.unlink(outputPath).catch(error => {
                                if (error?.code !== 'ENOENT') throw error
                            })
                        }
                    })
                } catch (error) {
                    await fail(error)
                }
            })
        } catch (error) {
            await fail(error)
        }
    })
}

/** Convert audio menjadi audio Opus untuk WhatsApp. */
function toPTT(buffer, ext = 'bin') {
    return ffmpeg(buffer, [
        '-vn',
        '-c:a', 'libopus',
        '-b:a', '128k',
        '-vbr', 'on',
        '-compression_level', '10'
    ], ext, 'ogg')
}

/** Convert audio menjadi file Opus. */
function toAudio(buffer, ext = 'bin') {
    return ffmpeg(buffer, [
        '-vn',
        '-c:a', 'libopus',
        '-b:a', '128k',
        '-vbr', 'on',
        '-compression_level', '10'
    ], ext, 'opus')
}

/** Convert video menjadi MP4 H.264/AAC. */
function toVideo(buffer, ext = 'bin') {
    return ffmpeg(buffer, [
        '-c:v', 'libx264',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-ar', '44100',
        '-crf', '32',
        '-preset', 'veryfast',
        '-movflags', '+faststart'
    ], ext, 'mp4')
}

export { toAudio, toPTT, toVideo, ffmpeg }
