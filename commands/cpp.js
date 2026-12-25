/* TRESFOR-XD | .cpp — matching couples profile pictures.
   Fetches one couple image and splits it into left (male) and right
   (female) halves, so the pair always matches. */
const axios = require('axios');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SOURCES = [
    'https://api.waifu.pics/sfw/waifu',
    'https://api.waifu.pics/sfw/neko',
    'https://nekos.best/api/v2/waifu'
];

async function fetchCoupleImage() {
    for (const src of SOURCES) {
        try {
            const { data } = await axios.get(src, { timeout: 12000 });
            const url = data?.url || data?.results?.[0]?.url;
            if (!url) continue;
            const img = await axios.get(url, { responseType: 'arraybuffer', timeout: 20000 });
            const buf = Buffer.from(img.data);
            if (buf.length > 5000) return buf;
        } catch (_) {}
    }
    return null;
}

function splitHalves(buf) {
    return new Promise((resolve) => {
        const tmpDir = path.join(process.cwd(), 'tmp');
        fs.mkdirSync(tmpDir, { recursive: true });
        const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
        const input = path.join(tmpDir, `cpp_${stamp}_in`);
        const left = path.join(tmpDir, `cpp_${stamp}_male.jpg`);
        const right = path.join(tmpDir, `cpp_${stamp}_female.jpg`);
        fs.writeFileSync(input, buf);
        const run = (filter, out) => new Promise((res, rej) => {
            execFile('ffmpeg', ['-y', '-i', input, '-vf', filter, '-frames:v', '1', '-q:v', '3', out],
                { timeout: 20000 }, (err) => (err ? rej(err) : res()));
        });
        (async () => {
            try {
                // Square-crop center, then left half / right half, each
                // padded back to square profile size.
                const base = 'crop=min(iw\\,ih):min(iw\\,ih)';
                await run(`${base},crop=iw/2:ih:0:0,scale=720:720`, left);
                await run(`${base},crop=iw/2:ih:iw/2:0,scale=720:720`, right);
                resolve({ male: fs.readFileSync(left), female: fs.readFileSync(right) });
            } catch (_) {
                resolve(null);
            } finally {
                for (const f of [input, left, right]) { try { fs.unlinkSync(f); } catch (_) {} }
            }
        })();
    });
}

async function cppCommand(sock, chatId, message) {
    await sock.sendMessage(chatId, {
        text: '*💫 Fetching Couples Profile Pictures...*'
    }, { quoted: message });
    const buf = await fetchCoupleImage();
    if (!buf) {
        await sock.sendMessage(chatId, {
            text: '❌ Could not fetch couples pictures right now. Try *.cpp* again.'
        }, { quoted: message });
        return;
    }
    const halves = await splitHalves(buf);
    const male = halves?.male || buf;
    const female = halves?.female || buf;
    await sock.sendMessage(chatId, {
        image: male,
        caption: '👦 *Male Profile Picture*'
    }, { quoted: message });
    await sock.sendMessage(chatId, {
        image: female,
        caption: '👩 *Female Profile Picture*'
    }, { quoted: message });
}

module.exports = cppCommand;
