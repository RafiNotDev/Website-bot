import fetch from 'node-fetch'

/* ================= ANTI LOAD DOBEL ================= */
if (!global.autosholatLoaded) {
    global.autosholatLoaded = true
    console.log('✅ Autosholat scheduler loaded')
}

/* ================= CONFIG ================= */
const SOURCE_URL = 'https://kemenag.go.id/'
const THUMBNAIL = 'https://raw.githubusercontent.com/hamm-r/uploader/main/1780397442761-426.jpg'

const AUDIO_ADZAN = {
    Subuh: 'https://raw.githubusercontent.com/hamm-r/uploader/main/1778882820327-470.mp3',
    Default: 'https://raw.githubusercontent.com/hamm-r/uploader/main/1778882918734-987.mp3'
}

const DEFAULT_CLOSE_DURATION = 5
const DEFAULT_FRIDAY_DURATION = 60
const DEFAULT_FRIDAY_START = '11:00'
const CHECK_INTERVAL = 30 * 1000
const TOLERANSI = 90

/* ================= STATE ================= */
const cacheJadwal = {}
const sholatLock = new Set()
const audioCache = {}

function getNow() {
    return new Date(new Date().toLocaleString('en-US', {
        timeZone: 'Asia/Jakarta'
    }))
}

function getDateKey(now = getNow()) {
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function getMinuteOfDay(time) {
    if (!/^\d{2}:\d{2}$/.test(time || '')) return null
    const [h, m] = time.split(':').map(Number)
    if (h > 23 || m > 59) return null
    return h * 60 + m
}

function formatTime(totalMinutes) {
    totalMinutes = ((totalMinutes % 1440) + 1440) % 1440
    const h = Math.floor(totalMinutes / 60)
    const m = totalMinutes % 60
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

function isFriday(now = getNow()) {
    return now.getDay() === 5
}

function isWithinWindow(now, start, duration) {
    const current = now.getHours() * 60 + now.getMinutes()
    const startMin = getMinuteOfDay(start)
    if (startMin === null) return false

    const endMin = startMin + duration

    if (endMin <= 1440) {
        return current >= startMin && current < endMin
    }

    return current >= startMin || current < endMin - 1440
}

/* ================= FETCH ================= */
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
        return Buffer.from(await res.arrayBuffer())
    } finally {
        clearTimeout(timer)
    }
}

/* ================= PREVIEW ================= */
async function sendSholatPreview(conn, id, text) {
    try {
        const thumb = await fetchBuffer(THUMBNAIL)
        const invisible = '\u200B'.repeat(400)

        await conn.sendMessage(id, {
            text: `${SOURCE_URL}${invisible}\n\n${text}`,
            linkPreview: {
                'matched-text': SOURCE_URL,
                matchedText: SOURCE_URL,
                canonicalUrl: SOURCE_URL,
                title: setting.namabot,
                description: 'Pengingat Sholat • Waku Waku 🕌',
                previewType: 0,
                jpegThumbnail: thumb,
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
        console.log('[Autosholat] Preview gagal:', e.message)
        await conn.sendMessage(id, { text }).catch(() => {})
    }
}

/* ================= AUDIO ADZAN ================= */
async function getAudioAdzan(nama) {
    const url = nama === 'Subuh'
        ? AUDIO_ADZAN.Subuh
        : AUDIO_ADZAN.Default

    if (audioCache[url]) return audioCache[url]

    try {
        const buffer = await fetchBuffer(url)
        if (!buffer || buffer.length < 1000) return null

        audioCache[url] = {
            buffer,
            mimetype: 'audio/mpeg',
            ptt: false
        }

        return audioCache[url]
    } catch (e) {
        console.log('[Autosholat] Audio gagal:', e.message)
        return null
    }
}

async function sendAdzan(conn, id, nama) {
    const audio = await getAudioAdzan(nama)

    if (!audio?.buffer) {
        await conn.sendMessage(id, {
            text: '⚠️ Audio adzan gagal dimuat.'
        }).catch(() => {})
        return
    }

    await conn.sendMessage(id, {
        audio: audio.buffer,
        mimetype: audio.mimetype,
        ptt: audio.ptt
    }).catch(e => {
        console.log('[Autosholat] Kirim audio gagal:', e.message)
    })
}

/* ================= JADWAL ================= */
async function getJadwal(kota = 'jakarta') {
    const today = getDateKey()
    if (cacheJadwal[kota]?.date === today) {
        return cacheJadwal[kota].data
    }

    const cityMap = {
        jakarta: '1301',
        bandung: '1219',
        surabaya: '1631',
        yogyakarta: '1505',
        bekasi: '1204',
        sawahlunto: '0318',
        padang: '0314',
        painan: '0308'
    }

    try {
        const id = cityMap[kota.toLowerCase()] || '1301'
        const url = `https://api.myquran.com/v2/sholat/jadwal/${id}/${today}`

        const res = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0',
                Accept: 'application/json'
            }
        })

        if (!res.ok) throw new Error(`API jadwal gagal ${res.status}`)

        const json = await res.json()
        const d = json?.data?.jadwal
        if (!d) throw new Error('Jadwal kosong')

        const hasil = {
            Fajr: d.subuh,
            Dhuhr: d.dzuhur,
            Asr: d.ashar,
            Maghrib: d.maghrib,
            Isha: d.isya
        }

        cacheJadwal[kota] = {
            date: today,
            data: hasil
        }

        return hasil
    } catch (e) {
        console.log('[Autosholat] Jadwal error:', e.message)
        return null
    }
}

