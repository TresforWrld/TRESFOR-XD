/* ============================================================================
 * TRESFOR-XD | commands/jawadUtil.js
 * Real implementations for the JAWAD-MD-style utility commands that used to
 * be stubs in commands/extraCommands.js (pindl, surah, praytime, caption,
 * getimage, cpp, sts, rs, fetch, ping2, menu2, shayari, emix, mee/id/getlid,
 * structure) plus manga (Jikan) and speedtest (rough, server-side).
 *
 * Contract: module.exports = { handle, COMMANDS }
 *   async handle(sock, chatId, message, cmd, arg, ctx) -> true if handled
 *   ctx = { isOwner } (isOwnerOrSudo also accepted)
 * Plain-text replies get the universal Unicode frame automatically upstream.
 *
 * Routing notes for the coordinator:
 *  - .cpp with NO argument returns false on purpose: commands/cpp.js is the
 *    couples-profile-pictures command, so bare ".cpp" must fall through to
 *    it. ".cpp <topic|code>" is C++ help here.
 *  - .shayari / .emix already exist in main.js (English quotes / emojimix).
 *    Here .shayari [love|sad|dosti] is roman Urdu/Hindi shayari and .emix
 *    delegates to emojimix; place this handler accordingly.
 *  - .sts = send replied media/text to WhatsApp Status (owner only, like
 *    .tostatus). .rs = re-save: resend replied media into this chat so it
 *    can be saved (for statuses themselves use .savestatus).
 * ========================================================================== */

const dns = require('dns').promises;
const net = require('net');
const settings = require('../settings');
const { extractUrl } = require('../lib/downloadOptions');
const { getMediaTarget, downloadMedia, getQuoted } = require('../lib/botKit');

const COMMANDS = [
    'pindl', 'surah', 'praytime', 'caption', 'getimage', 'cpp', 'sts', 'rs',
    'fetch', 'ping2', 'menu2', 'shayari', 'emix', 'mee', 'id', 'getlid',
    'structure', 'structure2', 'manga', 'speedtest'
];

const UA = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';
const TIMEOUT_MS = 10000;
const MAX_FETCH_BYTES = 30 * 1024 * 1024;

async function reply(sock, chatId, message, text, mentions) {
    return sock.sendMessage(chatId, { text, ...(mentions?.length ? { mentions } : {}) }, { quoted: message });
}

function cloneWithText(message, text) {
    return { ...message, message: { conversation: text } };
}

function senderJid(message) {
    return message?.key?.participant || message?.key?.remoteJid || '';
}

function isOwner(ctx, message) {
    return Boolean(ctx?.isOwner ?? ctx?.isOwnerOrSudo) || Boolean(message?.key?.fromMe);
}

function uptimeText() {
    const sec = Math.floor(process.uptime());
    const d = Math.floor(sec / 86400);
    const h = Math.floor((sec % 86400) / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return [d && `${d}d`, h && `${h}h`, m && `${m}m`, `${s}s`].filter(Boolean).join(' ');
}

async function fetchWithTimeout(url, opts = {}, timeoutMs = TIMEOUT_MS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
        return await globalThis.fetch(url, {
            ...opts,
            signal: ctrl.signal,
            headers: { 'User-Agent': UA, ...(opts.headers || {}) }
        });
    } finally {
        clearTimeout(timer);
    }
}

async function fetchJson(url, timeoutMs = TIMEOUT_MS) {
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/json' } }, timeoutMs);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
}

function formatBytes(n) {
    if (!Number.isFinite(n)) return 'unknown size';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let v = n;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i += 1; }
    return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}

/* --------------------------------- pindl --------------------------------- */

function isPinterestUrl(url) {
    return /^https?:\/\/(?:[\w-]+\.)?(?:pinterest\.[a-z.]+|pin\.it)\//i.test(String(url || ''));
}

