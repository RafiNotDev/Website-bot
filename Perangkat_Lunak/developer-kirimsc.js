import fs from 'fs'
import path from 'path'
import { execFile } from 'child_process'
import { promisify } from 'util'

const execFileAsync = promisify(execFile)

const handler = async (m, { conn, text }) => {
    const zipFileName = 'nih-scnya-ngab.zip'
    const zipPath = path.resolve(zipFileName)

    try {
        let user = await mention(false)
        if (!text) {
            return replyt('Tag Atau Reply Target!', m.chat)
        }
        if (!user) {
            return replyt('Nomor target tidak valid!', m.chat)
        }
        

        if (fs.existsSync(zipPath)) {
            fs.unlinkSync(zipPath)
        }

        await conn.sendMessage(m.chat, {
            text: '⏳ Sedang membuat backup source Rafibot...'
        }, { quoted: m })

        const excludes = [
            'node_modules',
            'node_modules/*',
            'tmp',
            'tmp/*',
            'Cache',
            'Cache/*',
            '.git',
            '.git/*',
            zipFileName
        ]

        const args = [
            '-r',
            zipPath,
            '.',
            '-x',
            ...excludes
        ]

        await execFileAsync('zip', args, {
            cwd: process.cwd(),
            maxBuffer: 20 * 1024 * 1024
        })

        if (!fs.existsSync(zipPath)) {
            throw new Error('File ZIP tidak ditemukan!')
        }

        const stats = fs.statSync(zipPath)

        if (stats.size <= 0) {
            throw new Error('File ZIP kosong!')
        }

        const fileBuffer = fs.readFileSync(zipPath)

        await conn.sendMessage(user,
            {
                document: fileBuffer,
                mimetype: 'application/zip',
                fileName: zipFileName,
                caption:
                    `✅ BACKUP RAFIBOT BERHASIL\n\n` +
                    `📦 Nama: ${zipFileName}\n` +
                    `💾 Ukuran: ${(stats.size / 1024 / 1024).toFixed(2)} MB\n\n` +
                    `📁 Folder yang tidak disertakan:\n` +
                    `- node_modules\n` +
                    `- tmp\n` +
                    `- Cache\n` +
                    `- .git`
            },
            { quoted: m }
        )

        await conn.sendMessage(m.chat, {
            text: '✅ Backup berhasil dibuat dan dikirim ke owner!'
        }, { quoted: m })

    } catch (error) {
        console.error('[BACKUP ERROR]', error)

        await conn.sendMessage(m.chat, {
            text: `❌ BACKUP GAGAL!\n\n${error?.message || error}`
        }, { quoted: m })

    } finally {
        try {
            if (fs.existsSync(zipPath)) {
                fs.unlinkSync(zipPath)
            }
        } catch (error) {
            console.error('[BACKUP CLEANUP]', error)
        }
    }
}

handler.help = ['kirimsc']
handler.tags = ['developer']
handler.command = ['kirimsc']
handler.developer = true

export default handler