/* ================= AKURASI WAKTU ================= */
function isNowMatch(waktu) {
    if (!waktu) return false

    const now = getNow()
    const [h, m] = waktu.split(':').map(Number)

    const target = new Date(now)
    target.setHours(h, m, 0, 0)

    const diff = (now - target) / 1000
    return diff >= 0 && diff <= TOLERANSI
}

/* ================= TUTUP / BUKA GRUP ================= */
async function closeGroup(conn, id) {
    try {
        await conn.groupSettingUpdate(id, 'announcement')
        return true
    } catch (e) {
        console.log(`[Autosholat] Gagal tutup grup ${id}:`, e.message)
        return false
    }
}

async function openGroup(conn, id) {
    try {
        await conn.groupSettingUpdate(id, 'not_announcement')
        return true
    } catch (e) {
        console.log(`[Autosholat] Gagal buka grup ${id}:`, e.message)
        return false
    }
}

/* ================= FRIDAY ENGINE ================= */
async function handleFriday(conn, id, chat, now) {
    const start = chat.jumatMulai || DEFAULT_FRIDAY_START
    const duration = Number(chat.durasiJumat) || DEFAULT_FRIDAY_DURATION
    const within = isFriday(now) && isWithinWindow(now, start, duration)

    if (within) {
        if (!chat.jumatClosed) {
            const success = await closeGroup(conn, id)

            if (success) {
                chat.jumatClosed = true
                chat.jumatTutupSampai = Date.now() + duration * 60 * 1000

                await sendSholatPreview(
                    conn,
                    id,
                    `🕌 *Waktu Sholat Jumat*\n\n` +
                    `Grup ditutup sementara.\n` +
                    `⏰ ${start} - ${formatTime(getMinuteOfDay(start) + duration)} WIB\n` +
                    `⏳ Durasi: ${duration} menit`
                )
            }
        }
        return true
    }

    // Buka kembali grup setelah durasi Jumat berakhir
    if (chat.jumatClosed && Date.now() >= (chat.jumatTutupSampai || 0)) {
        const success = await openGroup(conn, id)

        if (success) {
            chat.jumatClosed = false
            chat.jumatTutupSampai = 0

            await conn.sendMessage(id, {
                text: '✨ Grup dibuka kembali.\nSemoga ibadah Sholat Jumat diterima 🤲'
            }).catch(() => {})
        }
    }

    return false
}

