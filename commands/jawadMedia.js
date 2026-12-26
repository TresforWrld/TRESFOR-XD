/* ============================================================================
 * TRESFOR-XD | commands/jawadMedia.js
 * JAWAD-MD-style media pack, implemented for real:
 *  - .igmp3 <instagram link>          audio-only Instagram download
 *  - .dlnpm <package>                 npm registry info (never installs/runs)
 *  - .sound [1-16]                    ffmpeg audio presets (no number = random)
 *  - .boydp [1-22] / .girldp [1-22]  DP images (no number = random variant)
 *  - .dog, .animegirl [1-5]          real animal / anime images
 *  - .upscale [1-16], .enhance [1-16], .colorize, .unblur, .blurface,
 *    .removebg2                      image enhancement on a replied image
 *  - .font [1-105] <text>            fancy Unicode text (no number = random)
 * Numbered forms (.girldp7, .font42) still work as aliases of the base
 * command with that variant number; they are not separate commands.
 *  - .toimg, .tomp4, .fakechat        sticker converters + labelled fun text
 *
 * Plain-text replies are framed by the universal Unicode style upstream,
 * so replies here stay plain. ffmpeg always goes through lib/mediaKit.
 * No new dependencies: network uses global fetch (Node 18+).
 * ========================================================================== */

const { getMediaTarget, downloadMedia, reply, react } = require('../lib/botKit');
const { extractUrl, getCommandArg } = require('../lib/downloadOptions');

// Lazy: lib/mediaKit pulls axios at load time; only media commands need it.
let _mediaKit = null;
function mediaKit() {
    if (!_mediaKit) _mediaKit = require('../lib/mediaKit');
    return _mediaKit;
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MAX_AUDIO_IN = 30 * 1024 * 1024;
const MAX_IMAGE_IN = 20 * 1024 * 1024;
const MAX_DOWNLOAD = 60 * 1024 * 1024;

// Numbered variant families collapsed into one base command each:
// no number = random variant; ".base 7" and ".base7" pick variant 7.
const VARIANT_RANGES = { girldp: 22, boydp: 22, font: 105, sound: 16, upscale: 16, enhance: 16, animegirl: 5 };
const VARIANT_PATTERN = /^(girldp|boydp|font|sound|upscale|enhance|animegirl)(\d+)$/;
const randomVariant = (max) => 1 + Math.floor(Math.random() * max);
// Returns { n, rest } | { error } | { n: null, rest } (no number given).
function parseVariantArg(arg, max, base) {
    const text = String(arg || '').trim();
    const m = /^(\d+)(?:\s+([\s\S]*))?$/.exec(text);
    if (!m) return { n: null, rest: text };
    const n = Number(m[1]);
    if (n < 1 || n > max) return { error: `❌ *.${base}* variants run 1-${max}. Send *.${base}* for a random one, or *.${base} ${Math.min(7, max)}* / *.${base}${Math.min(7, max)}* to pick one.` };
    return { n, rest: (m[2] || '').trim() };
}

/* ------------------------------ networking ------------------------------ */

async function fetchWithTimeout(url, { timeout = 30000, headers = {}, maxBytes = MAX_DOWNLOAD } = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
        const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: ctrl.signal, redirect: 'follow' });
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length > maxBytes) throw new Error('Response too large');
        return { res, buf, contentType: String(res.headers.get('content-type') || '').toLowerCase() };
    } finally {
        clearTimeout(timer);
    }
}

async function fetchJson(url, opts = {}) {
    const { res, buf } = await fetchWithTimeout(url, { ...opts, headers: { Accept: 'application/json', ...(opts.headers || {}) } });
    let data = null;
    try { data = JSON.parse(buf.toString('utf8')); } catch (_) { /* leave null */ }
    return { status: res.status, ok: res.ok, data };
}

async function fetchImageBuffer(url, timeout = 30000) {
    const { res, buf, contentType } = await fetchWithTimeout(url, { timeout, maxBytes: MAX_IMAGE_IN });
    const head = buf.slice(0, 32).toString('utf8').trimStart().toLowerCase();
    if (!res.ok || buf.length < 512 || head.startsWith('<') || head.startsWith('{') ||
        (contentType && !contentType.startsWith('image/') && !contentType.includes('octet-stream'))) {
        throw new Error(`Image fetch failed (${res.status} ${contentType || 'no content-type'})`);
    }
    return buf;
}

async function sendImage(sock, chatId, message, buffer, caption) {
    await sock.sendMessage(chatId, { image: buffer, caption }, { quoted: message });
}

/* -------------------------------- igmp3 --------------------------------- */

const IG_RE = /https?:\/\/(?:www\.)?(?:instagram\.com|instagr\.am)\/(?:p|reel|reels|tv|share)\/[^\s)>\]"']+/i;

function parseIgPayload(payload) {
    if (!payload || typeof payload !== 'object') return [];
    const groups = [payload.result, payload.data, payload.media, payload.result?.data,
        payload.result?.media, payload.data?.data, payload.data?.media];
    for (const g of groups) if (Array.isArray(g) && g.length) return g;
    if (typeof payload.result === 'string' && payload.result.startsWith('http')) return [{ url: payload.result }];
    if (typeof payload.url === 'string') return [{ url: payload.url }];
    return [];
}

