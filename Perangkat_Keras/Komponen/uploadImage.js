
import fetch from 'node-fetch'
import FormData from 'form-data'
import { fileTypeFromBuffer } from 'file-type'

const TIMEOUT = 120000

async function request(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(TIMEOUT)
    })

    if (!response.ok) {
        const error = await response.text().catch(() => '')
        throw new Error(`HTTP ${response.status}: ${error.slice(0, 200)}`)
    }

    return response
}

function getUrl(data) {
    if (typeof data === 'string') {
        const value = data.trim()
        return /^https?:\/\//i.test(value) ? value : null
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
        typeof value === 'string' &&
        /^https?:\/\//i.test(value)
    ) || null
}

function createForm(field, buffer, filename, extra = {}) {
    const form = new FormData()

    for (const [key, value] of Object.entries(extra)) {
        form.append(key, value)
    }

    form.append(field, buffer, {
        filename,
        contentType: 'application/octet-stream'
    })

    return form
}

// ======================================================
// UPLOADERS - PONE MENJADI PRIORITAS PERTAMA
// ======================================================

const UPLOADERS = [
    {
        name: 'Pone',
        expired: 'Permanen',
        upload: async (buffer, filename) => {
            const form = createForm('files[]', buffer, filename)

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

            if (!url) throw new Error('Respons Pone tidak valid')

            return url
        }
    },

    {
        name: 'Catbox',
        expired: 'Permanen',
        upload: async (buffer, filename) => {
            const form = createForm(
                'fileToUpload',
                buffer,
                filename,
                { reqtype: 'fileupload' }
            )

            const response = await request(
                'https://catbox.moe/user/api.php',
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = (await response.text()).trim()
            const url = getUrl(result)

            if (!url) throw new Error(result || 'Catbox gagal')

            return url
        }
    },

    {
        name: 'Litterbox',
        expired: '1 jam',
        upload: async (buffer, filename) => {
            const form = createForm(
                'fileToUpload',
                buffer,
                filename,
                {
                    reqtype: 'fileupload',
                    time: '1h'
                }
            )

            const response = await request(
                'https://litterbox.catbox.moe/resources/internals/api.php',
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = (await response.text()).trim()
            const url = getUrl(result)

            if (!url) throw new Error(result || 'Litterbox gagal')

            return url
        }
    },

    {
        name: '0x0.st',
        expired: 'Sesuai kebijakan server',
        upload: async (buffer, filename) => {
            const form = createForm('file', buffer, filename)

            const response = await request(
                'https://0x0.st',
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = (await response.text()).trim()
            const url = getUrl(result)

            if (!url) throw new Error(result || '0x0.st gagal')

            return url
        }
    },

    {
        name: 'Qu.ax',
        expired: 'Sesuai kebijakan server',
        upload: async (buffer, filename) => {
            const form = createForm('files[]', buffer, filename)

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

            if (!url) throw new Error('Qu.ax gagal')

            return url
        }
    },

    {
        name: 'Uguu',
        expired: 'Sesuai kebijakan server',
        upload: async (buffer, filename) => {
            const form = createForm('files[]', buffer, filename)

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

            if (!url) throw new Error('Uguu gagal')

            return url
        }
    },

    {
        name: 'TmpFiles',
        expired: 'Sesuai kebijakan server',
        upload: async (buffer, filename) => {
            const form = createForm('file', buffer, filename)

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

            if (!url) throw new Error('TmpFiles gagal')

            url = url.replace(
                /^https:\/\/tmpfiles\.org\//i,
                'https://tmpfiles.org/dl/'
            )

            return url
        }
    },

    {
        name: 'Termai',
        expired: 'Sesuai kebijakan server',
        enabled: () => Boolean(global.termaiKey),
        upload: async (buffer, filename) => {
            const form = createForm('file', buffer, filename)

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

            if (!url) {
                throw new Error(result?.message || 'Termai gagal')
            }

            return url
        }
    },

    {
        name: 'Kappa',
        expired: 'Tidak diketahui',
        enabled: () => Boolean(global.kappaUploadUrl),
        upload: async (buffer, filename) => {
            const form = createForm('file', buffer, filename)

            const response = await request(
                global.kappaUploadUrl,
                {
                    method: 'POST',
                    body: form,
                    headers: form.getHeaders()
                }
            )

            const result = await response.json()
            const url = getUrl(result)

            if (!url) throw new Error('Kappa gagal')

            return url
        }
    }
]

// ======================================================
// MAIN FUNCTION
// ======================================================

export default async function uploadImage(buffer) {
    if (!Buffer.isBuffer(buffer) || !buffer.length) {
        throw new Error('Buffer gambar kosong atau tidak valid.')
    }

    const detected = await fileTypeFromBuffer(buffer).catch(() => null)

    if (!detected?.mime?.startsWith('image/')) {
        throw new Error('File bukan gambar yang valid.')
    }

    const filename = `rafibot-${Date.now()}.${detected.ext || 'jpg'}`
    const errors = []

    for (const uploader of UPLOADERS) {
        if (uploader.enabled && !uploader.enabled()) continue

        try {
            console.log(`[UPLOAD IMAGE] Mencoba ${uploader.name}...`)

            const url = await uploader.upload(buffer, filename)

            if (!/^https?:\/\//i.test(url)) {
                throw new Error('URL tidak valid')
            }

            console.log(
                `[UPLOAD IMAGE] Berhasil: ${uploader.name}`
            )

            return url

        } catch (error) {
            const reason = error?.message || String(error)

            errors.push(`${uploader.name}: ${reason}`)

            console.error(
                `[UPLOAD IMAGE] ${uploader.name} gagal:`,
                reason
            )
        }
    }

    throw new Error(
        'Semua server upload gagal!\n\n' +
        errors.join('\n')
    )
}