/* ================= MAIN SCHEDULER ================= */
async function runAutosholat() {
    const conn = global.conn
    const chats = global.db?.data?.chats
    if (!conn || !chats) return

    const now = getNow()
    const today = getDateKey(now)

    for (const [id, chat] of Object.entries(chats)) {
        if (!chat) continue
        if (!(chat.autosholat || chat.autoSholat)) continue
        if (!id.endsWith('@g.us')) continue

        try {
            // Default database settings
            if (chat.durasiTutup == null)
    chat.durasiTutup = DEFAULT_CLOSE_DURATION

            if (chat.durasiJumat == null)
    chat.durasiJumat = DEFAULT_FRIDAY_DURATION

            if (chat.jumatMulai == null)
    chat.jumatMulai = DEFAULT_FRIDAY_START

            // Jumat prioritas agar auto-open sholat tidak membuka grup di tengah Jumat
            const fridayActive = await handleFriday(conn, id, chat, now)
            if (fridayActive) continue
            if (chat.jumatClosed) continue

            // Buka grup jika waktu penutupan sholat telah selesai
            if (chat.isClosed && Date.now() >= (chat.tutupSampai || 0)) {
                const success = await openGroup(conn, id)

                if (success) {
                    chat.isClosed = false
                    chat.tutupSampai = 0

                    await conn.sendMessage(id, {
                        text: '✨ Grup dibuka kembali.'
                    }).catch(() => {})
                }
            }

            const kota = chat.kota || global.daerah
            const jadwal = await getJadwal(kota)
            if (!jadwal) continue

            const sholatMap = {
                Subuh: jadwal.Fajr,
                Dzuhur: jadwal.Dhuhr,
                Ashar: jadwal.Asr,
                Maghrib: jadwal.Maghrib,
                Isya: jadwal.Isha
            }

            for (const [nama, waktu] of Object.entries(sholatMap)) {
                if (!isNowMatch(waktu)) continue

                const lockKey = `${today}-${id}-${nama}`
                if (sholatLock.has(lockKey)) continue

                sholatLock.add(lockKey)

                const durasi = Math.max(1, Number(chat.durasiTutup) || DEFAULT_CLOSE_DURATION)

                const success = await closeGroup(conn, id)
                if (!success) continue

                chat.isClosed = true
                chat.tutupSampai = Date.now() + durasi * 60 * 1000

                await sendSholatPreview(
                    conn,
                    id,
                    `🕌 *Adzan ${nama}*\n\n` +
                    `⏰ ${waktu} WIB\n` +
                    `📍 ${kota}\n\n` +
                    `Mari tunaikan sholat 🤲\n` +
                    `🚫 Grup ditutup selama ${durasi} menit.`
                )

                await sendAdzan(conn, id, nama)
                break
            }
        } catch (e) {
            console.error(`[Autosholat] Error ${id}:`, e.message)
        }
    }
}

/* ================= INTERVAL ================= */
if (!global.autosholatInterval) {
    global.autosholatInterval = setInterval(() => {
        runAutosholat().catch(e =>
            console.error('[Autosholat Scheduler]', e)
        )
    }, CHECK_INTERVAL)

    // Jalankan juga langsung saat plugin dimuat
    runAutosholat().catch(e =>
        console.error('[Autosholat Initial Run]', e)
    )
}

/* ================= ANTI BYPASS ================= */
export async function before(m, { isAdmin, isOwner }) {
    try {
        if (!m.isGroup) return

        const chat = global.db?.data?.chats?.[m.chat]
        if (!(chat?.autosholat || chat?.autoSholat)) return

        if ((chat.isClosed || chat.jumatClosed) && !isAdmin && !isOwner) {
            await m.delete().catch(() => {})
        }
    } catch {}
}