async function pindl(sock, chatId, message, arg) {
    const url = extractUrl(message) || (isPinterestUrl(arg.trim()) ? arg.trim() : '');
    if (!url) {
        if (!arg.trim()) {
            await reply(sock, chatId, message,
                '📌 *Pinterest download*\nUsage: *.pindl <pin link>* to download that pin,\nor *.pindl <search words>* to search Pinterest.');
            return true;
        }
        // Search words -> existing Pinterest search command.
        const pinterestCommand = require('./pinterest');
        await pinterestCommand(sock, chatId, message, arg.trim().split(/\s+/));
        return true;
    }
    if (!isPinterestUrl(url)) {
        await reply(sock, chatId, message, '📌 That link is not a Pinterest link. Send a pin.it / pinterest.com link, or search words.');
        return true;
    }
    try {
        let mediaUrl = '';
        let title = '';
        // 1) oEmbed (works for many public pins, gives thumbnail + title).
        try {
            const data = await fetchJson(`https://www.pinterest.com/oembed.json?url=${encodeURIComponent(url)}`);
            title = data?.title || '';
            if (data?.thumbnail_url) mediaUrl = data.thumbnail_url;
        } catch (_) { /* fall through to page scrape */ }
        // 2) Page scrape for og:video / og:image (video pins need this).
        try {
            const res = await fetchWithTimeout(url, { headers: { Accept: 'text/html' } });
            if (res.ok) {
                const html = (await res.text()).slice(0, 2 * 1024 * 1024);
                const og = (prop) => {
                    const m = html.match(new RegExp(`<meta[^>]+property=["']og:${prop}["'][^>]+content=["']([^"']+)["']`, 'i'))
                        || html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:${prop}["']`, 'i'));
                    return m ? m[1].replace(/&amp;/g, '&') : '';
                };
                const video = og('video:secure_url') || og('video')
                    || (html.match(/https:\/\/v\d*\.pinimg\.com\/[^"'\s\\]+\.mp4[^"'\s\\]*/i) || [])[0]?.replace(/&amp;/g, '&')
                    || '';
                const image = og('image');
                if (!title) title = og('title');
                if (video) mediaUrl = video;
                else if (image) mediaUrl = image;
            }
        } catch (_) { /* keep oEmbed result if any */ }

        if (!mediaUrl || !/^https:\/\//i.test(mediaUrl)) throw new Error('no media found');
        // Prefer the original-resolution image over a resized thumbnail.
        if (/i\.pinimg\.com\//i.test(mediaUrl)) {
            mediaUrl = mediaUrl.replace(/i\.pinimg\.com\/\d+x\d*\//i, 'i.pinimg.com/originals/');
        }
        const caption = `📌 *Pinterest*${title ? `\n${String(title).slice(0, 200)}` : ''}`;
        if (/\.mp4(?:\?|$)/i.test(mediaUrl)) {
            await sock.sendMessage(chatId, { video: { url: mediaUrl }, caption }, { quoted: message });
        } else {
            await sock.sendMessage(chatId, { image: { url: mediaUrl }, caption }, { quoted: message });
        }
    } catch (_) {
        await reply(sock, chatId, message,
            '❌ Could not extract media from that pin (it may be private or Pinterest blocked the request). Try *.pin <search words>* instead.');
    }
    return true;
}

/* --------------------------------- surah --------------------------------- */

const SURAH_NAMES = [
    'Al-Faatiha', 'Al-Baqara', 'Aal-e-Imran', 'An-Nisaa', "Al-Maa'ida", "Al-An'aam", "Al-A'raaf", 'Al-Anfaal',
    'At-Tawba', 'Yunus', 'Hud', 'Yusuf', "Ar-Ra'd", 'Ibrahim', 'Al-Hijr', 'An-Nahl', 'Al-Israa', 'Al-Kahf',
    'Maryam', 'Taa-Haa', 'Al-Anbiyaa', 'Al-Hajj', "Al-Mu'minun", 'An-Nur', 'Al-Furqan', "Ash-Shu'araa",
    'An-Naml', 'Al-Qasas', 'Al-Ankabut', 'Ar-Rum', 'Luqman', 'As-Sajda', 'Al-Ahzaab', 'Saba', 'Faatir',
    'Yaa-Seen', 'As-Saaffaat', 'Saad', 'Az-Zumar', 'Ghaafir', 'Fussilat', 'Ash-Shura', 'Az-Zukhruf',
    'Ad-Dukhaan', 'Al-Jaathiya', 'Al-Ahqaaf', 'Muhammad', 'Al-Fath', 'Al-Hujuraat', 'Qaaf', 'Adh-Dhaariyaat',
    'At-Tur', 'An-Najm', 'Al-Qamar', 'Ar-Rahmaan', "Al-Waaqi'a", 'Al-Hadid', 'Al-Mujaadila', 'Al-Hashr',
    'Al-Mumtahana', 'As-Saff', "Al-Jumu'a", 'Al-Munaafiqun', 'At-Taghaabun', 'At-Talaaq', 'At-Tahrim',
    'Al-Mulk', 'Al-Qalam', 'Al-Haaqqa', "Al-Ma'aarij", 'Nuh', 'Al-Jinn', 'Al-Muzzammil', 'Al-Muddaththir',
    'Al-Qiyaama', 'Al-Insaan', 'Al-Mursalaat', 'An-Naba', "An-Naazi'aat", 'Abasa', 'At-Takwir', 'Al-Infitaar',
    'Al-Mutaffifin', 'Al-Inshiqaaq', 'Al-Buruj', 'At-Taariq', "Al-A'laa", 'Al-Ghaashiya', 'Al-Fajr', 'Al-Balad',
    'Ash-Shams', 'Al-Layl', 'Ad-Duhaa', 'Ash-Sharh', 'At-Tin', "Al-Alaq", 'Al-Qadr', 'Al-Bayyina', 'Az-Zalzala',
    "Al-Aadiyaat", "Al-Qaari'a", 'At-Takaathur', 'Al-Asr', 'Al-Humaza', 'Al-Fil', 'Quraysh', "Al-Maa'un",
    'Al-Kawthar', 'Al-Kaafirun', 'An-Nasr', 'Al-Masad', 'Al-Ikhlaas', 'Al-Falaq', 'An-Naas'
];

let surahMetaCache = null;
async function surahMeta(n) {
    try {
        if (!surahMetaCache) {
            const data = await fetchJson('https://api.alquran.cloud/v1/meta');
            surahMetaCache = data?.data?.surahs?.references || null;
        }
        const ref = surahMetaCache?.find((s) => s.number === n);
        if (ref) return ref;
    } catch (_) { /* embedded fallback below */ }
    return { number: n, englishName: SURAH_NAMES[n - 1], name: '', numberOfAyahs: null, revelationType: '' };
}

function resolveSurahNumber(text) {
    const t = String(text || '').trim().toLowerCase();
    const num = parseInt(t, 10);
    if (/^\d+$/.test(t) && num >= 1 && num <= 114) return num;
    const norm = (s) => s.toLowerCase().replace(/^(al|an|ar|as|ash|at|adh|az)-/, '').replace(/[^a-z]/g, '');
    const wanted = norm(t.replace(/^(surah|surat)\s+/, ''));
    if (!wanted) return 0;
    const aliases = {
        fatiha: 1, baqarah: 2, baqara: 2, imran: 3, nisa: 4, maidah: 5, anam: 6, araf: 7,
        anfal: 8, tawbah: 9, tauba: 9, kahf: 18, maryam: 19, taha: 20, nur: 24, furqan: 25,
        naml: 27, qasas: 28, ankabut: 29, rum: 30, luqman: 31, sajdah: 32, ahzab: 33,
        yasin: 36, yaseen: 36, yaaseen: 36, sad: 38, zumar: 39, ghafir: 40, shura: 42,
        dukhan: 44, muhammad: 47, fath: 48, hujurat: 49, qaf: 50, rahman: 55, waqiah: 56,
        waqia: 56, hadid: 57, hashr: 59, jumuah: 62, juma: 62, mulk: 67, qalam: 68,
        jinn: 72, muzammil: 73, muddathir: 74, qiyamah: 75, insan: 76, naba: 78,
        abasa: 80, takwir: 81, infitar: 82, buruj: 85, tariq: 86, ala: 87, fajr: 89,
        balad: 90, shams: 91, layl: 92, lail: 92, duha: 93, sharh: 94, inshirah: 94,
        tin: 95, alaq: 96, qadr: 97, bayyinah: 98, zalzalah: 99, asr: 103, fil: 105,
        quraish: 106, quraysh: 106, maun: 107, kawthar: 108, kafirun: 109, nasr: 110,
        masad: 111, lahab: 111, ikhlas: 112, falaq: 113, nas: 114
    };
    if (aliases[wanted]) return aliases[wanted];
    const idx = SURAH_NAMES.findIndex((name) => norm(name) === wanted || norm(name).startsWith(wanted));
    return idx >= 0 ? idx + 1 : 0;
}

async function surah(sock, chatId, message, arg) {
    const textMode = /^(text|read|translation)\b/i.test(arg.trim());
    const query = arg.trim().replace(/^(text|read|translation)\s+/i, '');
    const n = resolveSurahNumber(query);
    if (!n) {
        await reply(sock, chatId, message,
            '🕌 *Surah audio*\nUsage: *.surah <1-114 or name>*\nExamples: *.surah 36* • *.surah Yasin* • *.surah text 112* (translation)\n\nPopular: 1 Al-Faatiha • 2 Al-Baqara • 18 Al-Kahf • 36 Yaa-Seen • 55 Ar-Rahmaan • 56 Al-Waaqi\'a • 67 Al-Mulk • 78 An-Naba • 112 Al-Ikhlaas • 113 Al-Falaq • 114 An-Naas');
        return true;
    }
    const meta = await surahMeta(n);
    const name = meta.englishName || SURAH_NAMES[n - 1];
    if (textMode) {
        try {
            const data = await fetchJson(`https://api.alquran.cloud/v1/surah/${n}/en.asad`, 15000);
            const ayahs = data?.data?.ayahs || [];
            if (!ayahs.length) throw new Error('no ayahs');
            let body = ayahs.map((a) => `${a.numberInSurah}. ${a.text}`).join('\n');
            if (body.length > 3400) body = `${body.slice(0, 3400)}\n… (truncated — full text: https://quran.com/${n})`;
            await reply(sock, chatId, message,
                `🕌 *Surah ${n}: ${name}*${meta.englishNameTranslation ? ` (${meta.englishNameTranslation})` : ''}\nEnglish translation (Muhammad Asad)\n\n${body}`);
        } catch (_) {
            await reply(sock, chatId, message, `❌ Could not fetch the translation for Surah ${n} right now. Try *.surah ${n}* for audio.`);
        }
        return true;
    }
    const audioUrl = `https://cdn.islamic.network/quran/audio-surah/128/ar.alafasy/${n}.mp3`;
    await reply(sock, chatId, message,
        `🕌 *Surah ${n}: ${name}*${meta.name ? ` — ${meta.name}` : ''}${meta.numberOfAyahs ? `\nAyahs: ${meta.numberOfAyahs}` : ''}${meta.revelationType ? ` • ${meta.revelationType}` : ''}\nReciter: Mishary Rashid Alafasy`);
    await sock.sendMessage(chatId, {
        audio: { url: audioUrl },
        mimetype: 'audio/mpeg',
        fileName: `${String(n).padStart(3, '0')} ${name}.mp3`
    }, { quoted: message });
    return true;
}

/* -------------------------------- praytime ------------------------------- */

async function praytime(sock, chatId, message, arg) {
    let city = 'Lusaka';
    let country = 'Zambia';
    const raw = arg.trim();
    if (raw) {
        const parts = raw.split(',').map((s) => s.trim()).filter(Boolean);
        city = parts[0];
        country = parts[1] || 'Zambia';
    }
    try {
        const url = 'https://api.aladhan.com/v1/timingsByCity'
            + `?city=${encodeURIComponent(city)}&country=${encodeURIComponent(country)}&method=3`;
        const data = await fetchJson(url, 15000);
        const t = data?.data?.timings;
        if (!t) throw new Error('no timings');
        const clean = (v) => String(v || '—').replace(/\s*\(.*\)\s*$/, '');
        const date = data.data.date || {};
        const hijri = date.hijri ? `${date.hijri.day} ${date.hijri.month?.en} ${date.hijri.year} AH` : '';
        await reply(sock, chatId, message,
            `🕌 *Prayer times — ${city}, ${country}*\n`
            + `${date.readable || ''}${hijri ? ` • ${hijri}` : ''}\n\n`
            + `🌅 Fajr: ${clean(t.Fajr)}\n☀️ Sunrise: ${clean(t.Sunrise)}\n🕛 Dhuhr: ${clean(t.Dhuhr)}\n`
            + `🕒 Asr: ${clean(t.Asr)}\n🌇 Maghrib: ${clean(t.Maghrib)}\n🌙 Isha: ${clean(t.Isha)}\n\n`
            + `Timezone: ${data.data.meta?.timezone || 'local'} • Method: Muslim World League\n`
            + 'Usage: *.praytime <city>* or *.praytime <city, country>*');
    } catch (_) {
        await reply(sock, chatId, message,
            `❌ Could not get prayer times for "${city}, ${country}". Check the spelling, e.g. *.praytime Lusaka* or *.praytime Cairo, Egypt*`);
    }
    return true;
}

/* --------------------------- caption / getimage -------------------------- */

async function caption(sock, chatId, message, arg) {
    const text = arg.trim();
    const target = getMediaTarget(message, ['image', 'video', 'document']);
    if (!target || !text) {
        await reply(sock, chatId, message,
            '🖼️ *Caption*\nReply to an image, video or document with *.caption <your text>* and it will be resent with that caption.');
        return true;
    }
    try {
        const buffer = await downloadMedia(target, MAX_FETCH_BYTES);
        const payload = { [target.kind]: buffer, caption: text.slice(0, 1024) };
        if (target.kind === 'document') {
            payload.mimetype = target.mimetype || 'application/octet-stream';
            payload.fileName = target.node.fileName || 'document';
        }
        if (target.kind === 'video') payload.mimetype = target.mimetype || 'video/mp4';
        await sock.sendMessage(chatId, payload, { quoted: message });
    } catch (err) {
        await reply(sock, chatId, message, `❌ Could not resend that media: ${err.message}`);
    }
    return true;
}

async function getimage(sock, chatId, message, arg) {
    const target = getMediaTarget(message, ['sticker', 'image', 'video', 'document']);
    if (target) {
        try {
            if (target.kind === 'sticker') {
                const convertStickerToImage = require('./simage');
                await convertStickerToImage(sock, getQuoted(message) || { stickerMessage: target.node }, chatId);
                return true;
            }
            if (target.kind === 'video' && target.node.jpegThumbnail) {
                await sock.sendMessage(chatId,
                    { image: Buffer.from(target.node.jpegThumbnail), caption: '🖼️ Video thumbnail' },
                    { quoted: message });
                return true;
            }
            if (target.kind === 'document' && !/^image\//i.test(target.mimetype)) {
                await reply(sock, chatId, message, '🖼️ That document is not an image. Reply to a sticker/image, or use *.getimage <search words>*');
                return true;
            }
            const buffer = await downloadMedia(target, MAX_FETCH_BYTES);
            await sock.sendMessage(chatId, { image: buffer, caption: '🖼️ Here is your image' }, { quoted: message });
        } catch (err) {
            await reply(sock, chatId, message, `❌ Could not get that image: ${err.message}`);
        }
        return true;
    }
    if (arg.trim()) {
        const pinterestCommand = require('./pinterest');
        await pinterestCommand(sock, chatId, message, arg.trim().split(/\s+/));
        return true;
    }
    await reply(sock, chatId, message,
        '🖼️ *Get image*\nReply to a sticker or image with *.getimage* to receive it as a picture,\nor *.getimage <search words>* to search for one.');
    return true;
}

/* ---------------------------------- cpp ---------------------------------- */

const CPP_TOPICS = {
    hello: ['Hello World', '#include <iostream>\nusing namespace std;\n\nint main() {\n    cout << "Hello, World!" << endl;\n    return 0;\n}'],
    variables: ['Variables & types', 'int age = 21;\ndouble price = 19.99;\nchar grade = \'A\';\nbool passed = true;\nstring name = "Tresfor";\n\ncout << name << " is " << age << endl;'],
    io: ['Input / Output', '#include <iostream>\nusing namespace std;\n\nint main() {\n    string name;\n    cout << "Your name: ";\n    cin >> name;\n    cout << "Hello " << name << endl;\n    return 0;\n}'],
    loops: ['Loops (for / while)', 'for (int i = 1; i <= 5; i++) {\n    cout << i << " ";\n}\n// 1 2 3 4 5\n\nint n = 3;\nwhile (n > 0) {\n    cout << n-- << " ";\n}\n// 3 2 1'],
    conditions: ['If / else & switch', 'int marks = 72;\nif (marks >= 50) {\n    cout << "Pass";\n} else {\n    cout << "Fail";\n}\n\nswitch (marks / 10) {\n    case 10: case 9: cout << " A"; break;\n    default: cout << " keep going";\n}'],
    functions: ['Functions', '#include <iostream>\nusing namespace std;\n\nint add(int a, int b) {\n    return a + b;\n}\n\nint main() {\n    cout << add(3, 4) << endl; // 7\n    return 0;\n}'],
    arrays: ['Arrays', 'int nums[5] = {10, 20, 30, 40, 50};\nfor (int i = 0; i < 5; i++) {\n    cout << nums[i] << " ";\n}\n// range-for also works:\nfor (int n : nums) cout << n << " ";'],
    strings: ['Strings', '#include <string>\nstring s = "ANICADE";\ncout << s.length() << endl;   // 7\ncout << s.substr(0, 3) << endl; // ANI\ns += " TECH";\ncout << s << endl;'],
    vectors: ['Vectors (dynamic arrays)', '#include <vector>\nvector<int> v = {1, 2, 3};\nv.push_back(4);\ncout << v.size() << endl; // 4\nfor (int x : v) cout << x << " ";'],
    pointers: ['Pointers', 'int x = 42;\nint* p = &x;      // p holds address of x\ncout << *p << endl; // 42 (dereference)\n*p = 100;\ncout << x << endl;  // 100'],
    classes: ['Classes & objects', '#include <iostream>\nusing namespace std;\n\nclass Car {\npublic:\n    string brand;\n    void hoot() { cout << brand << " says peep!" << endl; }\n};\n\nint main() {\n    Car c;\n    c.brand = "Toyota";\n    c.hoot();\n    return 0;\n}'],
    inheritance: ['Inheritance', 'class Animal {\npublic:\n    void eat() { cout << "Eating" << endl; }\n};\nclass Dog : public Animal {\npublic:\n    void bark() { cout << "Woof" << endl; }\n};\n// Dog d; d.eat(); d.bark();'],
    structs: ['Structs', 'struct Student {\n    string name;\n    int marks;\n};\nStudent s = {"Mary", 88};\ncout << s.name << ": " << s.marks << endl;'],
    recursion: ['Recursion', 'int factorial(int n) {\n    if (n <= 1) return 1;      // base case\n    return n * factorial(n - 1);\n}\n// factorial(5) = 120'],
    files: ['File handling', '#include <fstream>\nofstream out("data.txt");\nout << "Hello file" << endl;\nout.close();\n\nifstream in("data.txt");\nstring line;\ngetline(in, line);\ncout << line << endl;'],
    sorting: ['Sorting', '#include <algorithm>\n#include <vector>\nvector<int> v = {5, 2, 9, 1};\nsort(v.begin(), v.end());\n// v = {1, 2, 5, 9}\nsort(v.rbegin(), v.rend()); // descending']
};
const CPP_ALIASES = {
    'hello world': 'hello', helloworld: 'hello', start: 'hello', basics: 'hello',
    variable: 'variables', types: 'variables', datatype: 'variables', datatypes: 'variables',
    input: 'io', output: 'io', cin: 'io', cout: 'io',
    loop: 'loops', for: 'loops', while: 'loops', dowhile: 'loops',
    if: 'conditions', else: 'conditions', switch: 'conditions', conditional: 'conditions', conditionals: 'conditions',
    function: 'functions', array: 'arrays', string: 'strings', vector: 'vectors',
    pointer: 'pointers', class: 'classes', oop: 'classes', object: 'classes', objects: 'classes',
    inherit: 'inheritance', struct: 'structs', recursive: 'recursion',
    file: 'files', sort: 'sorting'
};

async function cpp(sock, chatId, message, arg) {
    const raw = arg.trim();
    if (!raw) return false; // bare .cpp = couples profile pictures (commands/cpp.js)
    const key = raw.toLowerCase().replace(/[^a-z ]/g, '').trim();
    const topic = CPP_TOPICS[key] ? key : CPP_ALIASES[key]
        || Object.keys(CPP_TOPICS).find((k) => key.includes(k))
        || Object.keys(CPP_ALIASES).find((k) => key.split(/\s+/).includes(k));
    const resolved = topic && CPP_TOPICS[topic] ? topic : CPP_ALIASES[topic];
    if (resolved && CPP_TOPICS[resolved]) {
        const [title, code] = CPP_TOPICS[resolved];
        await reply(sock, chatId, message,
            `💻 *C++ — ${title}*\n\n\`\`\`\n${code}\n\`\`\`\nRun it: https://www.programiz.com/cpp-programming/online-compiler/\nMore: *.cpp ${Object.keys(CPP_TOPICS).join(' | ')}*`);
        return true;
    }
    if (/[#;{}]|cout|cin|int\s+main|#include/.test(raw)) {
        await reply(sock, chatId, message,
            '💻 I can\'t compile/run code inside the bot (no code execution here, for safety).\n'
            + 'Paste it into an online compiler:\n• https://www.programiz.com/cpp-programming/online-compiler/\n• https://www.onlinegdb.com/online_c++_compiler\n\n'
            + `For examples try *.cpp loops*, *.cpp classes*, *.cpp pointers* … topics: ${Object.keys(CPP_TOPICS).join(', ')}`);
        return true;
    }
    await reply(sock, chatId, message,
        `💻 *C++ help*\nUsage: *.cpp <topic>*\nTopics: ${Object.keys(CPP_TOPICS).join(', ')}\nExample: *.cpp loops*\n(Bare *.cpp* still sends couples profile pictures.)`);
    return true;
}

/* -------------------------------- sts / rs ------------------------------- */

async function sts(sock, chatId, message, arg, ctx) {
    if (!isOwner(ctx, message)) {
        await reply(sock, chatId, message, '🔒 *.sts* (send to status) is owner-only. Use *.savestatus* to save a status, or *.rs* replying to media to re-save it here.');
        return true;
    }
    const target = getMediaTarget(message, ['image', 'video', 'audio', 'sticker']);
    try {
        if (target) {
            let buffer = await downloadMedia(target, MAX_FETCH_BYTES);
            let payload;
            if (target.kind === 'sticker') {
                try {
                    const sharp = require('sharp');
                    buffer = await sharp(buffer, { animated: false }).png().toBuffer();
                } catch (_) { /* send webp as-is */ }
                payload = { image: buffer, caption: arg.trim() };
            } else if (target.kind === 'audio') {
                payload = { audio: buffer, mimetype: target.mimetype || 'audio/mp4', ptt: Boolean(target.node.ptt) };
            } else {
                payload = { [target.kind]: buffer, caption: arg.trim() || target.node.caption || '' };
                if (target.kind === 'video') payload.mimetype = target.mimetype || 'video/mp4';
            }
            await sock.sendMessage('status@broadcast', payload);
            await reply(sock, chatId, message, `✅ Posted ${target.kind} to status.`);
            return true;
        }
        const quotedText = getQuoted(message)?.conversation || getQuoted(message)?.extendedTextMessage?.text || '';
        const text = arg.trim() || quotedText;
        if (!text) {
            await reply(sock, chatId, message,
                '📲 *Send to status* (owner only)\nReply to an image/video/audio/sticker with *.sts [caption]*, or *.sts <text>* for a text status.');
            return true;
        }
        await sock.sendMessage('status@broadcast', { text, backgroundColor: '#1E1E2E', font: 1 });
        await reply(sock, chatId, message, '✅ Posted text to status.');
    } catch (err) {
        await reply(sock, chatId, message, `❌ Could not post to status: ${err.message}`);
    }
    return true;
}

async function rs(sock, chatId, message) {
    const target = getMediaTarget(message, ['sticker', 'image', 'video', 'audio', 'document']);
    if (!target) {
        await reply(sock, chatId, message,
            '💾 *Re-save media*\nReply to a sticker/image/video/audio with *.rs* and it will be resent here so you can save it.\nTo save someone\'s WhatsApp status use *.savestatus*.');
        return true;
    }
    try {
        const buffer = await downloadMedia(target, MAX_FETCH_BYTES);
        if (target.kind === 'sticker') {
            await sock.sendMessage(chatId, {
                document: buffer,
                mimetype: 'image/webp',
                fileName: 'sticker.webp',
                caption: '💾 Saved sticker file — use *.getimage* replying to it for a PNG picture.'
            }, { quoted: message });
        } else if (target.kind === 'audio') {
            await sock.sendMessage(chatId,
                { audio: buffer, mimetype: target.mimetype || 'audio/mp4', ptt: Boolean(target.node.ptt) },
                { quoted: message });
        } else if (target.kind === 'document') {
            await sock.sendMessage(chatId, {
                document: buffer,
                mimetype: target.mimetype || 'application/octet-stream',
                fileName: target.node.fileName || 'file',
                caption: '💾 Re-saved document'
            }, { quoted: message });
        } else {
            const payload = { [target.kind]: buffer, caption: target.node.caption || '💾 Re-saved media' };
            if (target.kind === 'video') payload.mimetype = target.mimetype || 'video/mp4';
            await sock.sendMessage(chatId, payload, { quoted: message });
        }
    } catch (err) {
        await reply(sock, chatId, message, `❌ Could not re-save that media: ${err.message}`);
    }
    return true;
}

/* --------------------------------- fetch --------------------------------- */

function isPrivateIp(ip) {
    if (!ip) return true;
    let addr = String(ip).toLowerCase();
    if (addr.startsWith('::ffff:')) addr = addr.slice(7);
    if (net.isIPv4(addr)) {
        const [a, b] = addr.split('.').map(Number);
        return a === 0 || a === 10 || a === 127
            || (a === 169 && b === 254)              // link-local / cloud metadata
            || (a === 172 && b >= 16 && b <= 31)
            || (a === 192 && b === 168)
            || (a === 192 && b === 0)
            || (a === 100 && b >= 64 && b <= 127)    // CGNAT
            || a >= 224;                              // multicast / reserved
        // Note: 198.18.0.0/15 (benchmarking) is intentionally not blocked:
        // fake-IP proxies resolve public names into it, and it is not a
        // private/local range.
    }
    if (net.isIPv6(addr)) {
        return addr === '::1' || addr === '::'
            || addr.startsWith('fe8') || addr.startsWith('fe9')
            || addr.startsWith('fea') || addr.startsWith('feb') // fe80::/10
            || addr.startsWith('fc') || addr.startsWith('fd')   // unique local
            || addr.startsWith('ff');                            // multicast
    }
    return true;
}

async function assertPublicUrl(url) {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only http/https links are allowed.');
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')
        || host === 'metadata.google.internal') {
        throw new Error('That address is blocked (local/private).');
    }
    if (net.isIP(host)) {
        if (isPrivateIp(host)) throw new Error('That address is blocked (local/private).');
        return parsed;
    }
    const records = await dns.lookup(host, { all: true });
    if (!records.length || records.some((r) => isPrivateIp(r.address))) {
        throw new Error('That address is blocked (resolves to a local/private IP).');
    }
    return parsed;
}

async function readCapped(res, maxBytes) {
    const declared = Number(res.headers.get('content-length') || 0);
    if (declared > maxBytes) throw new Error(`File is larger than ${formatBytes(maxBytes)}.`);
    if (!res.body?.getReader) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > maxBytes) throw new Error(`File is larger than ${formatBytes(maxBytes)}.`);
        return buf;
    }
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > maxBytes) {
            await reader.cancel().catch(() => {});
            throw new Error(`File is larger than ${formatBytes(maxBytes)}.`);
        }
        chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
}

async function fetchCmd(sock, chatId, message, arg) {
    const url = extractUrl(message) || arg.trim().split(/\s+/)[0] || '';
    if (!/^https?:\/\//i.test(url)) {
        await reply(sock, chatId, message,
            '📥 *Fetch a link*\nUsage: *.fetch <url>* — downloads the file and sends it here (max 30 MB).\nFor TikTok/IG/FB/YouTube use *.dl <link>*.');
        return true;
    }
    try {
        let current = url;
        let res = null;
        for (let hop = 0; hop <= 3; hop += 1) {
            await assertPublicUrl(current); // re-checked on every redirect (SSRF guard)
            res = await fetchWithTimeout(current, { redirect: 'manual' });
            if ([301, 302, 303, 307, 308].includes(res.status)) {
                const loc = res.headers.get('location');
                if (!loc) break;
                current = new URL(loc, current).toString();
                continue;
            }
            break;
        }
        if (!res || !res.ok) throw new Error(`The site returned HTTP ${res?.status || 'error'}.`);
        const type = (res.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim().toLowerCase();
        const buffer = await readCapped(res, MAX_FETCH_BYTES);
        if (!buffer.length) throw new Error('The link returned an empty file.');
        const caption = `📥 ${type} • ${formatBytes(buffer.length)}\n${current.slice(0, 200)}`;
        if (type.startsWith('image/')) {
            await sock.sendMessage(chatId, { image: buffer, caption }, { quoted: message });
        } else if (type.startsWith('video/')) {
            await sock.sendMessage(chatId, { video: buffer, mimetype: type, caption }, { quoted: message });
        } else if (type.startsWith('audio/')) {
            await sock.sendMessage(chatId, { audio: buffer, mimetype: type }, { quoted: message });
            await reply(sock, chatId, message, caption);
        } else {
            let fileName = 'download';
            try {
                const base = decodeURIComponent(new URL(current).pathname.split('/').filter(Boolean).pop() || '');
                if (base) fileName = base.slice(0, 80);
            } catch (_) {}
            if (!/\.[a-z0-9]{1,8}$/i.test(fileName)) {
                const ext = { 'text/html': 'html', 'text/plain': 'txt', 'application/json': 'json', 'application/pdf': 'pdf' }[type];
                if (ext) fileName += `.${ext}`;
            }
            await sock.sendMessage(chatId,
                { document: buffer, mimetype: type, fileName, caption },
                { quoted: message });
        }
    } catch (err) {
        const msg = err.name === 'AbortError' ? 'The site took too long to respond (10s limit).' : err.message;
        await reply(sock, chatId, message, `❌ Fetch failed: ${msg}`);
    }
    return true;
}

/* ------------------------------ ping2 / menu2 ---------------------------- */

async function ping2(sock, chatId, message) {
    const start = Date.now();
    const sent = await sock.sendMessage(chatId, { text: '🏓 Pinging…' }, { quoted: message });
    const ms = Date.now() - start;
    const text = `🏓 *Pong!*\nSend round-trip: ${ms} ms\nUptime: ${uptimeText()}\nVersion: v${settings.version || '2.0'}`;
    try {
        if (sent?.key) {
            await sock.sendMessage(chatId, { text, edit: sent.key });
            return true;
        }
        throw new Error('no key');
    } catch (_) {
        await reply(sock, chatId, message, text);
    }
    return true;
}

function menuSections() {
    try {
        const help = require('./help');
        const sections = help.getMenuSections(settings.prefix || '.');
        if (Array.isArray(sections) && sections.length) return sections;
    } catch (_) {}
    return null;
}

async function menu2(sock, chatId, message) {
    const sections = menuSections();
    if (!sections) {
        await reply(sock, chatId, message, '📋 Send *.menu* for the full command menu.');
        return true;
    }
    const total = sections.reduce((a, s) => a + (s.commands?.length || 0), 0);
    const lines = sections.map((s, i) => `${i + 1}. ${s.title} (${s.commands?.length || 0})`);
    await reply(sock, chatId, message,
        `📋 *${settings.botName || 'TRESFOR-XD'} — Sections*\n${total} commands in ${sections.length} sections\n\n${lines.join('\n')}\n\nSend *.menu* to pick a section and see its commands.`);
    return true;
}

async function structure(sock, chatId, message) {
    const sections = menuSections();
    const total = sections ? sections.reduce((a, s) => a + (s.commands?.length || 0), 0) : null;
    await reply(sock, chatId, message,
        `🤖 *${settings.botName || 'TRESFOR-XD'} Structure*\n`
        + `Owner: ${settings.botOwner || 'Tresfor Wrld'}\n`
        + `Powered: ANICADE™ TECH\n`
        + `Version: ${settings.version || '2.0'} • Mode: ${settings.commandMode || 'public'} • Prefix: .\n`
        + `Uptime: ${uptimeText()}\n`
        + (sections ? `Menu: ${total} commands in ${sections.length} sections (send *.menu2*)\n` : '')
        + '\nFeatures: AI chat & models • media downloaders (TikTok/IG/FB/YT/Pinterest) • '
        + 'stickers & media editor • group admin & protection • games • anime • '
        + 'audio effects • logo/text studio • owner controls • utilities');
    return true;
}

/* -------------------------------- shayari -------------------------------- */

const SHAYARI = {
    love: [
        'Teri muskurahat se roshan hai meri har subah,\nTu jo paas ho to har lamha lage khaas wajah.',
        'Mohabbat mein nahi hai farq jeene aur marne ka,\nUsi ko dekh kar jeete hain jis kaafir pe dam nikle — dil ka haal yahi hai.',
        'Chandni raaton mein tera chehra yaad aata hai,\nHar sitara jaise tera naam dohrata hai.',
        'Tum mile to laga jaise dua qubool hui,\nWarna zindagi to bas ek silsila thi adhoori si.',
        'Aankhon mein teri tasveer basi hai is qadar,\nBand karun palkein to bhi tu hi nazar aata hai.',
        'Ishq wo nahi jo duniya ko dikhaya jaye,\nIshq wo hai jo dil se nibhaya jaye.',
        'Tere bina adhuri hai meri har kahani,\nTu hi meri subah hai, tu hi meri shaam suhaani.',
        'Dil ne kaha chupke se, yehi hai woh shakhs,\nJiski ek jhalak se mit jaye har tarah ka aks.',
        'Mohabbat ka matlab sirf paana nahi hota,\nKisi ki khushi mein khush hona bhi hota hai.',
        'Teri baaton mein jo sukoon milta hai,\nWo daulat se kabhi khareeda nahi jaata.',
        'Har dhadkan mein tera naam chhupa hai,\nTu meri duaon ka sabse haseen jawab hai.',
        'Nazrein mili to dil ne kaha yahi hai manzil,\nWarna raaste to bahut the, par tu hi tha kaabil.'
    ],
    sad: [
        'Kuch dard aise hote hain jo bayan nahi hote,\nBas aankhon se beh jaate hain, lafzon mein nahi hote.',
        'Waqt ne sikha diya hai tanhai mein jeena,\nAb bheed mein bhi khud ko akela paata hoon.',
        'Jo kabhi apna tha, aaj ajnabi sa lagta hai,\nWaqt badalte hi har rishta badal jaata hai.',
        'Muskurahat ke peeche chhupa hai dard gehra,\nHar koi samajh nahi sakta ye chehra.',
        'Teri yaadon ka sahara hai bas jeene ke liye,\nWarna ye dil kab ka toot chuka hota.',
        'Khamoshi bhi ek zaban hoti hai dard ki,\nJo samjhe wahi apna, baaki sab paraye.',
        'Aansu bhi ab thak gaye hain beh beh kar,\nDard hai ke kam hone ka naam nahi leta.',
        'Kismat ne jo likha tha wahi mila hai mujhe,\nShikwa karun to kis se, apno ne hi diya hai dhokha mujhe.',
        'Raat bhar jaag kar sochta raha main,\nKahan galti hui jo tu door ho gaya.',
        'Toote hue dil ki awaaz nahi hoti,\nBas khamoshi mein ek cheekh chhupi hoti hai.',
        'Har khushi adhuri si lagti hai tere bina,\nJaise chand adhura ho chandni ke bina.',
        'Log kehte hain waqt har zakham bhar deta hai,\nPar kuch zakham waqt ke saath gehre ho jaate hain.'
    ],
    dosti: [
        'Dost wo nahi jo khushi mein saath de,\nDost wo hai jo mushkil mein haath de.',
        'Dosti mein no sorry, no thank you,\nBas ek dusre ka saath hi kaafi hai.',
        'Sachha dost aaine ki tarah hota hai,\nJo sach dikhaye, jhooth kabhi na bole.',
        'Waqt badal jaaye, log badal jaayein,\nPar sachhi dosti kabhi nahi badalti.',
        'Dost ki ek muskurahat hi dawa hai,\nHar dard ka ilaaj uski baaton mein chhupa hai.',
        'Zindagi mein dost mile to khushnaseebi hai,\nWarna bheed mein bhi tanhai hi tanhai hai.',
        'Dosti ka matlab sirf saath ghoomna nahi,\nEk dusre ke liye khade hona bhi hai.',
        'Jo dost bina kahe dil ki baat samajh jaye,\nWohi dost zindagi bhar saath nibhaye.',
        'Duniya ki daulat ek taraf, dost ek taraf,\nDost mil jaye to har mushkil aasan lagti hai.',
        'Hasna, rona, ladna, manana — yahi dosti hai,\nChhoti chhoti baaton mein chhupi khushi hai.',
        'Dost door ho to yaadein paas hoti hain,\nHar lamha uski kami mehsoos hoti hai.',
        'Rishte khoon se bante hain, dosti dil se,\nIsiliye dost kabhi paraya nahi hota.'
    ]
};

async function shayari(sock, chatId, message, arg) {
    const cat = arg.trim().toLowerCase();
    const pool = SHAYARI[cat] || [...SHAYARI.love, ...SHAYARI.sad, ...SHAYARI.dosti];
    const label = SHAYARI[cat] ? cat : 'random';
    const line = pool[Math.floor(Math.random() * pool.length)];
    await reply(sock, chatId, message,
        `🌸 *Shayari (${label})*\n\n${line}\n\nMore: *.shayari love* • *.shayari sad* • *.shayari dosti*`);
    return true;
}

/* ---------------------------------- emix --------------------------------- */

async function emix(sock, chatId, message, arg) {
    const emojimixCommand = require('./emojimix');
    await emojimixCommand(sock, chatId, cloneWithText(message, `.emojimix ${arg.trim()}`.trim()));
    return true;
}

/* ------------------------------ mee/id/getlid ---------------------------- */

async function idCard(sock, chatId, message, cmd) {
    const k = message?.key || {};
    const sender = senderJid(message);
    const lidFields = [
        ['participant (sender)', k.participant],
        ['participantAlt', k.participantAlt],
        ['participantPn', k.participantPn],
        ['remoteJid (chat)', k.remoteJid],
        ['remoteJidAlt', k.remoteJidAlt],
        ['senderPn', k.senderPn]
    ].filter(([, v]) => v);
    const lid = lidFields.map(([, v]) => String(v)).find((v) => v.endsWith('@lid'));
    const phone = lidFields.map(([, v]) => String(v)).find((v) => v.endsWith('@s.whatsapp.net'));
    const chatType = String(chatId).endsWith('@g.us') ? 'Group'
        : String(chatId).endsWith('@newsletter') ? 'Channel'
        : chatId === 'status@broadcast' ? 'Status' : 'Private chat';
    if (cmd === 'getlid') {
        await reply(sock, chatId, message,
            '🆔 *LID mapping*\n'
            + (lid ? `Your LID: ${lid}\n` : 'No @lid address was present on this message.\n')
            + (phone ? `Phone JID: ${phone}\n` : '')
            + `\nFields WhatsApp sent:\n${lidFields.map(([n, v]) => `• ${n}: ${v}`).join('\n') || '• (none)'}\n\n`
            + 'Note: @lid is WhatsApp\'s privacy ID — it hides the phone number in groups. '
            + 'The phone JID only appears when WhatsApp provides the mapping (participantAlt/remoteJidAlt).');
        return true;
    }
    await reply(sock, chatId, message,
        `🆔 *Your ID card*\n`
        + `Name: ${message?.pushName || 'Unknown'}\n`
        + `Sender JID: ${sender || 'unknown'}\n`
        + (lid ? `LID: ${lid}\n` : '')
        + (phone && phone !== sender ? `Phone JID: ${phone}\n` : '')
        + `Chat JID: ${chatId}\nChat type: ${chatType}\n`
        + `From me (bot owner device): ${k.fromMe ? 'yes' : 'no'}\n\n`
        + 'Use *.getlid* for the full LID field breakdown.');
    return true;
}

/* ------------------------------ manga/speed ------------------------------ */

async function manga(sock, chatId, message, arg) {
    const query = arg.trim();
    if (!query) {
        await reply(sock, chatId, message, '📚 *Manga search*\nUsage: *.manga <title>*\nExample: *.manga Berserk*');
        return true;
    }
    try {
        const data = await fetchJson(
            `https://api.jikan.moe/v4/manga?q=${encodeURIComponent(query)}&limit=4&sfw=true&order_by=score&sort=desc`,
            15000);
        const results = data?.data || [];
        if (!results.length) throw new Error('not found');
        const top = results[0];
        const synopsis = String(top.synopsis || '').replace(/\s+/g, ' ').slice(0, 500);
        const caption = `📚 *${top.title}*${top.title_english && top.title_english !== top.title ? ` (${top.title_english})` : ''}\n`
            + `⭐ Score: ${top.score ?? 'N/A'} • Status: ${top.status || 'Unknown'}\n`
            + `Chapters: ${top.chapters ?? '?'} • Volumes: ${top.volumes ?? '?'}\n`
            + (top.genres?.length ? `Genres: ${top.genres.map((g) => g.name).join(', ')}\n` : '')
            + (synopsis ? `\n${synopsis}${synopsis.length >= 500 ? '…' : ''}\n` : '')
            + `\n${top.url || ''}`
            + (results.length > 1 ? `\n\nAlso: ${results.slice(1).map((r) => r.title).join(' • ')}` : '');
        const image = top.images?.jpg?.large_image_url || top.images?.jpg?.image_url;
        if (image) await sock.sendMessage(chatId, { image: { url: image }, caption }, { quoted: message });
        else await reply(sock, chatId, message, caption);
    } catch (_) {
        await reply(sock, chatId, message, `❌ Could not find manga "${query}" right now (MyAnimeList/Jikan may be busy). Try again shortly.`);
    }
    return true;
}

async function speedtest(sock, chatId, message) {
    try {
        const t0 = Date.now();
        await fetchWithTimeout('https://www.cloudflare.com/cdn-cgi/trace');
        const latency = Date.now() - t0;
        const bytes = 2 * 1000 * 1000;
        const start = Date.now();
        const res = await fetchWithTimeout(`https://speed.cloudflare.com/__down?bytes=${bytes}`, {}, 20000);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await readCapped(res, bytes + 1024);
        const secs = Math.max((Date.now() - start) / 1000, 0.001);
        const mbps = (buf.length * 8) / secs / 1e6;
        await reply(sock, chatId, message,
            `🚀 *Speed test (rough, bot server)*\nDownload: ~${mbps.toFixed(1)} Mbps (${formatBytes(buf.length)} in ${secs.toFixed(2)}s)\n`
            + `Latency to Cloudflare: ~${latency} ms\nUptime: ${uptimeText()}\n`
            + 'Note: this measures the bot server\'s connection, not your phone\'s.');
    } catch (_) {
        await reply(sock, chatId, message, '❌ Speed test failed right now. Try again shortly.');
    }
    return true;
}

/* --------------------------------- router -------------------------------- */

async function handle(sock, chatId, message, cmd, arg = '', ctx = {}) {
    const command = String(cmd || '').toLowerCase().replace(/^\./, '');
    if (!COMMANDS.includes(command)) return false;
    const text = String(arg ?? '');
    switch (command) {
        case 'pindl': return pindl(sock, chatId, message, text);
        case 'surah': return surah(sock, chatId, message, text);
        case 'praytime': return praytime(sock, chatId, message, text);
        case 'caption': return caption(sock, chatId, message, text);
        case 'getimage': return getimage(sock, chatId, message, text);
        case 'cpp': return cpp(sock, chatId, message, text);
        case 'sts': return sts(sock, chatId, message, text, ctx);
        case 'rs': return rs(sock, chatId, message);
        case 'fetch': return fetchCmd(sock, chatId, message, text);
        case 'ping2': return ping2(sock, chatId, message);
        case 'menu2': return menu2(sock, chatId, message);
        case 'shayari': return shayari(sock, chatId, message, text);
        case 'emix': return emix(sock, chatId, message, text);
        case 'mee':
        case 'id':
        case 'getlid': return idCard(sock, chatId, message, command);
        case 'structure':
        case 'structure2': return structure(sock, chatId, message);
        case 'manga': return manga(sock, chatId, message, text);
        case 'speedtest': return speedtest(sock, chatId, message);
        default: return false;
    }
}

module.exports = { handle, COMMANDS };