// Same approach as commands/instagram.js (Knightbot API, ruhend-scraper
// fallback); instagram.js exports only its command, so the fetch is redone here.
async function fetchInstagramMedia(igUrl) {
    const endpoints = [
        `https://knightbot-api.vercel.app/api/igdl?url=${encodeURIComponent(igUrl)}`,
        `https://knightbot-api.vercel.app/api/download/igdl?url=${encodeURIComponent(igUrl)}`
    ];
    for (const endpoint of endpoints) {
        try {
            const { data } = await fetchJson(endpoint, { timeout: 45000 });
            const items = parseIgPayload(data);
            if (items.length) return items;
        } catch (err) {
            console.warn('[IGMP3] Knightbot attempt failed:', err?.message || err);
        }
    }
    try {
        const { igdl } = require('ruhend-scraper');
        const scraped = await igdl(igUrl);
        if (Array.isArray(scraped?.data) && scraped.data.length) return scraped.data;
    } catch (err) {
        console.warn('[IGMP3] ruhend-scraper fallback failed:', err?.message || err);
    }
    return [];
}

async function igmp3(sock, chatId, message, arg) {
    const fromArg = String(arg || '').match(IG_RE)?.[0] || '';
    const igUrl = fromArg || extractUrl(message, /(?:instagram\.com|instagr\.am)/i);
    if (!igUrl || !IG_RE.test(igUrl)) {
        await reply(sock, chatId, message,
            '🎵 *IG MP3*\nUsage: *.igmp3 <instagram post/reel link>*\nOr reply *.igmp3* to a message containing the link.\nExample: *.igmp3 https://www.instagram.com/reel/XXXX/*');
        return;
    }
    await react(sock, message, '⏳');
    try {
        const raw = await fetchInstagramMedia(igUrl);
        const seen = new Set();
        const media = [];
        for (const m of raw) {
            const url = typeof m === 'string' ? m.trim() : String(m?.url || '').trim();
            if (!url || seen.has(url) || !/^https?:\/\//i.test(url)) continue;
            seen.add(url);
            media.push({ url, type: typeof m === 'object' ? m?.type : undefined });
        }
        if (!media.length) throw new Error('No media found — the post may be private, removed, or unsupported.');

        const isVideo = (m) => /\.(mp4|mov|mkv|webm)(?:[?#].*)?$/i.test(m.url) || m.type === 'video' ||
            /\/(?:reel|reels|tv)\//i.test(igUrl);
        const isAudio = (m) => /\.(mp3|m4a|ogg|opus|wav)(?:[?#].*)?$/i.test(m.url) || m.type === 'audio';
        const pick = media.find(isAudio) || media.find(isVideo) || null;
        if (!pick) {
            await reply(sock, chatId, message,
                '❌ That Instagram post only contains photos, so there is no audio to extract. Try a reel or video post.');
            return;
        }

        const { res, buf, contentType } = await fetchWithTimeout(pick.url, { timeout: 90000 });
        if (!res.ok || buf.length < 1024) throw new Error(`Media download failed (${res.status}).`);
        if (contentType.startsWith('image/')) {
            await reply(sock, chatId, message, '❌ That post resolved to a photo only — no audio track to extract.');
            return;
        }

        let mp3;
        if (contentType.includes('mpeg') || contentType.includes('mp3')) {
            mp3 = buf;
        } else {
            const inExt = contentType.includes('ogg') ? 'ogg'
                : contentType.includes('mp4') && contentType.startsWith('audio') ? 'm4a' : 'mp4';
            mp3 = await mediaKit().ffmpegConvert(buf, inExt, 'mp3',
                ['-vn', '-t', '600', '-c:a', 'libmp3lame', '-b:a', '128k'], { timeout: 120000 });
        }
        await sock.sendMessage(chatId,
            { audio: mp3, mimetype: 'audio/mpeg', ptt: false, fileName: 'instagram-audio.mp3' },
            { quoted: message });
        await react(sock, message, '✅');
    } catch (err) {
        console.error('[IGMP3]', err?.message || err);
        await reply(sock, chatId, message,
            `❌ *IG MP3 failed*\n${String(err?.message || err).slice(0, 200)}\nThe post may be private or the downloader API may be down — try *.ig* for the video itself.`);
    }
}

/* -------------------------------- dlnpm --------------------------------- */

async function dlnpm(sock, chatId, message, arg) {
    const pkg = String(arg || '').trim().split(/\s+/)[0] || '';
    if (!pkg) {
        await reply(sock, chatId, message,
            '📦 *NPM INFO*\nUsage: *.dlnpm <package>*\nExample: *.dlnpm express* or *.dlnpm @whiskeysockets/baileys*\nShows registry info only — nothing is installed or run.');
        return;
    }
    if (!/^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/i.test(pkg) || pkg.length > 214) {
        await reply(sock, chatId, message, `❌ "${pkg.slice(0, 60)}" is not a valid npm package name.`);
        return;
    }
    try {
        const path = pkg.split('/').map(encodeURIComponent).join('/');
        const { status, data } = await fetchJson(`https://registry.npmjs.org/${path}/latest`, { timeout: 30000 });
        if (status === 404 || !data?.name) {
            await reply(sock, chatId, message, `❌ Package *${pkg}* was not found on the npm registry.`);
            return;
        }
        if (status !== 200) throw new Error(`Registry returned HTTP ${status}`);
        const license = typeof data.license === 'string' ? data.license
            : (data.license?.type || (Array.isArray(data.licenses) ? data.licenses.map((l) => l.type).join(', ') : '') || 'Not specified');
        const homepage = data.homepage || (typeof data.repository === 'string' ? data.repository : data.repository?.url) || '';
        const lines = [
            `📦 *${data.name}*`,
            `Version: ${data.version || 'unknown'}`,
            data.description ? `About: ${String(data.description).slice(0, 300)}` : '',
            `License: ${license}`,
            homepage ? `Homepage: ${String(homepage).replace(/^git\+/, '').replace(/\.git$/, '')}` : '',
            data.dist?.tarball ? `Tarball: ${data.dist.tarball}` : '',
            `Registry: https://www.npmjs.com/package/${data.name}`,
            '',
            '_Info only — nothing was installed or executed._'
        ].filter(Boolean);
        await reply(sock, chatId, message, lines.join('\n'));
    } catch (err) {
        console.error('[DLNPM]', err?.message || err);
        await reply(sock, chatId, message, `❌ Could not fetch npm info for *${pkg}*: ${String(err?.message || err).slice(0, 160)}`);
    }
}

/* ------------------------------- sound1-16 ------------------------------ */
// Plain string literals only (no interpolation) so every filter stays auditable.
// Pitch shifts use asetrate + atempo to keep duration roughly natural.
const SOUND_PRESETS = [
    { name: 'Bass Boost', filter: 'equalizer=f=54:width_type=o:width=2:g=18,equalizer=f=120:width_type=o:width=2:g=8,alimiter=limit=0.95' },
    { name: 'Echo Hall', filter: 'aecho=0.8:0.85:900|1800:0.35|0.2,aresample=44100' },
    { name: 'Telephone / Radio', filter: 'highpass=f=500,lowpass=f=2800,acompressor=threshold=0.05:ratio=8,volume=1.6' },
    { name: 'Underwater', filter: 'lowpass=f=450,aecho=0.8:0.7:120:0.25,volume=1.8' },
    { name: 'Megaphone', filter: 'highpass=f=900,lowpass=f=3800,acrusher=bits=8:mix=0.35,acompressor=threshold=0.03:ratio=10,volume=1.7' },
    { name: 'Slowed + Reverb', filter: 'aresample=44100,asetrate=37485,aresample=44100,atempo=1.05,aecho=0.8:0.88:80|160|320:0.4|0.3|0.2' },
    { name: 'Sped Up', filter: 'aresample=44100,asetrate=57330,aresample=44100' },
    { name: '8D Audio', filter: 'apulsator=hz=0.125' },
    { name: 'Robot Lite', filter: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75,volume=1.4" },
    { name: 'Chipmunk Lite', filter: 'aresample=44100,asetrate=57330,aresample=44100,atempo=0.7692' },
    { name: 'Deep Lite', filter: 'aresample=44100,asetrate=35280,aresample=44100,atempo=1.25' },
    { name: 'Reverse Lite', filter: 'areverse,volume=0.95' },
    { name: 'Tremolo', filter: 'tremolo=f=6:d=0.75' },
    { name: 'Vibrato', filter: 'vibrato=f=6:d=0.55' },
    { name: 'Alien Lite', filter: 'aresample=44100,asetrate=55125,aresample=44100,atempo=0.8,aphaser=in_gain=0.6:out_gain=0.8:delay=3:decay=0.5:speed=2' },
    { name: 'Earrape (capped)', filter: 'volume=4,alimiter=limit=0.98' }
];

async function soundPreset(sock, chatId, message, n) {
    const target = getMediaTarget(message, ['audio', 'video', 'document']);
    const okDoc = target?.kind !== 'document' || /^(audio|video)\//.test(target.mimetype);
    if (!n && (!target || !okDoc)) {
        const lines = SOUND_PRESETS.map((p, i) => `*.sound ${i + 1}* — ${p.name}`);
        await reply(sock, chatId, message,
            `🔊 *SOUND PRESETS* — reply to an audio, voice note or video with *.sound* for a random preset, or pick one:\n\n${lines.join('\n')}`);
        return;
    }
    if (!n) n = randomVariant(SOUND_PRESETS.length);
    const preset = SOUND_PRESETS[n - 1];
    if (!target || !okDoc) {
        await reply(sock, chatId, message,
            `🔊 *.sound ${n}* (${preset.name})\nReply to an audio, voice note or video with *.sound ${n}* to apply it. *.sound* alone picks a random preset (1-16).`);
        return;
    }
    await react(sock, message, '⏳');
    try {
        const input = await downloadMedia(target, MAX_AUDIO_IN);
        const out = await mediaKit().ffmpegConvert(input, mediaKit().extFromMime(target.mimetype), 'mp3',
            ['-vn', '-t', '300', '-af', preset.filter, '-c:a', 'libmp3lame', '-b:a', '128k']);
        await sock.sendMessage(chatId,
            { audio: out, mimetype: 'audio/mpeg', ptt: false, fileName: `sound${n}.mp3` },
            { quoted: message });
        await react(sock, message, '✅');
    } catch (err) {
        console.error(`[SOUND${n}]`, err?.message || err);
        await reply(sock, chatId, message,
            `❌ Could not apply *.sound ${n}* (${preset.name}). Max input 30 MB; make sure the replied media has an audio track.`);
    }
}

/* --------------------------- DP / animal images -------------------------- */

// SFW anime sources already used by lib/waifuApi.js (nekos.best, waifu.pics,
// waifu.im). Each DP number rotates source + category/seed/portrait index so
// numbers are genuinely different variants, with deterministic fallbacks
// (randomuser.me portraits, picsum seeds) when an anime API is down/blocked.
async function nekosBest(cat) {
    const { data } = await fetchJson(`https://nekos.best/api/v2/${cat}?amount=1`, { timeout: 20000 });
    const url = data?.results?.[0]?.url;
    if (!url) throw new Error(`nekos.best ${cat} empty`);
    return fetchImageBuffer(url);
}

async function waifuPics(cat) {
    const { data } = await fetchJson(`https://api.waifu.pics/sfw/${cat}`, { timeout: 20000 });
    if (!data?.url) throw new Error(`waifu.pics ${cat} empty`);
    return fetchImageBuffer(data.url);
}

// nekos.life SFW categories (neko, waifu, fox_girl) — verified working when
// nekos.best IP-blocks and waifu.pics/waifu.im return empty.
async function nekosLife(cat) {
    const { data } = await fetchJson(`https://nekos.life/api/v2/img/${cat}`, { timeout: 20000 });
    if (!data?.url) throw new Error(`nekos.life ${cat} empty`);
    return fetchImageBuffer(data.url);
}

async function waifuIm(tag) {
    const { data } = await fetchJson(
        `https://api.waifu.im/search?is_nsfw=false&limit=1&included_tags=${encodeURIComponent(tag)}`,
        { timeout: 20000 });
    const url = data?.images?.[0]?.url;
    if (!url) throw new Error(`waifu.im ${tag} empty`);
    return fetchImageBuffer(url);
}

async function firstImage(sources) {
    let lastErr;
    for (const src of sources) {
        try { return await src(); } catch (err) { lastErr = err; }
    }
    throw lastErr || new Error('All image sources failed');
}

async function dpImage(sock, chatId, message, gender, n) {
    const label = gender === 'boy' ? `👦 Boy DP ${n} • .boydp random • .boydp ${n} (1-22)` : `👧 Girl DP ${n} • .girldp random • .girldp ${n} (1-22)`;
    const portraitIdx = (n * 7 + (gender === 'boy' ? 3 : 11)) % 100;
    const portrait = () => fetchImageBuffer(
        `https://randomuser.me/api/portraits/${gender === 'boy' ? 'men' : 'women'}/${portraitIdx}.jpg`);
    const seeded = () => fetchImageBuffer(`https://picsum.photos/seed/${gender}dp${n}/600/600`);
    const girlCats = ['waifu', 'neko', 'kitsune'];
    const anime = gender === 'boy'
        ? () => nekosBest('husbando')
        : async () => {
            const cat = girlCats[n % girlCats.length];
            try { return await nekosBest(cat); }
            catch (_) { return nekosLife(cat === 'kitsune' ? 'fox_girl' : cat); }
        };

    // Rotate the primary source by number so variants differ in kind, not
    // just in which random image an API happened to return.
    const rotation = [anime, portrait, seeded];
    const ordered = [rotation[n % 3], portrait, seeded, anime];
    try {
        const buffer = await firstImage(ordered);
        await sendImage(sock, chatId, message, buffer, label);
    } catch (err) {
        console.error(`[DP] ${gender}dp${n}:`, err?.message || err);
        await reply(sock, chatId, message, `❌ Could not fetch ${label} right now. Try again in a moment.`);
    }
}

async function dogImage(sock, chatId, message) {
    try {
        const buffer = await firstImage([
            async () => {
                const { data } = await fetchJson('https://dog.ceo/api/breeds/image/random', { timeout: 20000 });
                if (data?.status !== 'success' || !data?.message) throw new Error('dog.ceo empty');
                return fetchImageBuffer(data.message);
            },
            () => fetchImageBuffer('https://placedog.net/600/600/random')
        ]);
        await sendImage(sock, chatId, message, buffer, '🐶 Dog');
    } catch (err) {
        console.error('[DOG]', err?.message || err);
        await reply(sock, chatId, message, '❌ Could not fetch a dog photo right now. Try again in a moment.');
    }
}

async function animeGirl(sock, chatId, message, n) {
    // Categories: 1=waifu, 2=neko, 3=megumin, 4=kitsune, 5=shinobu.
    const plans = {
        1: { label: '🌸 Anime Girl 1 • .animegirl random • .animegirl 1 (1-5)', sources: [() => waifuPics('waifu'), () => nekosBest('waifu'), () => nekosLife('waifu')] },
        2: { label: '🐱 Anime Girl 2 • .animegirl random • .animegirl 2 (1-5)', sources: [() => waifuPics('neko'), () => nekosBest('neko'), () => nekosLife('neko')] },
        3: { label: '💥 Anime Girl 3 • .animegirl random • .animegirl 3 (1-5)', sources: [() => waifuPics('megumin'), () => nekosBest('waifu'), () => nekosLife('waifu')] },
        4: { label: '🦊 Anime Girl 4 • .animegirl random • .animegirl 4 (1-5)', sources: [() => nekosBest('kitsune'), () => nekosLife('fox_girl'), () => waifuIm('kitsune')] },
        5: { label: '🌸 Anime Girl 5 • .animegirl random • .animegirl 5 (1-5)', sources: [() => waifuPics('shinobu'), () => waifuIm('shinobu'), () => nekosLife('waifu'), () => nekosBest('neko')] }
    };
    const plan = plans[n];
    try {
        const buffer = await firstImage(plan.sources);
        await sendImage(sock, chatId, message, buffer, plan.label);
    } catch (err) {
        console.error(`[ANIMEGIRL${n}]`, err?.message || err);
        await reply(sock, chatId, message, `❌ Could not fetch anime girl ${n} right now. Try again in a moment.`);
    }
}

/* --------------------------- image enhancement -------------------------- */

function imageTarget(message) {
    const target = getMediaTarget(message, ['image', 'document', 'sticker']);
    if (!target) return null;
    if (target.kind === 'document' && !/^image\//.test(target.mimetype)) return null;
    return target;
}

async function withRepliedImage(sock, chatId, message, cmdLabel, fn) {
    const target = imageTarget(message);
    if (!target) {
        await reply(sock, chatId, message, `🖼️ Reply to an image with *.${cmdLabel}* (or send an image with *.${cmdLabel}* as the caption).`);
        return;
    }
    await react(sock, message, '⏳');
    try {
        const input = await downloadMedia(target, MAX_IMAGE_IN);
        await fn(input, target);
        await react(sock, message, '✅');
    } catch (err) {
        console.error(`[${cmdLabel.toUpperCase()}]`, err?.message || err);
        await reply(sock, chatId, message,
            `❌ *.${cmdLabel}* failed: ${String(err?.message || err).slice(0, 180)}`);
    }
}

async function ffmpegImage(input, target, filter, outExt = 'jpg') {
    const inExt = mediaKit().extFromMime(target.mimetype) === 'bin' ? 'jpg' : mediaKit().extFromMime(target.mimetype);
    const args = ['-frames:v', '1'];
    if (filter) args.push('-vf', filter);
    if (outExt === 'jpg') args.push('-q:v', '2');
    return mediaKit().ffmpegConvert(input, inExt, outExt, args, { timeout: 120000 });
}

// AI upscale via the same keyless provider commands/remini.js already uses
// (api.siputzx.my.id iloveimg/upscale). It exposes no documented scale
// parameter, so the requested scale is passed along but the provider decides
// the output size; the caption says so. Any failure falls back to local
// ffmpeg scaling, which honours the requested scale (capped at 4x / 4096px).
async function aiUpscale(input, requestedScale) {
    const url = await mediaKit().uploadTemp(input, 'upscale.jpg', '1h');
    const api = `https://api.siputzx.my.id/api/iloveimg/upscale?image=${encodeURIComponent(url)}&scale=${requestedScale}`;
    const { res, buf, contentType } = await fetchWithTimeout(api, { timeout: 45000, maxBytes: MAX_IMAGE_IN });
    const head = buf.slice(0, 16).toString('utf8').trimStart();
    if (!res.ok || buf.length < 1024 || head.startsWith('{') || head.startsWith('<') ||
        (contentType && !contentType.startsWith('image/'))) {
        throw new Error(`AI upscale provider unavailable (HTTP ${res.status})`);
    }
    return buf;
}

async function upscale(sock, chatId, message, n) {
    const capped = Math.min(n, 4);
    await withRepliedImage(sock, chatId, message, `upscale ${n}`, async (input, target) => {
        try {
            const out = await aiUpscale(input, n);
            await sendImage(sock, chatId, message, out,
                `✨ Upscale ${n} — AI provider output (provider chooses final size; requested ${n}x)`);
            return;
        } catch (err) {
            console.warn(`[UPSCALE${n}] AI provider failed, local fallback:`, err?.message || err);
        }
        // Sharpening rises slightly with n so upscale5..16 still differ even
        // though the scale itself is capped at 4x for file size.
        const sharp = (0.6 + Math.min(n, 16) * 0.05).toFixed(2);
        const filter = `scale=w='min(iw*${capped}\\,4096)':h=-2:flags=lanczos,unsharp=5:5:${sharp}:5:5:0.0`;
        const out = await ffmpegImage(input, target, filter);
        await sendImage(sock, chatId, message, out,
            `✨ Upscale ${n} — local ffmpeg ${capped}x lanczos + sharpen${n > 4 ? ' (scale capped at 4x / 4096px for WhatsApp size)' : ''}`);
    });
}

async function enhance(sock, chatId, message, n) {
    // The remini/upscale providers expose no strength parameter, so enhanceN
    // is done locally where the strength is real and distinct per number.
    const amount = 0.5 + (n - 1) * (1.9 / 15);
    const contrast = 1.03 + (n - 1) * (0.15 / 15);
    const saturation = 1.05 + (n - 1) * (0.25 / 15);
    await withRepliedImage(sock, chatId, message, `enhance ${n}`, async (input, target) => {
        const filter = `unsharp=5:5:${amount}:5:5:0.0,eq=contrast=${contrast}:saturation=${saturation}`;
        const out = await ffmpegImage(input, target, filter);
        await sendImage(sock, chatId, message, out,
            `✨ Enhance ${n} — local ffmpeg sharpen/contrast/saturation at strength ${n}`);
    });
}

async function unblur(sock, chatId, message) {
    await withRepliedImage(sock, chatId, message, 'unblur', async (input, target) => {
        const out = await ffmpegImage(input, target,
            'unsharp=7:7:2.2:7:7:0.0,eq=contrast=1.08:brightness=0.01');
        await sendImage(sock, chatId, message, out,
            '🔎 Unblur — local ffmpeg strong sharpening (helps mild blur; cannot invent lost detail)');
    });
}

async function blurface(sock, chatId, message) {
    await withRepliedImage(sock, chatId, message, 'blurface', async (input, target) => {
        const out = await ffmpegImage(input, target, 'boxblur=lr=24:lp=3:cr=24:cp=3');
        await sendImage(sock, chatId, message, out,
            '🌫️ Blur — full-image blur (no face detection, so the whole image is blurred for privacy)');
    });
}

async function colorize(sock, chatId, message) {
    // No colourisation API is configured in this bot and ffmpeg cannot truly
    // colourise a greyscale photo, so say so instead of faking a result.
    await reply(sock, chatId, message,
        '🎨 *Colorize*\nA real colourisation API is not available in this bot right now, so I cannot honestly colourise that photo.\n' +
        'What I can do: reply to the image with *.enhance 8* (sharpen/contrast/colour boost) or *.upscale 2* (bigger + sharper).');
}

async function removebg2(sock, chatId, message, arg) {
    // Alternate route into the existing background remover.
    try {
        const removebg = require('./removebg');
        const urlArg = String(arg || '').trim();
        await removebg.exec(sock, message, /^https?:\/\//i.test(urlArg) ? [urlArg] : []);
    } catch (err) {
        console.error('[REMOVEBG2]', err?.message || err);
        await reply(sock, chatId, message, '❌ Background remover is unavailable right now. Try *.removebg* replying to the image.');
    }
}

/* ------------------------------ fancy fonts ----------------------------- */

function mathStyle(upperBase, lowerBase, digitBase, exceptions = {}) {
    return (text) => [...String(text)].map((c) => {
        if (exceptions[c]) return exceptions[c];
        if (c >= 'A' && c <= 'Z' && upperBase) return String.fromCodePoint(upperBase + c.charCodeAt(0) - 65);
        if (c >= 'a' && c <= 'z' && lowerBase) return String.fromCodePoint(lowerBase + c.charCodeAt(0) - 97);
        if (c >= '0' && c <= '9' && digitBase) return String.fromCodePoint(digitBase + c.charCodeAt(0) - 48);
        return c;
    }).join('');
}

function mapStyle(lower, upper, digits) {
    const L = [...lower];
    const U = upper ? [...upper] : L;
    const D = digits ? [...digits] : null;
    return (text) => [...String(text)].map((c) => {
        if (c >= 'a' && c <= 'z') return L[c.charCodeAt(0) - 97] || c;
        if (c >= 'A' && c <= 'Z') return U[c.charCodeAt(0) - 65] || c;
        if (c >= '0' && c <= '9' && D) return D[c.charCodeAt(0) - 48] || c;
        return c;
    }).join('');
}

const combining = (mark) => (text) =>
    [...String(text)].map((c) => (c === ' ' || c === '\n' ? c : c + mark)).join('');

const FONT_BASE = [
    ['Bold', mathStyle(0x1D400, 0x1D41A, 0x1D7CE)],
    ['Italic', mathStyle(0x1D434, 0x1D44E, null, { h: 'ℎ' })],
    ['Bold Italic', mathStyle(0x1D468, 0x1D482, null)],
    ['Script', mathStyle(0x1D49C, 0x1D4B6, null,
        { B: 'ℬ', E: 'ℰ', F: 'ℱ', H: 'ℋ', I: 'ℐ', L: 'ℒ', M: 'ℳ', R: 'ℛ', e: 'ℯ', g: 'ℊ', o: 'ℴ' })],
    ['Bold Script', mathStyle(0x1D4D0, 0x1D4EA, null)],
    ['Fraktur', mathStyle(0x1D504, 0x1D51E, null, { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' })],
    ['Bold Fraktur', mathStyle(0x1D56C, 0x1D586, null)],
    ['Double Struck', mathStyle(0x1D538, 0x1D552, 0x1D7D8,
        { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' })],
    ['Sans', mathStyle(0x1D5A0, 0x1D5BA, 0x1D7E2)],
    ['Sans Bold', mathStyle(0x1D5D4, 0x1D5EE, 0x1D7EC)],
    ['Sans Italic', mathStyle(0x1D608, 0x1D622, null)],
    ['Sans Bold Italic', mathStyle(0x1D63C, 0x1D656, null)],
    ['Monospace', mathStyle(0x1D670, 0x1D68A, 0x1D7F6)],
    ['Circled', (t) => [...t].map((c) => {
        if (c >= 'A' && c <= 'Z') return String.fromCodePoint(0x24B6 + c.charCodeAt(0) - 65);
        if (c >= 'a' && c <= 'z') return String.fromCodePoint(0x24D0 + c.charCodeAt(0) - 97);
        if (c === '0') return '⓪';
        if (c >= '1' && c <= '9') return String.fromCodePoint(0x2460 + c.charCodeAt(0) - 49);
        return c;
    }).join('')],
    ['Black Circled', (t) => [...t].map((c) => {
        const u = c.toUpperCase();
        return u >= 'A' && u <= 'Z' && /[a-z]/i.test(c) ? String.fromCodePoint(0x1F150 + u.charCodeAt(0) - 65) : c;
    }).join('')],
    ['Squared', (t) => [...t].map((c) => {
        const u = c.toUpperCase();
        return /[a-z]/i.test(c) ? String.fromCodePoint(0x1F130 + u.charCodeAt(0) - 65) : c;
    }).join('')],
    ['Black Squared', (t) => [...t].map((c) => {
        const u = c.toUpperCase();
        return /[a-z]/i.test(c) ? String.fromCodePoint(0x1F170 + u.charCodeAt(0) - 65) : c;
    }).join('')],
    ['Parenthesized', (t) => [...t].map((c) => {
        const l = c.toLowerCase();
        if (/[a-z]/i.test(c)) return String.fromCodePoint(0x249C + l.charCodeAt(0) - 97);
        if (c >= '1' && c <= '9') return String.fromCodePoint(0x2474 + c.charCodeAt(0) - 49);
        return c;
    }).join('')],
    ['Fullwidth', (t) => [...t].map((c) => (c === ' ' ? '　'
        : c >= '!' && c <= '~' ? String.fromCharCode(c.charCodeAt(0) + 0xFEE0) : c)).join('')],
    ['Vaporwave', (t) => [...t].map((c) => (c === ' ' ? '　　'
        : c >= '!' && c <= '~' ? String.fromCharCode(c.charCodeAt(0) + 0xFEE0) + ' ' : c)).join('').trim()],
    ['Small Caps', mapStyle('ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘꞯʀꜱᴛᴜᴠᴡxʏᴢ')],
    ['Superscript', mapStyle('ᵃᵇᶜᵈᵉᶠᵍʰⁱʲᵏˡᵐⁿᵒᵖqʳˢᵗᵘᵛʷˣʸᶻ', null, '⁰¹²³⁴⁵⁶⁷⁸⁹')],
    ['Subscript', mapStyle('ₐbcdₑfgₕᵢⱼₖₗₘₙₒₚqᵣₛₜᵤᵥwₓyz', null, '₀₁₂₃₄₅₆₇₈₉')],
    ['Upside Down', (t) => [...mapStyle('ɐqɔpǝɟƃɥᴉɾʞʅɯuodbɹsʇnʌʍxʎz', null, '0ƖᘔƐㄣϛ9ㄥ86')(t)]
        .reverse().join('').replace(/\?/g, '¿').replace(/!/g, '¡')],
    ['Mirror', (t) => [...mapStyle('ɒdɔbɘᎸӘʜiႱʞ|mᴎoqɿƨƚuvwxγƨ')(t)].reverse().join('')],
    ['Regional Flags', (t) => [...t].map((c) => {
        const u = c.toUpperCase();
        return /[a-z]/i.test(c) ? String.fromCodePoint(0x1F1E6 + u.charCodeAt(0) - 65) + ' ' : c;
    }).join('').trim()],
    ['Leet', (t) => [...t].map((c) => ({ a: '4', A: '4', b: '8', B: '8', e: '3', E: '3', g: '6', G: '6',
        i: '1', I: '1', l: '1', L: '1', o: '0', O: '0', s: '5', S: '5', t: '7', T: '7', z: '2', Z: '2' }[c] || c)).join('')],
    ['Greek Look', mapStyle('αbcdεfghιjκlmnοpqrsτuvωxyz')],
    ['Faux Cyrillic', mapStyle('дbcdэfghiјklmиopqrяstuvшxуz',
        'ДБCDЭFGHIJKЛMИOPQRЯSTUVШXУZ')],
    ['Alternating Case', (t) => [...t].map((c, i) => (i % 2 ? c.toUpperCase() : c.toLowerCase())).join('')],
    ['Spaced', (t) => [...t].join(' ')],
    ['Zalgo Lite', (t) => [...t].map((c) => (c === ' ' ? c : c + '̀́̈́')).join('')],
    ['Underlined', combining('̲')],
    ['Double Underlined', combining('̳')],
    ['Strikethrough', combining('̶')],
    ['Slashed', combining('̸')],
    ['Tilde Overlay', combining('̃')],
    ['Dot Above', combining('̇')],
    ['Dot Below', combining('̣')],
    ['Ring Above', combining('̊')],
    ['Diaeresis', combining('̈')],
    ['Keycap', combining('⃣')],
    ['Hearts Between', (t) => [...t].join('♡')],
    ['Stars Between', (t) => [...t].join('★')],
    ['Boxed', (t) => `【${t}】`],
    ['Corner Brackets', (t) => `『${t}』`],
    ['Guillemets', (t) => `«${t}»`],
    ['Sparkle Wrap', (t) => `✧ ${t} ✧`],
    ['Wave Wrap', (t) => `~${t}~`]
];

// Numbers past the distinct base styles combine a base style with a
// decoration, so every font1..font105 output still differs for the same text.
const FONT_DECORATIONS = [
    (t) => [...t].map((c) => (c === ' ' ? c : c + '̲')).join(''),
    (t) => `✦ ${t} ✦`,
    (t) => `【${t}】`,
    (t) => `♡ ${t} ♡`
];

function fontStyle(n, text) {
    if (n <= FONT_BASE.length) return FONT_BASE[n - 1][1](text);
    const idx = n - FONT_BASE.length - 1;
    const base = FONT_BASE[idx % FONT_BASE.length][1](text);
    const deco = FONT_DECORATIONS[Math.floor(idx / FONT_BASE.length) % FONT_DECORATIONS.length];
    return deco(base);
}

const FONT_MAX = 200;

async function fontCommand(sock, chatId, message, cmd, arg) {
    // .font <text> random style; .font 42 <text> / .font42 <text> style 42;
    // .font alone lists styles. .fancy is an unlisted alias (style 4).
    let n = null;
    let text = String(arg || '').trim();
    const numbered = /^font(\d+)$/.exec(cmd);
    if (numbered) {
        n = Number(numbered[1]);
        if (n < 1 || n > 105) {
            await reply(sock, chatId, message,
                `❌ *.font* styles run 1-105. Send *.font hello* for a random style, or *.font 42 hello* / *.font42 hello* to pick one.`);
            return;
        }
    } else if (cmd === 'font') {
        const parsed = parseVariantArg(text, 105, 'font');
        if (parsed.error) { await reply(sock, chatId, message, parsed.error); return; }
        if (parsed.n) { n = parsed.n; text = parsed.rest; }
    } else if (cmd === 'fancy') {
        n = 4;
    }
    text = text.slice(0, FONT_MAX);
    if (!text) {
        if (cmd === 'font' && !n) {
            const lines = FONT_BASE.map(([name, fn], i) => `*.font ${i + 1}* ${name}: ${fn('Abc 123')}`);
            await reply(sock, chatId, message,
                `🔤 *FANCY FONTS* — *.font hello* sends a random style (1-105). ` +
                `Pick one with *.font 42 hello* or *.font42 hello*.\n\n${lines.join('\n')}`);
            return;
        }
        await reply(sock, chatId, message,
            `🔤 Usage: *.font <text>* for a random style, or *.font ${n || 42} <text>* for style ${n || 42} (1-105).\nExample: *.font hello*`);
        return;
    }
    if (!n) n = randomVariant(105);
    await reply(sock, chatId, message, fontStyle(n, text));
}

/* ------------------------- toimg / tomp4 / fakechat ---------------------- */

async function toimg(sock, chatId, message) {
    const target = getMediaTarget(message, ['sticker', 'document']);
    const okDoc = target?.kind !== 'document' || /webp|sticker/.test(target.mimetype);
    if (!target || !okDoc) {
        await reply(sock, chatId, message, '🖼️ Reply to a *sticker* with *.toimg* to get it as an image.');
        return;
    }
    await react(sock, message, '⏳');
    try {
        const input = await downloadMedia(target, MAX_IMAGE_IN);
        const out = await mediaKit().ffmpegConvert(input, 'webp', 'png', ['-frames:v', '1']);
        await sendImage(sock, chatId, message, out, target.animated
            ? '🖼️ Sticker → image (animated sticker: first frame only — use *.tomp4* for the animation)'
            : '🖼️ Sticker → image');
        await react(sock, message, '✅');
    } catch (err) {
        console.error('[TOIMG]', err?.message || err);
        await reply(sock, chatId, message, '❌ Could not convert that sticker to an image.');
    }
}

async function tomp4(sock, chatId, message) {
    const target = getMediaTarget(message, ['sticker', 'video', 'document']);
    const okDoc = target?.kind !== 'document' || /^(video)\//.test(target.mimetype) || /webp|gif/.test(target.mimetype);
    if (!target || !okDoc) {
        await reply(sock, chatId, message,
            '🎬 Reply to an *animated sticker, GIF or video* with *.tomp4* to get an MP4.');
        return;
    }
    await react(sock, message, '⏳');
    try {
        const input = await downloadMedia(target, MAX_DOWNLOAD);
        const inExt = target.kind === 'sticker' ? 'webp' : mediaKit().extFromMime(target.mimetype);
        const out = await mediaKit().ffmpegConvert(input, inExt, 'mp4',
            ['-t', '60', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-c:v', 'libx264',
                '-preset', 'ultrafast', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an'],
            { timeout: 120000 });
        await sock.sendMessage(chatId,
            { video: out, mimetype: 'video/mp4', fileName: 'converted.mp4', caption: '🎬 Converted to MP4' },
            { quoted: message });
        await react(sock, message, '✅');
    } catch (err) {
        console.error('[TOMP4]', err?.message || err);
        await reply(sock, chatId, message,
            '❌ Could not convert that to MP4. Static stickers have no animation — use *.toimg* for those.');
    }
}

async function fakechat(sock, chatId, message, arg) {
    const text = String(arg || '').trim().slice(0, 500);
    if (!text) {
        await reply(sock, chatId, message,
            '💬 Usage: *.fakechat <text>*\nMakes a fun quoted-style message. It is clearly labelled as fake.');
        return;
    }
    const quoted = text.split('\n').map((l) => `┃ ${l}`).join('\n');
    await reply(sock, chatId, message,
        `💬 *Fake chat (fun — not a real message)*\n┏━━━━━━━━━━━━━━\n${quoted}\n┗━━━━━━━━━━━━━━`);
}

/* -------------------------------- router -------------------------------- */

const COMMANDS = [
    'igmp3', 'dlnpm',
    'sound', 'boydp', 'girldp', 'dog', 'animegirl',
    'upscale', 'enhance',
    'colorize', 'unblur', 'blurface', 'removebg2',
    'font', 'fancy',
    'toimg', 'tomp4', 'fakechat'
];
const COMMAND_SET = new Set(COMMANDS);
// Numbered forms are aliases of the base command, not separate commands.
const PATTERN = VARIANT_PATTERN;

async function handle(sock, chatId, message, cmd, arg, ctx = {}) {
    void ctx; // no owner-only commands in this pack
    const name = String(cmd || '').toLowerCase().replace(/^\./, '').trim();
    const numbered = VARIANT_PATTERN.exec(name);
    if (!COMMAND_SET.has(name) && !numbered) return false;
    const argument = typeof arg === 'string' && arg.trim() ? arg : getCommandArg(message);

    // Resolve variant number: ".girldp7" or ".girldp 7"; none = random.
    const variant = async (base) => {
        const max = VARIANT_RANGES[base];
        if (numbered && numbered[1] === base) {
            const n = Number(numbered[2]);
            if (n < 1 || n > max) {
                await reply(sock, chatId, message,
                    `❌ *.${base}* variants run 1-${max}. Send *.${base}* for a random one, or *.${base} ${Math.min(7, max)}* / *.${base}${Math.min(7, max)}* to pick one.`);
                return undefined; // error already replied
            }
            return n;
        }
        const parsed = parseVariantArg(argument, max, base);
        if (parsed.error) { await reply(sock, chatId, message, parsed.error); return undefined; }
        return parsed.n; // may be null = random (sound handles its own list)
    };

    if (name === 'igmp3') await igmp3(sock, chatId, message, argument);
    else if (name === 'dlnpm') await dlnpm(sock, chatId, message, argument);
    else if (name === 'sound' || numbered?.[1] === 'sound') {
        const n = await variant('sound');
        if (n !== undefined) await soundPreset(sock, chatId, message, n || 0);
    } else if (name === 'boydp' || numbered?.[1] === 'boydp') {
        const n = await variant('boydp');
        if (n !== undefined) await dpImage(sock, chatId, message, 'boy', n || randomVariant(22));
    } else if (name === 'girldp' || numbered?.[1] === 'girldp') {
        const n = await variant('girldp');
        if (n !== undefined) await dpImage(sock, chatId, message, 'girl', n || randomVariant(22));
    } else if (name === 'dog') await dogImage(sock, chatId, message);
    else if (name === 'animegirl' || numbered?.[1] === 'animegirl') {
        const n = await variant('animegirl');
        if (n !== undefined) await animeGirl(sock, chatId, message, n || randomVariant(5));
    } else if (name === 'upscale' || numbered?.[1] === 'upscale') {
        const n = await variant('upscale');
        if (n !== undefined) await upscale(sock, chatId, message, n || [2, 3, 4][Math.floor(Math.random() * 3)]);
    } else if (name === 'enhance' || numbered?.[1] === 'enhance') {
        const n = await variant('enhance');
        if (n !== undefined) await enhance(sock, chatId, message, n || [1, 4, 8, 16][Math.floor(Math.random() * 4)]);
    } else if (name === 'colorize') await colorize(sock, chatId, message);
    else if (name === 'unblur') await unblur(sock, chatId, message);
    else if (name === 'blurface') await blurface(sock, chatId, message);
    else if (name === 'removebg2') await removebg2(sock, chatId, message, argument);
    else if (name === 'font' || name === 'fancy' || numbered?.[1] === 'font') {
        await fontCommand(sock, chatId, message, name, argument);
    } else if (name === 'toimg') await toimg(sock, chatId, message);
    else if (name === 'tomp4') await tomp4(sock, chatId, message);
    else if (name === 'fakechat') await fakechat(sock, chatId, message, argument);
    else return false;
    return true;
}

module.exports = { handle, COMMANDS, PATTERN };
