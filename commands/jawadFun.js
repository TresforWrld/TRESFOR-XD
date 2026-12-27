/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/jawadFun.js
 * Description : JAWAD-MD-style FUN / TOOLS / SPORTS commands plus a few
 *               popular-bot extras. Plain-text replies only: the socket
 *               wrapper applies the universal Unicode frame automatically.
 *               Self-contained, no new dependencies (global fetch, Node>=18).
 * Export      : { handle, COMMANDS }
 *               async handle(sock, chatId, message, cmd, arg, ctx)
 *               -> true if handled, false otherwise. ctx = { isOwner }.
 * ============================================================================ */

'use strict';

let settings = {};
try { settings = require('../settings') || {}; } catch (_) { settings = {}; }
const { resolveMention } = require('../lib/mentionTarget');

/* ------------------------------- helpers ------------------------------- */

async function reply(sock, chatId, message, text, mentions) {
    const payload = { text: String(text) };
    const list = [...new Set((mentions || []).filter(Boolean)
        .map((m) => (typeof m === 'string' ? m : (m.phoneNumber || m.jid || m.id || m.lid || '')))
        .filter(Boolean))];
    if (list.length) payload.mentions = list;
    await sock.sendMessage(chatId, payload, message ? { quoted: message } : undefined);
}

function senderJid(message) {
    return (message && message.key && (message.key.participant || message.key.remoteJid)) || '';
}

function contextInfo(message) {
    const m = (message && message.message) || {};
    return (m.extendedTextMessage && m.extendedTextMessage.contextInfo)
        || (m.imageMessage && m.imageMessage.contextInfo)
        || (m.videoMessage && m.videoMessage.contextInfo)
        || {};
}

function mentionedJids(message) {
    const list = contextInfo(message).mentionedJid;
    return Array.isArray(list) ? list.filter(Boolean) : [];
}

function targetJid(message, arg) {
    const mentioned = mentionedJids(message);
    if (mentioned.length) return mentioned[0];
    const quoted = contextInfo(message).participant;
    if (quoted) return quoted;
    const digits = String(arg || '').replace(/[^0-9]/g, '');
    if (digits.length >= 7 && digits.length <= 15) return digits + '@s.whatsapp.net';
    return senderJid(message);
}

function tag(jid) {
    const raw = (jid && typeof jid === 'object')
        ? (jid.phoneNumber || jid.jid || jid.id || jid.lid || '')
        : jid;
    return '@' + String(raw || '').split('@')[0].split(':')[0];
}

function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function pct(min, max) {
    const lo = min == null ? 0 : min;
    const hi = max == null ? 100 : max;
    return lo + Math.floor(Math.random() * (hi - lo + 1));
}
function bar(value, width) {
    const w = width || 10;
    const filled = Math.round((Math.max(0, Math.min(100, value)) / 100) * w);
    return '█'.repeat(filled) + '░'.repeat(w - filled);
}
function hashCode(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return Math.abs(h);
}
function seededPick(arr, seed) { return arr[hashCode(seed) % arr.length]; }

async function randomMember(sock, chatId, exclude) {
    try {
        if (!String(chatId).endsWith('@g.us') || !sock.groupMetadata) return null;
        const meta = await sock.groupMetadata(chatId);
        const participants = ((meta && meta.participants) || []).filter((p) => p && (p.id || p.lid || p.phoneNumber));
        const excludeBare = String(exclude || '').split('@')[0].split(':')[0];
        const filtered = participants.filter((p) => ![p.id, p.lid, p.phoneNumber]
            .some((v) => v && String(v).split('@')[0].split(':')[0] === excludeBare));
        const pool = filtered.length ? filtered : participants;
        return pool.length ? pick(pool) : null;
    } catch (_) { return null; }
}

async function fetchJson(url, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || 8000);
    try {
        const res = await fetch(url, {
            signal: controller.signal,
            headers: { 'User-Agent': 'TRESFOR-XD/2.0 (+ANICADE Tech)', Accept: 'application/json' }
        });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return await res.json();
    } finally { clearTimeout(timer); }
}

