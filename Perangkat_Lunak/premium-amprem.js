import fetch from 'node-fetch'

let handler = async (m, { conn, text, args }) => {
    const command = args[0]

    if (!['-kirimlink', '-verif', '-verifikasi'].includes(command)) {
        return m.reply(
            'Penggunaan Salah\n\n' +
            '.amprem -kirimlink email\n' +
            '.amprem -verif email|link verifikasi'
        )
    }

    // ==============================
    // KIRIM LINK VERIFIKASI
    // ==============================
    if (command === '-kirimlink') {
        const email = args[1]?.trim()

        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            return m.reply('Format Emailnya Salah!!')

        try {
            const result = await kirimlink(email)

            if (!result?.status)
                return m.reply('Maaf Rest Apinya Lagi Error')

            const chat = result.result?.message || '-'

            const pesan = `Email: ${result.result?.email || email}
Pesan: ${chat}

Habis itu salin linknya.
Ketik:
.amprem -verif email|link verifikasi`

            return m.reply(pesan)
        } catch (e) {
            console.error('Error kirimlink:', e)
            return m.reply('Terjadi kesalahan saat menghubungi API.')
        }
    }

    // ==============================
    // VERIFIKASI EMAIL
    // ==============================
    if (command === '-verif' || command === '-verifikasi') {
        // Ambil sisa teks setelah command
        const input = text.trim().slice(command.length).trim()

        if (!input.includes('|'))
            return m.reply(
                'Format Salah!\n\n' +
                'Contoh:\n' +
                '.amprem -verif email|link verifikasi'
            )

        const separator = input.indexOf('|')
        const email = input.slice(0, separator).trim()
        const link = input.slice(separator + 1).trim()

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
            return m.reply('Format Emailnya Salah!!')

        if (!link)
            return m.reply('Link verifikasi tidak boleh kosong!')

        try {
            const result = await verifikasi(email, link)

            if (!result?.status)
                return m.reply('Maaf Rest Apinya Lagi Error')

            const data = result.result || {}
            const features = Array.isArray(data.features)
                ? data.features.join('\n- ')
                : JSON.stringify(data.features ?? '-', null, 2)

            const pesan = `Email: ${data.email || email}
Pesan: ${data.message || '-'}
Status: ${data.membershipStatus || '-'}
Fitur: \n${features || '-'}`

            return m.reply(pesan)
        } catch (e) {
            console.error('Error verifikasi:', e)
            return m.reply('Terjadi kesalahan saat menghubungi API.')
        }
    }
}

handler.help = ['amprem']
handler.tags = ['premium']
handler.command = /^amprem$/i
handler.premium = true
handler.daftar = true
export default handler

// ==============================
// REQUEST KIRIM LINK
// ==============================
async function kirimlink(email) {
    const url = `https://api-cloud.my.id/premium/ampremv3?action=send&email=${encodeURIComponent(email)}`
    const response = await fetch(url)
    return await response.json()
}

// ==============================
// REQUEST VERIFIKASI
// ==============================
async function verifikasi(email, link) {
    const url = `https://api-cloud.my.id/premium/ampremv3?action=verify&email=${encodeURIComponent(email)}&link=${encodeURIComponent(link)}`
    const response = await fetch(url)
    return await response.json()
}