/* ================= COMMAND ================= */
const handler = async (m, { args, command }) => {
    const chat = global.db.data.chats[m.chat]
    const type = (args[0] || '').toLowerCase()

    // ON / OFF / STATUS
    if (['autosholat', 'autosolat', 'ats'].includes(command)) {
        if (type === 'on') {
            chat.autosholat = true
            return m.reply(`🕌 Autosholat berhasil diaktifkan.\n\nStatus: ${(chat.autosholat || chat.autoSholat) ? 'Aktif ✅' : 'Mati ❌'}
Kota: ${chat.kota || 'jakarta'}
Durasi tutup sholat: ${chat.durasiTutup || DEFAULT_CLOSE_DURATION} menit
Jumat mulai: ${chat.jumatMulai || DEFAULT_FRIDAY_START}
Durasi Jumat: ${chat.durasiJumat || DEFAULT_FRIDAY_DURATION} menit
Status grup: ${chat.isClosed || chat.jumatClosed ? 'Ditutup 🔒' : 'Terbuka 🔓'}`)
        }

        if (type === 'off') {
            chat.autosholat = false
            chat.autoSholat = false
            chat.isClosed = false
            chat.jumatClosed = false
            chat.tutupSampai = 0
            chat.jumatTutupSampai = 0

            await openGroup(global.conn, m.chat)

            return m.reply('❌ Autosholat dimatikan.')
        }

        if (type === 'status') {
            return m.reply(
`🕌 *STATUS AUTOSHOLAT*

Status: ${(chat.autosholat || chat.autoSholat) ? 'Aktif ✅' : 'Mati ❌'}
Kota: ${chat.kota || global.daerah}
Durasi tutup sholat: ${chat.durasiTutup || DEFAULT_CLOSE_DURATION} menit
Jumat mulai: ${chat.jumatMulai || DEFAULT_FRIDAY_START}
Durasi Jumat: ${chat.durasiJumat || DEFAULT_FRIDAY_DURATION} menit
Status grup: ${chat.isClosed || chat.jumatClosed ? 'Ditutup 🔒' : 'Terbuka 🔓'}`
            )
        }

        // Atur durasi tutup saat sholat
        if (type === 'setdurasi') {
            const n = Number(args[1])
            if (!Number.isInteger(n) || n < 1 || n > 1440)
                return m.reply('Contoh: .autosholat setdurasi 5\nMinimal 1, maksimal 1440 menit.')

            chat.durasiTutup = n
            return m.reply(`✅ Durasi penutupan sholat diatur ${n} menit.`)
        }

        // Atur durasi tutup Jumat
        if (type === 'setjumat') {
            const n = Number(args[1])
            if (!Number.isInteger(n) || n < 1 || n > 1440)
                return m.reply('Contoh: .autosholat setjumat 60\nMinimal 1, maksimal 1440 menit.')

            chat.durasiJumat = n
            return m.reply(`✅ Durasi penutupan Jumat diatur ${n} menit.`)
        }

        // Atur jam mulai Jumat
        if (type === 'setwaktuJumat') {
            const waktu = args[1]
            if (getMinuteOfDay(waktu) === null)
                return m.reply('Format waktu salah.\nContoh: .autosholat setwaktuJumat 11:00')

            chat.jumatMulai = waktu
            return m.reply(`✅ Penutupan Jumat dimulai pukul ${waktu} WIB.`)
        }

        return m.reply(
`🕌 *AUTOSHOLAT MENU*

.autosholat on
.autosholat off
.autosholat status
.autosholat setdurasi 5
.autosholat setjumat 60
.autosholat setwaktuJumat 11:00
.setkota jakarta

*Pengaturan:*
• setdurasi — durasi tutup sholat (menit)
• setjumat — durasi tutup Jumat (menit)
• setwaktuJumat — jam mulai tutup Jumat`
        )
    } else if (command === 'setkota') {
        const kota = args[0]?.toLowerCase()
        if (!kota)
            return m.reply('Contoh: .setkota bandung')

        chat.kota = kota
        return m.reply(`📍 Kota jadwal sholat diatur ke *${kota}*.`)
    } else return
}

handler.command = /^(autosholat|autosolat|ats|setkota)$/i
handler.group = true
handler.admin = true
handler.botAdmin = true

export default handler