function cleanArg(arg) { return String(arg || '').trim(); }
function truncate(text, max) {
    const s = String(text || '');
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

/* --------------------------------- data -------------------------------- */

const EMOJIS = [
    ['😀', 'Grinning Face', 'pure happiness'], ['😂', 'Face with Tears of Joy', 'laughing hard'],
    ['🥰', 'Smiling Face with Hearts', 'warm affection'], ['😎', 'Smiling Face with Sunglasses', 'cool and confident'],
    ['🤔', 'Thinking Face', 'deep in thought'], ['🔥', 'Fire', 'something is hot / excellent'],
    ['💯', 'Hundred Points', 'perfect score, keep it 100'], ['🎉', 'Party Popper', 'celebration time'],
    ['🌍', 'Earth Globe', 'the world / Africa-Europe view'], ['⚡', 'High Voltage', 'energy and speed'],
    ['🚀', 'Rocket', 'launching to new heights'], ['💎', 'Gem Stone', 'rare and valuable'],
    ['🦁', 'Lion', 'courage and pride'], ['🌙', 'Crescent Moon', 'night and calm'],
    ['☀️', 'Sun', 'a bright day ahead'], ['🍕', 'Pizza', 'food o’clock'],
    ['⚽', 'Soccer Ball', 'match day'], ['🎧', 'Headphones', 'music mode on'],
    ['📱', 'Mobile Phone', 'always connected'], ['🤖', 'Robot', 'bot power'],
    ['👑', 'Crown', 'royalty / the boss'], ['💪', 'Flexed Biceps', 'strength and effort'],
    ['🙏', 'Folded Hands', 'please / thank you / prayer'], ['✨', 'Sparkles', 'magic and shine'],
    ['🌈', 'Rainbow', 'hope after the rain'], ['🦋', 'Butterfly', 'transformation'],
    ['🐘', 'Elephant', 'wisdom and memory'], ['🏆', 'Trophy', 'winner energy'],
    ['❤️', 'Red Heart', 'love'], ['👍', 'Thumbs Up', 'approved'],
    ['🫡', 'Saluting Face', 'respect, sir'], ['🥳', 'Partying Face', 'party mode']
];

const PICKUP_LINES = [
    'Are you Wi-Fi? Because I am really feeling the connection. 📶',
    'Do you have a map? I keep getting lost in your smile. 🗺️',
    'Are you a parking ticket? Because you have “fine” written all over you. 😄',
    'Is your name Google? Because you have everything I have been searching for. 🔎',
    'Are you made of copper and tellurium? Because you are Cu-Te. 🧪',
    'Do you like raisins? How about a date? 🌴',
    'Are you a camera? Every time I look at you, I smile. 📸',
    'If you were a vegetable, you would be a cute-cumber. 🥒',
    'Are you French? Because Eiffel for you. 🗼',
    'Do you have a Band-Aid? I scraped my knee falling for you. 🩹',
    'Are you a magician? Whenever I look at you, everyone else disappears. ✨',
    'Is it hot in here, or is it just you? ☀️',
    'Are you a star? Because your beauty lights up the night. ⭐',
    'Can I follow you home? My parents always told me to follow my dreams. 💭',
    'Are you a loan? Because you have my interest. 💸',
    'Do you believe in love at first sight, or should I walk by again? 👀'
];

const GREEN_FLAGS = [
    'They listen properly and remember the small things. 🟢',
    'They respect your time and reply with honesty. 🟢',
    'They celebrate your wins like they are their own. 🟢',
    'They apologise sincerely and actually change. 🟢',
    'They are kind to waiters, guards and strangers. 🟢',
    'They communicate clearly instead of playing games. 🟢',
    'They support your goals, even the big scary ones. 🟢',
    'They keep their promises — big and small. 🟢',
    'They respect boundaries without making it a drama. 🟢',
    'They make you laugh on your worst days. 🟢',
    'They are consistent: same energy in private and public. 🟢',
    'They ask how your day was — and wait for the real answer. 🟢'
];

const CAKES = [
    ['🎂', 'Birthday Cake', 'with extra sprinkles and zero calories (in chat, anyway)'],
    ['🍰', 'Strawberry Shortcake', 'sweet, soft and impossible to refuse'],
    ['🧁', 'Cupcake', 'small cake, big happiness'],
    ['🍫', 'Chocolate Fudge Cake', 'for serious chocolate lovers only'],
    ['🥕', 'Carrot Cake', 'healthy-ish… that is our story and we are sticking to it'],
    ['🍋', 'Lemon Drizzle Cake', 'zesty, bright and refreshing'],
    ['🎂', 'Red Velvet Cake', 'smooth, classy and a little dramatic'],
    ['🍍', 'Pineapple Upside-Down Cake', 'tropical vibes in every slice']
];

const SIGNS = {
    aries: ['♈', 'Mar 21 – Apr 19', 'Fire'], taurus: ['♉', 'Apr 20 – May 20', 'Earth'],
    gemini: ['♊', 'May 21 – Jun 20', 'Air'], cancer: ['♋', 'Jun 21 – Jul 22', 'Water'],
    leo: ['♌', 'Jul 23 – Aug 22', 'Fire'], virgo: ['♍', 'Aug 23 – Sep 22', 'Earth'],
    libra: ['♎', 'Sep 23 – Oct 22', 'Air'], scorpio: ['♏', 'Oct 23 – Nov 21', 'Water'],
    sagittarius: ['♐', 'Nov 22 – Dec 21', 'Fire'], capricorn: ['♑', 'Dec 22 – Jan 19', 'Earth'],
    aquarius: ['♒', 'Jan 20 – Feb 18', 'Air'], pisces: ['♓', 'Feb 19 – Mar 20', 'Water']
};
const HOROSCOPE_LINES = [
    'A small opportunity today grows into something big if you act on it early.',
    'Your patience pays off — someone notices the effort you thought was invisible.',
    'A conversation you have been avoiding goes better than expected. Start it kindly.',
    'Money matters improve when you double-check the details before paying.',
    'Your energy is magnetic today; use it to finish one important task first.',
    'An old friend brings good news. Make time to reply properly.',
    'Trust your first instinct on a decision, then verify the facts once.',
    'Rest is productive today. Recharge before the evening rush.',
    'A creative idea deserves a real test — small steps, today.',
    'Someone appreciates your honesty more than you realise.',
    'Focus beats speed today. One clear goal, done well.',
    'A surprise compliment lifts your mood; pass the kindness on.'
];
const LUCKY_COLORS = ['Sky Blue', 'Emerald Green', 'Gold', 'Royal Purple', 'Coral', 'White', 'Crimson', 'Turquoise', 'Sunset Orange', 'Silver'];

/* Reaction-style fun: [emoji, action lines using {s}=sender {t}=target] */
const REACTIONS = {
    shoot: ['🔫', ['{s} fired a foam dart at {t} — direct hit, zero damage, maximum drama! 🎯', '{s} took the shot… {t} dodged like a movie star! 🕶️']],
    sleep: ['😴', ['{s} is sending {t} to bed. Lights out, phone down! 🌙', '{t} has entered sleep mode. Do not disturb. 💤']],
    smile: ['😊', ['{s} smiled at {t} and the whole chat got brighter. ☀️', '{t}, that smile from {s} deserves a trophy. 🏆']],
    peck: ['😘', ['{s} gave {t} a sweet little peck on the cheek. 💋', 'A tiny peck for {t} from {s}. Cute levels rising! 🥰']],
    blush: ['😳', ['{s} made {t} blush. Mission accomplished. 🌸', '{t} is blushing — {s}, what did you say?! 😄']],
    feed: ['🍽️', ['{s} fed {t} a delicious imaginary meal. Chef’s kiss! 👨‍🍳', '{t} has been fed by {s}. Hunger: defeated. 🍕']],
    shocked: ['😱', ['{s} left {t} absolutely shocked. Jaw: dropped. 😲', '{t} cannot believe what {s} just did! ⚡']],
    bored: ['🥱', ['{s} says {t} looks bored. Someone start a game! 🎮', '{t} is bored — {s} suggests snacks and music. 🎧']],
    handhold: ['🤝', ['{s} held {t}’s hand. Wholesome moment unlocked. 💞', '{s} and {t}: hand in hand, unstoppable team. ✨']],
    surprised: ['😮', ['{s} surprised {t}! Plot twist of the day. 🎉', '{t} did NOT see that coming from {s}. 👀']],
    tired: ['😩', ['{s} thinks {t} needs rest and a big glass of water. 💧', '{t} is running on low battery. Charging… 🔋']],
    sigh: ['😮‍💨', ['{s} sighed at {t}. A thousand words in one breath. 🌬️', '{t} heard that sigh from {s} across the chat. 😅']],
    nuzzle: ['🥰', ['{s} nuzzled {t} affectionately. Too cute. 🐱', 'A warm nuzzle for {t} from {s}. 💗']],
    headbang: ['🤘', ['{s} and {t} are headbanging to an invisible guitar solo! 🎸', '{t}, {s} started the mosh pit (a very polite one). 🎶']],
    nosebleed: ['🩸', ['{s} gave {t} a cartoon nosebleed — too much awesomeness! 😵', '{t} needs a tissue after that move by {s}. 🤧']],
    bully: ['😜', ['{s} is teasing {t} — {t}, your socks probably do not match today. 🧦😂', '{s} says {t} dances like the Wi-Fi is buffering. All love though! 💃📶', '{s} challenged {t} to a staring contest. Loser makes tea. ☕👀']],
    kill: ['🎮', ['{s} eliminated {t} in the game! {t} respawns in 3… 2… 1… back in action! 🕹️', 'KO! {t} was defeated by {s} — press START to respawn. 👾']],
    fing: ['👉', ['{s} points at {t}. Yes, you. The chosen one. 👉✨', '{s} finger-guns at {t}. Pew pew, with style. 😎']]
};

/* Fantasy roleplay fortune: [emoji, role, flavour line, fortune line] */
const FANTASY = {
    tsunami: ['🌊', 'Tsunami Rider', 'rides the great wave without fear', 'A big wave of opportunity is coming — surf it, do not fight it.'],
    volcano: ['🌋', 'Volcano Spirit', 'carries fire in their heart', 'Your passion erupts into results today; channel it wisely.'],
    tornado: ['🌪️', 'Tornado Dancer', 'spins chaos into order', 'Things move fast around you — stay centred and you will win.'],
    hurricane: ['🌀', 'Hurricane Guardian', 'is calm in the eye of the storm', 'You are the calm others rely on when pressure rises.'],
    alieninvasion: ['👽', 'Alien Ambassador', 'was chosen to greet the visitors', 'An unexpected guest or idea changes your plans for the better.'],
    zombie: ['🧟', 'Zombie Survivor', 'outruns the horde with style', 'You survive every tough week — brains, snacks and teamwork.'],
    vampire: ['🧛', 'Vampire Noble', 'rules the night with elegance', 'Your charm works best after sunset; a night idea succeeds.'],
    werewolf: ['🐺', 'Werewolf Alpha', 'howls at the full moon', 'Trust your instincts tonight; the pack follows your lead.'],
    wizardmagic: ['🧙', 'Grand Wizard', 'casts spells with a flick of the wrist', 'A clever solution appears when you think like a wizard.'],
    fairy: ['🧚', 'Fairy of the Forest', 'sprinkles luck wherever they fly', 'Small kindnesses return to you multiplied today.'],
    mermaid: ['🧜', 'Mermaid Royalty', 'sings songs the ocean remembers', 'Go with the flow today — the tide is in your favour.'],
    dragonfire: ['🐉', 'Dragonfire Knight', 'breathes courage like a dragon', 'Face the big task head-on; your fire is enough.'],
    phoenix: ['🔥', 'Phoenix Reborn', 'rises stronger from every setback', 'A fresh start today turns an old loss into a win.'],
    pegasus: ['🦄', 'Pegasus Rider', 'soars above every obstacle', 'Aim higher than usual — the sky is clear for you.'],
    centaur: ['🏹', 'Centaur Archer', 'never misses their target', 'Focus on one target today and your aim will be true.'],
    griffin: ['🦅', 'Griffin Guardian', 'protects treasure and friends alike', 'Guard your time today; it is your real treasure.'],
    cyborg: ['🤖', 'Cyborg Hero', 'is half human, half unstoppable machine', 'Upgrade one habit today and your system runs smoother.'],
    ninja: ['🥷', 'Shadow Ninja', 'moves silently and strikes precisely', 'Quiet work today beats loud promises.'],
    samurai: ['⚔️', 'Honourable Samurai', 'lives by discipline and honour', 'Discipline today brings honour tomorrow.'],
    viking: ['🪓', 'Viking Explorer', 'sails boldly into unknown seas', 'Adventure calls — answer with a plan and courage.'],
    pirate: ['🏴‍☠️', 'Pirate Captain', 'hunts treasure across the seven seas', 'X marks a hidden opportunity; follow the clues.'],
    knight: ['🛡️', 'Noble Knight', 'defends the realm with a brave heart', 'Stand up for someone today; it will be remembered.'],
    gladiator: ['🏟️', 'Gladiator Champion', 'wins the crowd with every battle', 'The arena is watching — give your best performance.'],
    spartan: ['💪', 'Spartan Warrior', 'trains harder than anyone', 'Simple, strong, focused: that is your winning formula today.'],
    pharaoh: ['👑', 'Pharaoh of Egypt', 'rules with golden wisdom', 'Lead with patience today; your word carries weight.'],
    mayan: ['🗿', 'Mayan Astronomer', 'reads secrets in the stars', 'An old pattern reveals a new answer today.'],
    atlantis: ['🔱', 'Guardian of Atlantis', 'keeps the sunken city’s secrets', 'Something hidden beneath the surface is worth exploring.'],
    olympus: ['⚡', 'Champion of Olympus', 'dines with legends', 'Aim for legendary today — the gods are watching.'],
    valhalla: ['🍻', 'Warrior of Valhalla', 'earned a seat at the great hall', 'Your hard work earns respect from the right people.'],
    shaman: ['🪶', 'Wise Shaman', 'speaks with the spirits of nature', 'Nature resets your mind today; step outside.'],
    witchspell: ['🔮', 'Spell Weaver', 'brews potions of pure luck', 'A little magic in your routine changes everything.'],
    necromancer: ['💀', 'Necromancer', 'raises old ideas back to life', 'Revive an old project — it still has life in it.'],
    alchemist: ['⚗️', 'Master Alchemist', 'turns lead into gold', 'You turn small resources into big results today.'],
    monk: ['🧘', 'Peaceful Monk', 'finds strength in silence', 'Stillness today gives you the clearest answer.'],
    yogi: ['🕉️', 'Yogi Master', 'balances body, mind and soul', 'Stretch, breathe, reset — balance is your power.'],
    guru: ['📿', 'Enlightened Guru', 'teaches wisdom with a smile', 'Someone needs your advice today; share it gently.'],
    sage: ['📜', 'Ancient Sage', 'knows answers before questions', 'Your experience solves a problem others find hard.'],
    mystic: ['🌙', 'Mystic Seer', 'walks between worlds', 'Pay attention to dreams and coincidences today.'],
    oracle: ['🏛️', 'Oracle of Delphi', 'speaks prophecies that come true', 'Your prediction today proves correct — trust it.'],
    sorcerer: ['✨', 'Arcane Sorcerer', 'bends reality with a whisper', 'Imagination is your strongest tool today.'],
    enchanter: ['💫', 'Enchanter', 'charms everyone they meet', 'Your words carry extra charm today; use them kindly.'],
    conjurer: ['🎩', 'Conjurer', 'pulls wonders from thin air', 'A surprise solution appears from nowhere today.'],
    illusionist: ['🪄', 'Illusionist', 'masters the art of misdirection', 'Look beyond appearances — the truth is better.'],
    diviner: ['🃏', 'Diviner', 'reads fortunes in the cards', 'The cards favour bold but careful moves today.'],
    seer: ['👁️', 'Seer', 'sees what others miss', 'Notice the small detail today; it matters most.'],
    prophet: ['📣', 'Prophet', 'foretells great change', 'Your warning or idea today helps everyone prepare.'],
    astral: ['🌌', 'Astral Traveller', 'journeys beyond the stars', 'A new perspective today unlocks an old problem.'],
    medium: ['🕯️', 'Medium', 'connects hearts across distance', 'Reach out to someone far away; they miss you too.'],
    telepath: ['🧠', 'Telepath', 'reads minds like open books', 'You understand people today without a word spoken.']
};

/* ------------------------------ sub-handlers ---------------------------- */

async function handleCosplay(sock, chatId, message) {
    let url = null;
    try {
        const data = await fetchJson('https://nekos.best/api/v2/waifu');
        url = data && data.results && data.results[0] && data.results[0].url;
    } catch (_) { /* fall through */ }
    if (!url) {
        try {
            const data = await fetchJson('https://api.waifu.pics/sfw/waifu');
            url = data && data.url;
        } catch (_) { /* fall through */ }
    }
    if (!url) {
        await reply(sock, chatId, message, '🎭 Cosplay image service is unavailable right now. Please try again in a bit.');
        return;
    }
    await sock.sendMessage(chatId, {
        image: { url },
        caption: '🎭 *SFW Anime Cosplay*\n✨ Fresh cosplay art for you — enjoy!'
    }, message ? { quoted: message } : undefined);
}

async function handleHoroscope(sock, chatId, message, arg) {
    const sender = senderJid(message);
    const raw = cleanArg(arg).toLowerCase().replace(/[^a-z]/g, '');
    let sign = raw;
    if (!sign) {
        await reply(sock, chatId, message,
            '🔮 *Horoscope*\nUsage: *.horoscope <sign>*\nSigns: ' + Object.keys(SIGNS).join(', ') + '\nExample: *.horoscope leo*');
        return;
    }
    if (!SIGNS[sign]) {
        await reply(sock, chatId, message,
            '🔮 Unknown sign "' + truncate(cleanArg(arg), 30) + '".\nValid signs: ' + Object.keys(SIGNS).join(', '));
        return;
    }
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lusaka' }).format(new Date());
    const seed = today + ':' + sign;
    const [symbol, dates, element] = SIGNS[sign];
    const name = sign.charAt(0).toUpperCase() + sign.slice(1);
    await reply(sock, chatId, message, [
        '🔮 *Daily Horoscope — ' + symbol + ' ' + name + '*',
        '📅 ' + today + ' • ' + dates + ' • ' + element + ' sign',
        '',
        '✨ ' + seededPick(HOROSCOPE_LINES, seed + ':line'),
        '💖 Love: ' + (40 + hashCode(seed + ':love') % 61) + '%   💼 Career: ' + (40 + hashCode(seed + ':career') % 61) + '%   🍀 Luck: ' + (40 + hashCode(seed + ':luck') % 61) + '%',
        '🔢 Lucky number: ' + (1 + hashCode(seed + ':num') % 99),
        '🎨 Lucky colour: ' + seededPick(LUCKY_COLORS, seed + ':color')
    ].join('\n'), [sender]);
}

async function handleWeather(sock, chatId, message, arg) {
    const city = cleanArg(arg);
    if (!city) {
        await reply(sock, chatId, message, '🌦️ Usage: *.wthr <city>*  e.g. *.wthr Lusaka*');
        return;
    }
    // Prefer the existing weather command (OpenWeather) when its deps load.
    try {
        const weatherCommand = require('./weather');
        if (typeof weatherCommand === 'function') {
            await weatherCommand(sock, chatId, message, city);
            return;
        }
        throw new Error('weather export is not a function');
    } catch (_) { /* fall back to wttr.in below */ }
    try {
        const data = await fetchJson('https://wttr.in/' + encodeURIComponent(city) + '?format=j1');
        const cur = data && data.current_condition && data.current_condition[0];
        const area = data && data.nearest_area && data.nearest_area[0];
        if (!cur) throw new Error('no data');
        const place = area && area.areaName && area.areaName[0] ? area.areaName[0].value : city;
        const country = area && area.country && area.country[0] ? area.country[0].value : '';
        const desc = cur.weatherDesc && cur.weatherDesc[0] ? cur.weatherDesc[0].value : '—';
        await reply(sock, chatId, message, [
            '🌦️ *Weather in ' + place + (country ? ', ' + country : '') + '*',
            '🌡️ ' + cur.temp_C + '°C (feels like ' + cur.FeelsLikeC + '°C) — ' + desc,
            '💧 Humidity: ' + cur.humidity + '%   🌬️ Wind: ' + cur.windspeedKmph + ' km/h'
        ].join('\n'));
    } catch (_) {
        await reply(sock, chatId, message, '🌦️ Sorry, I could not fetch weather for "' + truncate(city, 40) + '" right now. Check the city name and try again.');
    }
}

/* Cricket (cricbuzz-live.vercel.app — verified reachable, no key needed) */
function formatMatch(m) {
    if (!m || typeof m !== 'object') return null;
    const title = m.title || m.name || m.matchTitle
        || [m.team1, m.team2].filter(Boolean).join(' vs ')
        || [m.teams && m.teams[0], m.teams && m.teams[1]].filter(Boolean).join(' vs ')
        || (m.matchInfo && m.matchInfo.matchDesc) || null;
    if (!title) return null;
    const status = m.status || m.state || m.matchStatus || (m.matchInfo && m.matchInfo.status) || '';
    const score = m.score || m.scores || m.result || '';
    const when = m.date || m.startDate || m.time || '';
    return '🏏 *' + truncate(String(title), 90) + '*'
        + (score ? '\n   📊 ' + truncate(String(typeof score === 'string' ? score : JSON.stringify(score)), 120) : '')
        + (status ? '\n   📌 ' + truncate(String(status), 120) : '')
        + (when ? '\n   🕐 ' + truncate(String(when), 60) : '');
}
async function fetchMatches(kind) {
    const data = await fetchJson('https://cricbuzz-live.vercel.app/v1/matches/' + kind);
    const matches = data && data.data && (data.data.matches || data.data);
    return Array.isArray(matches) ? matches : [];
}
async function handleCricket(sock, chatId, message, kind, label, arg) {
    try {
        let matches;
        if (kind === 'search') {
            const q = cleanArg(arg).toLowerCase();
            if (!q) {
                await reply(sock, chatId, message, '🔎 Usage: *.csearch <team or player>*  e.g. *.csearch India*');
                return;
            }
            const all = [];
            for (const k of ['live', 'recent', 'upcoming']) {
                try { all.push(...await fetchMatches(k)); } catch (_) { /* keep going */ }
            }
            matches = all.filter((m) => JSON.stringify(m).toLowerCase().includes(q));
            if (!matches.length) {
                await reply(sock, chatId, message, '🏏 No cricket matches found for "' + truncate(cleanArg(arg), 40) + '" in live/recent/upcoming lists right now.');
                return;
            }
        } else {
            matches = await fetchMatches(kind);
            if (!matches.length) {
                await reply(sock, chatId, message, '🏏 *' + label + '*\nNo matches listed right now. Try *.cupcoming* for fixtures or *.csearch <team>* to search.');
                return;
            }
        }
        const lines = matches.slice(0, 8).map(formatMatch).filter(Boolean);
        await reply(sock, chatId, message,
            '🏏 *' + label + '*\n\n' + (lines.length ? lines.join('\n\n') : 'Matches found, but details are unavailable right now.'));
    } catch (_) {
        await reply(sock, chatId, message, '🏏 Cricket service is unavailable right now. Please try again later.\nUsage: *.cricket* (live) • *.crescent* (recent) • *.cupcoming* (upcoming) • *.csearch <team>*');
    }
}

/* ------------------------------ main handle ----------------------------- */

const FUN_COMMANDS = [
    'emoji', 'fan', 'runmureed', 'cosplay', 'bacha', 'bachi', 'technologia', 'taroun',
    'cake', 'pickup', 'rizz', 'shipname', 'chad', 'greenflag', 'horoscope', 'lurk',
    'marige', 'shoot', 'sleep', 'smile', 'peck', 'blush', 'feed', 'shocked', 'bored',
    'handhold', 'surprised', 'tired', 'sigh', 'nuzzle', 'headbang', 'nosebleed',
    'bully', 'kill', 'repeat'
];
const TOOL_COMMANDS = ['loading', 'cd', 'wthr', 'type', 'spinner', 'rocket', 'clock', 'fing', 'nikal'];
const SPORTS_COMMANDS = ['circket', 'cricket', 'crescent', 'cupcoming', 'csearch'];
const EXTRA_COMMANDS = ['bibleverse', 'quranverse', 'football', 'goldprice', 'iplookup', 'whois', 'botinfo', 'serverinfo', 'ownercard', 'donate'];
const COMMANDS = [...FUN_COMMANDS, ...Object.keys(FANTASY), ...TOOL_COMMANDS, ...SPORTS_COMMANDS, ...EXTRA_COMMANDS];

async function handle(sock, chatId, message, cmd, arg, ctx) {
    const command = String(cmd || '').toLowerCase().replace(/^[.!/]/, '');
    if (!COMMANDS.includes(command)) return false;
    const sender = senderJid(message);
    const target = targetJid(message, arg);
    const text = cleanArg(arg);
    void ctx;

    try {
        /* ---------- fantasy roleplay ---------- */
        if (FANTASY[command]) {
            const [emoji, role, flavour, fortune] = FANTASY[command];
            const power = pct(55, 100);
            await reply(sock, chatId, message, [
                emoji + ' *' + role + '*',
                tag(target) + ' ' + flavour + '.',
                '⚡ Power level: ' + power + '%  ' + bar(power),
                '🔮 Fortune: ' + fortune
            ].join('\n'), [target]);
            return true;
        }

        /* ---------- reactions ---------- */
        if (REACTIONS[command]) {
            const [, lines] = REACTIONS[command];
            const line = pick(lines).replace(/\{s\}/g, tag(sender)).replace(/\{t\}/g, tag(target));
            await reply(sock, chatId, message, line, [sender, target]);
            return true;
        }

        switch (command) {
            case 'emoji': {
                if (text) {
                    const found = EMOJIS.find((e) => e[0] === text || e[1].toLowerCase().includes(text.toLowerCase()));
                    if (found) {
                        await reply(sock, chatId, message, found[0] + ' *' + found[1] + '*\nMeaning: ' + found[2] + '.');
                    } else {
                        const cp = [...text].map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase()).join(' ');
                        await reply(sock, chatId, message, text + '\nCode point(s): ' + cp + '\n(Tip: *.emoji* alone gives a random emoji.)');
                    }
                } else {
                    const e = pick(EMOJIS);
                    await reply(sock, chatId, message, e[0] + ' *' + e[1] + '*\nMeaning: ' + e[2] + '.\nYour emoji of the moment, ' + tag(sender) + '!', [sender]);
                }
                return true;
            }
            case 'fan': {
                const fan = (await randomMember(sock, chatId, target)) || sender;
                await reply(sock, chatId, message,
                    '⭐ ' + tag(target) + '’s biggest fan is ' + tag(fan) + '! 🎉\nFan level: ' + pct(70, 100) + '% — front row, every show!',
                    [target, fan]);
                return true;
            }
            case 'runmureed': {
                const mureed = (await randomMember(sock, chatId, target)) || sender;
                await reply(sock, chatId, message,
                    '🙌 ' + tag(mureed) + ' is the run-mureed (loyal follower) of ' + tag(target) + ' today! 😄\nWafa level: ' + pct(75, 100) + '% — hamesha saath!',
                    [target, mureed]);
                return true;
            }
            case 'cosplay':
                await handleCosplay(sock, chatId, message);
                return true;
            case 'bacha':
            case 'bachi': {
                const kid = (await randomMember(sock, chatId, sender)) || target;
                const label = command === 'bacha' ? 'bacha (little champ) 👦' : 'bachi (little star) 👧';
                await reply(sock, chatId, message,
                    '🧒 Today’s ' + label + ' of the group is ' + tag(kid) + '! 🎈\nCuteness: ' + pct(80, 100) + '% • Mischief: ' + pct(40, 100) + '%',
                    [kid]);
                return true;
            }
            case 'technologia': {
                const level = pct(30, 100);
                const verdict = level >= 85 ? 'Technologia! Full robot mode 🤖⚡'
                    : level >= 60 ? 'Very tech-savvy — gadgets fear you 📱'
                    : level >= 40 ? 'Getting there — one tutorial at a time 💻'
                    : 'Analog soul in a digital world 📻';
                await reply(sock, chatId, message,
                    '🤖 *Technologia Level* — ' + tag(target) + '\n' + bar(level) + ' ' + level + '%\n' + verdict, [target]);
                return true;
            }
            case 'taroun': {
                const level = pct(0, 100);
                await reply(sock, chatId, message,
                    '😎 *Taroun Level* — ' + tag(target) + '\n' + bar(level) + ' ' + level + '%\n'
                    + (level >= 70 ? 'Full taroun energy — style on maximum! 🔥' : level >= 40 ? 'Taroun loading… almost there. ✨' : 'Taroun mode: still sleeping. Wake it up! 😴'),
                    [target]);
                return true;
            }
            case 'cake': {
                const [emoji, name, note] = pick(CAKES);
                await reply(sock, chatId, message,
                    emoji + ' ' + tag(sender) + ' sent ' + tag(target) + ' a *' + name + '* — ' + note + '.\nEnjoy every slice! 🎉',
                    [sender, target]);
                return true;
            }
            case 'pickup':
                await reply(sock, chatId, message, '💘 *Pickup Line*\n' + pick(PICKUP_LINES) + '\nUse responsibly, ' + tag(sender) + ' 😄', [sender]);
                return true;
            case 'rizz': {
                const level = pct(0, 100);
                const verdict = level >= 85 ? 'Unstoppable rizz. Certified charmer. 👑'
                    : level >= 60 ? 'Smooth. Very smooth. 😎'
                    : level >= 35 ? 'Rizz is warming up… keep practising. 🌱'
                    : 'Rizz on airplane mode today. Tomorrow is another day. ✈️';
                await reply(sock, chatId, message,
                    '😏 *Rizz Meter* — ' + tag(target) + '\n' + bar(level) + ' ' + level + '%\n' + verdict, [target]);
                return true;
            }
            case 'shipname': {
                const mentions = mentionedJids(message);
                const words = text.replace(/@\d+/g, '').split(/\s+/).filter(Boolean);
                let pair = null;
                if (mentions.length >= 2) pair = [mentions[0], mentions[1]];
                else if (words.length < 2 && mentions.length === 1) pair = [sender, mentions[0]];
                else if (words.length < 2) pair = [sender, (await randomMember(sock, chatId, sender)) || target];

                if (!pair) {
                    const [a, b] = [words[0], words[1]];
                    const ship = a.slice(0, Math.ceil(a.length / 2)) + b.slice(Math.floor(b.length / 2));
                    const pretty = ship.charAt(0).toUpperCase() + ship.slice(1).toLowerCase();
                    await reply(sock, chatId, message,
                        '💞 *Ship Name*\n✩ ' + a + ' + ' + b + '\n✩ = *' + pretty + '* ✨\n✩ Compatibility:\n✩ ' + pct(50, 100) + '%');
                    return true;
                }
                const [first, second] = await Promise.all(pair.map((src) => resolveMention(sock, src, { chatId })));
                const nameOf = (r) => (r && r.name ? r.name.split(/\s+/)[0] : '');
                const [a, b] = [nameOf(first), nameOf(second)];
                const lines = ['💞 *Ship Name*', '✩ ' + (first ? first.text : tag(pair[0])), '✩ ❤️', '✩ ' + (second ? second.text : tag(pair[1]))];
                if (a && b) {
                    const ship = a.slice(0, Math.ceil(a.length / 2)) + b.slice(Math.floor(b.length / 2));
                    lines.push('✩ = *' + ship.charAt(0).toUpperCase() + ship.slice(1).toLowerCase() + '* ✨');
                }
                lines.push('✩ Compatibility:', '✩ ' + pct(50, 100) + '%');
                await reply(sock, chatId, message, lines.join('\n'),
                    [first && first.jid, second && second.jid].filter(Boolean));
                return true;
            }
            case 'chad': {
                const level = pct(0, 100);
                const verdict = level >= 85 ? 'Giga Chad energy. Jawline of destiny. 🗿'
                    : level >= 60 ? 'Certified Chad. Confident and kind. 💪'
                    : level >= 35 ? 'Chad in training. Gym arc started. 🏋️'
                    : 'Chad mode recharging. Rest day, king. 👑';
                await reply(sock, chatId, message,
                    '🗿 *Chad Meter* — ' + tag(target) + '\n' + bar(level) + ' ' + level + '%\n' + verdict, [target]);
                return true;
            }
            case 'greenflag':
                await reply(sock, chatId, message, '🟢 *Green Flag*\n' + pick(GREEN_FLAGS), [sender]);
                return true;
            case 'horoscope':
                await handleHoroscope(sock, chatId, message, arg);
                return true;
            case 'lurk': {
                const level = pct(10, 100);
                await reply(sock, chatId, message,
                    '👀 *Lurk Meter* — ' + tag(target) + '\n' + bar(level) + ' ' + level + '%\n'
                    + (level >= 70 ? 'Professional lurker: reads everything, says nothing. 🕵️'
                        : level >= 40 ? 'Semi-lurker: appears only for the good memes. 😄'
                        : 'Not a lurker at all — main character of this chat. 🎤')
                    + '\nLast seen: just now, obviously. 😏', [target]);
                return true;
            }
            case 'marige': {
                const spouse = (await randomMember(sock, chatId, target)) || sender;
                const [first, second] = await Promise.all([target, spouse].map((src) => resolveMention(sock, src, { chatId })));
                await reply(sock, chatId, message,
                    '💍 *Marige Announcement*\n✩ ' + (first ? first.text : tag(target)) + '\n✩ 💞\n✩ ' + (second ? second.text : tag(spouse)) + '\n'
                    + '✩ Officially marige-d\n✩ in this chat! 🎉\n✩ Happiness forecast:\n✩ ' + pct(70, 100) + '%',
                    [first && first.jid, second && second.jid].filter(Boolean));
                return true;
            }
            case 'repeat': {
                if (!text) {
                    await reply(sock, chatId, message, '🔁 Usage: *.repeat <text>*');
                    return true;
                }
                await reply(sock, chatId, message, '🔁 ' + truncate(text, 500));
                return true;
            }
            case 'loading': {
                const level = pct(5, 100);
                await reply(sock, chatId, message,
                    '⏳ *Loading' + (text ? ' ' + truncate(text, 40) : '') + '…*\n' + bar(level, 12) + ' ' + level + '%\n'
                    + (level >= 100 ? '✅ Complete!' : 'Please wait — good things take a moment. ☕'));
                return true;
            }
            case 'cd': {
                let n = parseInt(text, 10);
                if (!Number.isFinite(n)) n = 5;
                n = Math.max(1, Math.min(10, n));
                const seq = [];
                for (let i = n; i >= 1; i--) seq.push(i + '…');
                await reply(sock, chatId, message, '⏱️ *Countdown*\n' + seq.join(' ') + ' 🎉 GO!');
                return true;
            }
            case 'wthr':
                await handleWeather(sock, chatId, message, arg);
                return true;
            case 'type': {
                if (!text) {
                    await reply(sock, chatId, message, '⌨️ Usage: *.type <text>*');
                    return true;
                }
                const spaced = [...truncate(text, 100)].join(' ');
                await reply(sock, chatId, message, '⌨️ ' + spaced);
                return true;
            }
            case 'spinner': {
                const outcomes = ['🎡 Landed on *JACKPOT*!', '🍀 Landed on *Good Luck*!', '⭐ Landed on *Star Prize*!',
                    '🎁 Landed on *Mystery Gift*!', '💎 Landed on *Diamond*!', '🔁 Landed on *Spin Again*!',
                    '🌈 Landed on *Rainbow Bonus*!', '🏆 Landed on *Champion*!'];
                await reply(sock, chatId, message, '🎡 *Spinner*\n' + tag(sender) + ' spun the wheel…\n' + pick(outcomes), [sender]);
                return true;
            }
            case 'rocket': {
                await reply(sock, chatId, message,
                    '🚀 *Rocket Launch* — ' + tag(sender) + ' is mission control!\n3… 2… 1… LIFTOFF! 🔥\nDestination: ' + (text ? truncate(text, 40) : 'the Moon 🌙') + '\nStatus: soaring at ' + pct(80, 100) + '% thrust. All systems go! ✅',
                    [sender]);
                return true;
            }
            case 'clock': {
                const fmt = (tz) => new Intl.DateTimeFormat('en-GB', {
                    timeZone: tz, weekday: 'short', day: '2-digit', month: 'short', year: 'numeric',
                    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
                }).format(new Date());
                const lines = ['🕐 *Clock*', '🇿🇲 Africa/Lusaka: ' + fmt('Africa/Lusaka')];
                if (text) {
                    try { lines.push('🌍 ' + text + ': ' + fmt(text)); }
                    catch (_) { lines.push('⚠️ Unknown timezone "' + truncate(text, 40) + '". Try e.g. *.clock Europe/London*'); }
                }
                await reply(sock, chatId, message, lines.join('\n'));
                return true;
            }
            case 'nikal': {
                await reply(sock, chatId, message,
                    '🚪😂 ' + tag(sender) + ' says: "' + tag(target) + ', nikal!" (playfully, of course — nobody is actually leaving!)\n'
                    + tag(target) + ' has been jokingly shown the door… and immediately welcomed back with tea. ☕💛',
                    [sender, target]);
                return true;
            }
            case 'circket':
            case 'cricket':
                await handleCricket(sock, chatId, message, 'live', 'Live Cricket', arg);
                return true;
            case 'crescent':
                await handleCricket(sock, chatId, message, 'recent', 'Recent Cricket Results', arg);
                return true;
            case 'cupcoming':
                await handleCricket(sock, chatId, message, 'upcoming', 'Upcoming Cricket Matches', arg);
                return true;
            case 'csearch':
                await handleCricket(sock, chatId, message, 'search', 'Cricket Search: ' + truncate(text, 40), arg);
                return true;
            case 'bibleverse': {
                try {
                    const data = await fetchJson('https://bible-api.com/?random=verse');
                    const verse = truncate(String(data.text || '').replace(/\s+/g, ' ').trim(), 700);
                    if (!verse) throw new Error('empty');
                    await reply(sock, chatId, message, '📖 *Bible Verse*\n“' + verse + '”\n— ' + (data.reference || ''));
                } catch (_) {
                    await reply(sock, chatId, message, '📖 Bible verse service is unavailable right now. Please try again later.');
                }
                return true;
            }
            case 'quranverse': {
                try {
                    const n = 1 + Math.floor(Math.random() * 6236);
                    const data = await fetchJson('https://api.alquran.cloud/v1/ayah/' + n + '/en.asad');
                    const d = data && data.data;
                    if (!d || !d.text) throw new Error('empty');
                    const surah = d.surah ? (d.surah.englishName + ' ' + d.surah.number + ':' + d.numberInSurah) : '';
                    await reply(sock, chatId, message, '☪️ *Quran Verse* (English translation)\n“' + truncate(d.text, 700) + '”\n— ' + surah);
                } catch (_) {
                    await reply(sock, chatId, message, '☪️ Quran verse service is unavailable right now. Please try again later.');
                }
                return true;
            }
            case 'football': {
                if (!text) {
                    await reply(sock, chatId, message, '⚽ Usage: *.football <team>*  e.g. *.football Arsenal*');
                    return true;
                }
                try {
                    const data = await fetchJson('https://www.thesportsdb.com/api/v1/json/123/searchteams.php?t=' + encodeURIComponent(text));
                    const team = data && data.teams && data.teams[0];
                    if (!team) {
                        await reply(sock, chatId, message, '⚽ No team found for "' + truncate(text, 40) + '". Check the spelling and try again.');
                        return true;
                    }
                    await reply(sock, chatId, message, [
                        '⚽ *' + team.strTeam + '*',
                        '🏆 League: ' + (team.strLeague || '—'),
                        '🏟️ Stadium: ' + (team.strStadium || '—'),
                        '📅 Founded: ' + (team.intFormedYear || '—'),
                        '🌍 Country: ' + (team.strCountry || '—'),
                        team.strKeywords ? '⭐ Nickname: ' + team.strKeywords : null
                    ].filter(Boolean).join('\n'));
                } catch (_) {
                    await reply(sock, chatId, message, '⚽ Football service is unavailable right now. Please try again later.');
                }
                return true;
            }
            case 'goldprice': {
                try {
                    const data = await fetchJson('https://api.gold-api.com/price/XAU');
                    const price = Number(data && data.price);
                    if (!price) throw new Error('empty');
                    await reply(sock, chatId, message, [
                        '🥇 *Gold Price*',
                        '💵 $' + price.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' per troy ounce',
                        '⚖️ ≈ $' + (price / 31.1035).toFixed(2) + ' per gram',
                        '🕐 Updated: ' + (data.updatedAtReadable || data.updatedAt || 'just now')
                    ].join('\n'));
                } catch (_) {
                    await reply(sock, chatId, message, '🥇 Gold price service is unavailable right now. Please try again later.');
                }
                return true;
            }
            case 'iplookup': {
                const q = text.replace(/^https?:\/\//i, '').split('/')[0].trim();
                if (!q || !/^[a-zA-Z0-9.\-:]+$/.test(q)) {
                    await reply(sock, chatId, message, '🌐 Usage: *.iplookup <IP or domain>*  e.g. *.iplookup 8.8.8.8*');
                    return true;
                }
                if (/^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|localhost$)/i.test(q)) {
                    await reply(sock, chatId, message, '🌐 That looks like a private/local address — only public IPs and domains can be looked up.');
                    return true;
                }
                try {
                    const data = await fetchJson('http://ip-api.com/json/' + encodeURIComponent(q));
                    if (!data || data.status !== 'success') throw new Error('lookup failed');
                    await reply(sock, chatId, message, [
                        '🌐 *IP Lookup — ' + data.query + '*',
                        '📍 ' + [data.city, data.regionName, data.country].filter(Boolean).join(', '),
                        '🕐 Timezone: ' + (data.timezone || '—'),
                        '🏢 ISP: ' + (data.isp || '—'),
                        data.org && data.org !== data.isp ? '🏛️ Org: ' + data.org : null
                    ].filter(Boolean).join('\n'));
                } catch (_) {
                    await reply(sock, chatId, message, '🌐 Could not look up "' + truncate(q, 50) + '". Check it and try again.');
                }
                return true;
            }
            case 'whois': {
                const domain = text.replace(/^https?:\/\//i, '').split('/')[0].trim().toLowerCase();
                if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) {
                    await reply(sock, chatId, message, '🔍 Usage: *.whois <domain>*  e.g. *.whois example.com*');
                    return true;
                }
                try {
                    const data = await fetchJson('https://rdap.org/domain/' + encodeURIComponent(domain));
                    let registrar = '';
                    for (const ent of (data.entities || [])) {
                        if ((ent.roles || []).includes('registrar')) {
                            const fn = ((ent.vcardArray && ent.vcardArray[1]) || []).find((v) => v[0] === 'fn');
                            registrar = fn ? fn[3] : (ent.handle || '');
                        }
                    }
                    const events = {};
                    for (const ev of (data.events || [])) events[ev.eventAction] = String(ev.eventDate || '').slice(0, 10);
                    const ns = (data.nameservers || []).map((n) => n.ldhName).filter(Boolean).slice(0, 4);
                    await reply(sock, chatId, message, [
                        '🔍 *WHOIS — ' + (data.ldhName || domain) + '*',
                        registrar ? '🏢 Registrar: ' + registrar : null,
                        events.registration ? '📅 Registered: ' + events.registration : null,
                        events.expiration ? '⏳ Expires: ' + events.expiration : null,
                        (data.status || []).length ? '📌 Status: ' + data.status.join(', ') : null,
                        ns.length ? '🖥️ Nameservers: ' + ns.join(', ') : null
                    ].filter(Boolean).join('\n'));
                } catch (_) {
                    await reply(sock, chatId, message, '🔍 No WHOIS/RDAP record found for "' + truncate(domain, 50) + '" (or the service is down).');
                }
                return true;
            }
            case 'botinfo': {
                await reply(sock, chatId, message, [
                    '🤖 *Bot Info*',
                    '🏷️ Name: ' + (settings.botName || 'TRESFOR-XD'),
                    '👑 Owner: ' + (settings.botOwner || 'Tresfor Wrld'),
                    '🔢 Version: ' + (settings.version || '2.0'),
                    '🌍 Timezone: ' + (settings.timezone || 'Africa/Lusaka'),
                    '⚙️ Mode: ' + (settings.commandMode || 'public'),
                    '💻 Powered by ANICADE Tech'
                ].join('\n'));
                return true;
            }
            case 'serverinfo': {
                const up = Math.floor(process.uptime());
                const mem = process.memoryUsage();
                const fmtUp = Math.floor(up / 3600) + 'h ' + Math.floor((up % 3600) / 60) + 'm ' + (up % 60) + 's';
                await reply(sock, chatId, message, [
                    '🖥️ *Server Info*',
                    '🟢 Node.js: ' + process.version,
                    '💻 Platform: ' + process.platform + ' (' + process.arch + ')',
                    '⏱️ Bot uptime: ' + fmtUp,
                    '🧠 Memory (RSS): ' + Math.round(mem.rss / 1048576) + ' MB',
                    '🕐 Timezone: Africa/Lusaka'
                ].join('\n'));
                return true;
            }
            case 'ownercard': {
                const number = String(settings.ownerNumber || '').replace(/[^0-9]/g, '');
                const ownerName = String(settings.botOwner || 'Tresfor Wrld').replace(/[\r\n;]+/g, ' ');
                if (!number) {
                    await reply(sock, chatId, message, '👑 Owner number is not configured in settings yet.');
                    return true;
                }
                const vcard = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + ownerName,
                    'ORG:' + String(settings.botName || 'TRESFOR-XD').replace(/[\r\n;]+/g, ' '),
                    'TEL;type=CELL;type=VOICE;waid=' + number + ':+' + number, 'END:VCARD'].join('\n');
                await sock.sendMessage(chatId, {
                    contacts: { displayName: ownerName, contacts: [{ vcard }] }
                }, message ? { quoted: message } : undefined);
                return true;
            }
            case 'donate': {
                await reply(sock, chatId, message, [
                    '💛 *Support ' + (settings.botName || 'TRESFOR-XD') + '*',
                    'Thank you for wanting to support the bot! 🙏',
                    '👑 Owner: ' + (settings.botOwner || 'Tresfor Wrld'),
                    '🌐 ANICADE Tech: anicadetech.xyz',
                    'Message the owner (try *.ownercard*) to arrange support directly — no payment details are shared in chat.'
                ].join('\n'));
                return true;
            }
            default:
                return false;
        }
    } catch (err) {
        try {
            await reply(sock, chatId, message, '⚠️ Something went wrong running *.' + command + '*. Please try again.');
        } catch (_) { /* socket may be down; still report handled */ }
        return true;
    }
}

module.exports = { handle, COMMANDS };
