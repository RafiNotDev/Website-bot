
const accJobs = new Map();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

let handler = async (m, { conn, args }) => {
    const groupId = m.chat;
    const command = (args[0] || '').toLowerCase();
    const option = args[1];

    const reply = text => replyt(text, m.chat, m);

    // ==============================
    // STOP PROSES MASSAL
    // ==============================
    if (command === 'stop') {
        const job = accJobs.get(groupId);

        if (!job) {
            return reply('Tidak ada proses ACC yang sedang berjalan.');
        }

        job.cancelled = true;
        return reply('⏳ Permintaan pembatalan diterima.');
    }

    // ==============================
    // AMBIL DAFTAR REQUEST
    // ==============================
    let requests;

    try {
        requests = await conn.groupRequestParticipantsList(groupId);
    } catch (e) {
        return reply(`Gagal mengambil daftar permintaan:\n${e.message}`);
    }

    // ==============================
    // DAFTAR SINGLE SELECT
    // ==============================
    if (command === 'daftar') {
        if (!requests.length) {
            return reply('Tidak ada permintaan bergabung.');
        }

        const terima = [];
        const tolak = [];

        for (let i = 0; i < requests.length; i++) {
            const user = requests[i];
            const jid = user.jid;
            const nomor = (
                user.phone_number || jid.split('@')[0]
            ).split('@')[0];

            const date = new Intl.DateTimeFormat('id-ID', {
                dateStyle: 'medium',
                timeStyle: 'short'
            }).format(new Date(user.request_time * 1000));

            terima.push({
                title: `Member #${i + 1}`,
                description: `${nomor} | ${date}`,
                id: `.acc approve ${jid}`
            });

            tolak.push({
                title: `Member #${i + 1}`,
                description: `${nomor} | ${date}`,
                id: `.acc reject ${jid}`
            });
        }

        const sections = [
            {
                title: `TERIMA MEMBER (${terima.length})`,
                rows: terima
            },
            {
                title: `TOLAK MEMBER (${tolak.length})`,
                rows: tolak
            }
        ];

        // KIRIM SINGLE SELECT TANPA ALLFUNCTION
        try {
            return await conn.sendMessage(groupId, {
                text:
                    `*DAFTAR PERMINTAAN MEMBER*\n\n` +
                    `Total permintaan: ${requests.length}\n\n` +
                    `Pilih kelompok tindakan, kemudian pilih member yang ingin diproses.`,
                footer: global.setting?.namabot || 'ACC Manager',
                interactiveButtons: [
                    {
                        name: 'single_select',
                        buttonParamsJson: JSON.stringify({
                            title: 'PILIH MEMBER',
                            sections
                        })
                    }
                ]
            }, {
                quoted: m
            });
        } catch (e) {
            console.error('Single Select Error:', e);
            return reply(`Gagal mengirim daftar pilihan:\n${e.message}`);
        }
    }

    // ==============================
    // VALIDASI COMMAND
    // ==============================
    if (!['approve', 'reject'].includes(command)) {
        return reply(
            `*MENU ACC MEMBER*\n\n` +
            `• .acc daftar\n` +
            `• .acc approve 100\n` +
            `• .acc approve semua\n` +
            `• .acc reject 100\n` +
            `• .acc reject semua\n` +
            `• .acc stop`
        );
    }

    // ==============================
    // PROSES SATU MEMBER DARI LIST
    // ==============================
    if (option && option.includes('@')) {
        const user = requests.find(v => v.jid === option);

        if (!user) {
            return reply(
                'Permintaan member sudah tidak tersedia atau sudah diproses.'
            );
        }

        try {
            const result = await conn.groupRequestParticipantsUpdate(
                groupId,
                [user.jid],
                command
            );

            const status = result?.[0]?.status;

            return reply(
                `*${command === 'approve' ? 'MEMBER DITERIMA' : 'MEMBER DITOLAK'}*\n\n` +
                `• Nomor: ${user.phone_number || user.jid}\n` +
                `• Status: ${status === 'success' ? 'Berhasil' : status || 'Gagal'}`
            );
        } catch (e) {
            return reply(`Gagal memproses member:\n${e.message}`);
        }
    }

    // ==============================
    // PROSES MASSAL
    // ==============================
    if (!option) {
        return reply('Masukkan jumlah member atau gunakan *semua*.');
    }

    const limit = option.toLowerCase() === 'semua'
        ? requests.length
        : Number(option);

    if (!Number.isSafeInteger(limit) || limit < 1) {
        return reply('Jumlah harus berupa angka positif atau semua.');
    }

    const participants = requests.slice(0, limit);

    if (!participants.length) {
        return reply('Tidak ada permintaan member yang tersedia.');
    }

    if (accJobs.has(groupId)) {
        return reply('Masih ada proses berjalan. Gunakan *.acc stop*.');
    }

    const job = {
        cancelled: false
    };

    accJobs.set(groupId, job);

    let success = 0;
    let failed = 0;
    let processed = 0;

    try {
        await reply(
            `*MEMULAI ${command.toUpperCase()}*\n\n` +
            `• Target: ${participants.length}\n` +
            `• Berhasil: 0\n` +
            `• Gagal: 0\n\n` +
            `Ketik *.acc stop* untuk membatalkan.`
        );

        for (const user of participants) {
            if (job.cancelled) break;

            try {
                const result = await conn.groupRequestParticipantsUpdate(
                    groupId,
                    [user.jid],
                    command
                );

                if (result?.[0]?.status === 'success') {
                    success++;
                } else {
                    failed++;
                }
            } catch (e) {
                failed++;
                console.error('ACC Error:', e);
            }

            processed++;

            await sleep(300);
        }
    } finally {
        if (accJobs.get(groupId) === job) {
            accJobs.delete(groupId);
        }
    }

    return reply(
        `*LAPORAN ${command.toUpperCase()}*\n\n` +
        `• Status: ${job.cancelled ? 'DIBATALKAN' : 'SELESAI'}\n` +
        `• Total target: ${participants.length}\n` +
        `• Diproses: ${processed}\n` +
        `• Berhasil: ${success}\n` +
        `• Gagal: ${failed}\n` +
        `• Belum diproses: ${participants.length - processed}`
    );
};

handler.help = ['acc'];
handler.tags = ['group'];
handler.command = /^acc$/i;
handler.group = true;
handler.admin = true;
handler.botAdmin = true;

export default handler;
