/* ============================================================================
 * TRESFOR-XD | commands/extraCommands.js
 * Extra command aliases/features in the style of JAWAD-MD and Queen Anita:
 * AI model aliases, anime images, audio-effect aliases, downloader aliases,
 * fun/reactions, group tools, logo/text styles, owner controls, settings
 * info, sounds, fonts and utility commands that TRESFOR-XD did not have.
 * Routed from main.js just before the unknown-command default, so existing
 * commands are never shadowed.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const { getCommandArg, extractUrl } = require('../lib/downloadOptions');

const aiCommand = require('./ai');
const tiktokCommand = require('./tiktok');
const facebookCommand = require('./facebook');
const instagramCommand = require('./instagram');
const songCommand = require('./song');
const videoCommand = require('./video');
const textmakerCommand = require('./textmaker');
const movieCommand = require('./movie');
const ownerCommand = require('./owner');
const settingsCommand = require('./settings');
const sudoCommand = require('./sudo');
const setProfilePicture = require('./setpp');
const tagAllCommand = require('./tagall');
const groupInfoCommand = require('./groupinfo');
const resetlinkCommand = require('./resetlink');
const unbanCommand = require('./unban');
const wallpaperCommand = require('./wallpaper');
const stickerCommand = require('./sticker');
const toAudioCommand = require('./toaudio');
const hideTagCommand = require('./hidetag');
const githubCommand = require('./github');
const utilitiesCommand = require('./utilities');
const audioFx = require('./audioFx');

const BOOT_AT = Date.now();
const guessGames = new Map(); // chatId:sender -> {n, tries}
const mathGames = new Map(); // chatId:sender -> answer
const IT_QUESTIONS = [
    ['What does CPU stand for?', ['Central Processing Unit', 'Computer Personal Unit', 'Central Program Utility', 'Core Processing Utility'], 0],
    ['Which language runs natively in web browsers?', ['Python', 'JavaScript', 'Java', 'C++'], 1],
    ['What does RAM stand for?', ['Read Access Memory', 'Random Access Memory', 'Rapid Access Machine', 'Read And Modify'], 1],
    ['Binary 1010 in decimal is?', ['8', '10', '12', '5'], 1],
    ['Which symbol starts a comment in Python?', ['//', '/*', '#', '--'], 2],
    ['HTTP status 404 means?', ['Server error', 'OK', 'Not found', 'Redirect'], 2],
    ['Which data structure is LIFO?', ['Queue', 'Stack', 'Array', 'Tree'], 1],
    ['What does SQL stand for?', ['Structured Query Language', 'Simple Query Logic', 'System Query Language', 'Standard Question Language'], 0],
    ['In JS, typeof null returns?', ['null', 'undefined', 'object', 'boolean'], 2],
    ['Which port does HTTPS use?', ['80', '21', '443', '8080'], 2],
    ['Git command to save changes to history?', ['git push', 'git commit', 'git pull', 'git clone'], 1],
    ['What is 2^10?', ['512', '1000', '1024', '2048'], 2],
    ['Which is NOT an operating system?', ['Linux', 'Windows', 'Oracle', 'macOS'], 2],
    ['HTML stands for?', ['HyperText Markup Language', 'HighText Machine Language', 'Hyperlink Text Mode Language', 'Home Tool Markup Language'], 0],
    ['A loop that never ends is called?', ['For loop', 'Infinite loop', 'While loop', 'Nested loop'], 1],
    ['Which key uniquely identifies a table row?', ['Foreign key', 'Primary key', 'Index key', 'Unique key'], 1],
    ['CSS property to change text color?', ['font-color', 'text-color', 'color', 'foreground'], 2],
    ['What does IP stand for?', ['Internet Protocol', 'Internal Program', 'Input Process', 'Internet Page'], 0],
    ['Which sorting algorithm is O(n log n) average?', ['Bubble sort', 'Merge sort', 'Selection sort', 'Insertion sort'], 1],
    ['In Python, len([1,2,3]) returns?', ['2', '3', '4', 'Error'], 1]
];
const quizPending = new Map(); // chatId:sender -> {answer, kind}
function loadScores() {
    try {
        const fs = require('fs'); const path = require('path');
        const file = path.join(process.cwd(), 'data', 'gameScores.json');
        return { file, data: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {} };
    } catch (_) { return { file: null, data: {} }; }
}
function addScore(chatId, sender, points) {
    const { file, data } = loadScores();
    const key = `${chatId}:${sender}`;
    data[key] = data[key] || { points: 0, streak: 0, name: String(sender).split('@')[0] };
    if (points > 0) { data[key].points += points; data[key].streak += 1; }
    else data[key].streak = 0;
    try {
        const fs = require('fs'); const path = require('path');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
    } catch (_) {}
    return data[key];
}
async function sendQuiz(sock, chatId, message, kind) {
    const { sendOptionMenu } = require('../lib/downloadOptions');
    let question; let options; let answer;
    if (kind === 'binary') {
        const n = 2 + Math.floor(Math.random() * 30);
        const bin = n.toString(2);
        question = `💻 Binary challenge: what is *${bin}* in decimal?`;
        const set = new Set([n]);
        while (set.size < 4) set.add(Math.max(1, n + Math.floor(Math.random() * 11) - 5));
        options = [...set].sort(() => Math.random() - 0.5).map(String);
        answer = options.indexOf(String(n));
    } else {
        const q = IT_QUESTIONS[Math.floor(Math.random() * IT_QUESTIONS.length)];
        question = `💻 IT Quiz: ${q[0]}`;
        options = q[1]; answer = q[2];
    }
    quizPending.set(`${chatId}:${senderJid(message)}`, { answer, kind });
    await sendOptionMenu(sock, chatId, {
        text: `${question}\n👇 Tap your answer (+10 pts, streaks count!):`,
        options: options.map((o, i) => ({ id: `itq:${i + 1}`, title: String(o).slice(0, 24) })),
        quoted: message,
        buttonText: 'Choose answer'
    });
}
async function handleQuizSelection(sock, chatId, message) {
    const { getChoice } = require('../lib/downloadOptions');
    const choice = getChoice(message, 'itq');
    if (!choice) return false;
    const key = `${chatId}:${senderJid(message)}`;
    const pending = quizPending.get(key);
    if (!pending) return false;
    quizPending.delete(key);
    const correct = Number(choice) - 1 === pending.answer;
    const score = addScore(chatId, senderJid(message), correct ? 10 : 0);
    await reply(sock, chatId, message, correct
        ? `🎉 Correct! +10 pts\n🏆 Score: ${score.points} • 🔥 Streak: ${score.streak}\nSend *.itquiz* or *.binary* for more.`
        : `❌ Wrong answer.\n🏆 Score: ${score.points} • Streak reset\nSend *.itquiz* to try again.`);
    return true;
}
const AUTOPOLL_QUESTIONS = [
    ['Best time to chat?', 'Morning', 'Afternoon', 'Evening', 'Midnight'],
    ['Tea or coffee?', 'Tea', 'Coffee', 'Both', 'Neither'],
    ['Weekend plan?', 'Rest', 'Outing', 'Work', 'Church'],
    ['Favourite music?', 'Afrobeats', 'Gospel', 'Hip-hop', 'Amapiano'],
    ['Phone brand?', 'Samsung', 'Tecno', 'Infinix', 'iPhone'],
    ['Best Zambian food?', 'Nshima + chicken', 'Nshima + fish', 'Ifisashi', 'T-bone'],
    ['Football team?', 'Man United', 'Arsenal', 'Chelsea', 'Liverpool'],
    ['Movie night pick?', 'Action', 'Comedy', 'Drama', 'Horror']
];
let autopollTimer = null;
let autopollSock = null;
function autopollState() {
    try {
        const fs = require('fs'); const path = require('path');
        const file = path.join(process.cwd(), 'data', 'autopoll.json');
        return { file, data: fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {} };
    } catch (_) { return { file: null, data: {} }; }
}
function saveAutopoll(file, data) {
    try {
        const fs = require('fs'); const path = require('path');
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
    } catch (_) {}
}
async function sendAutoPoll(sock, chatId, custom) {
    const q = custom || AUTOPOLL_QUESTIONS[Math.floor(Math.random() * AUTOPOLL_QUESTIONS.length)];
    await sock.sendMessage(chatId, {
        poll: { name: String(q[0]).slice(0, 250), values: q.slice(1, 13).map((v) => String(v).slice(0, 100)), selectableCount: 1 }
    });
}
function startAutopollScheduler(sock) {
    autopollSock = sock;
    if (autopollTimer) return;
    autopollTimer = setInterval(async () => {
        try {
            const { file, data } = autopollState();
            let changed = false;
            for (const [chatId, cfg] of Object.entries(data)) {
                if (!cfg?.enabled) continue;
                if (Date.now() - (cfg.lastAt || 0) < 20 * 60 * 60 * 1000) continue;
                await sendAutoPoll(autopollSock, chatId).catch(() => {});
                cfg.lastAt = Date.now();
                changed = true;
            }
            if (changed && file) saveAutopoll(file, data);
        } catch (_) {}
    }, 60 * 60 * 1000);
    if (autopollTimer.unref) autopollTimer.unref();
}

function cloneWithText(message, text) {
    return {
        ...message,
        message: { conversation: text }
    };
}

async function reply(sock, chatId, message, text, mentions) {
    return sock.sendMessage(
        chatId,
        { text, ...(mentions?.length ? { mentions } : {}) },
        { quoted: message }
    );
}

function senderJid(message) {
    return message?.key?.participant || message?.key?.remoteJid || '';
}

function targetJid(message, arg) {
    const ctx = message?.message?.extendedTextMessage?.contextInfo;
    const mentioned = ctx?.mentionedJid?.[0];
    if (mentioned) return mentioned;
    if (ctx?.participant) return ctx.participant;
    const digits = String(arg || '').replace(/\D/g, '');
    if (digits.length >= 7) return `${digits}@s.whatsapp.net`;
    return senderJid(message);
}

function tag(jid) {
    return `@${String(jid || '').split('@')[0].split(':')[0]}`;
}

function pick(list) {
    return list[Math.floor(Math.random() * list.length)];
}

function pct(seedText) {
    let h = 0;
    const s = String(seedText || Math.random());
    for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return Math.abs(h) % 101;
}

function runtimeText() {
    const sec = Math.floor((Date.now() - BOOT_AT) / 1000);
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return `${h}h ${m}m ${s}s`;
}

/* ------------------------------- AI aliases ------------------------------ */
const AI_ALIASES = new Set((
    'ai bot gpt2 gpt3 gpt35turbo gpt4 gpt4turbo gpt4o gpt4omini gpt4vision gpt4all ' +
    'gpt5 gpt5mini chatgpt chatgpt35 chatgpt4 chatgpt4o chatgpt4turbo chatgptplus chatgptelite ' +
    'o1 o1mini o1preview o3 o3mini o4 o4mini o5 o5mini copilot mscopilot elitecopilot ' +
    'deepseek deepseekv2 deepseekv3 deepseekv4 deepseekr1 deepseekr2 deepseekcoder deepseekcoder2 ' +
    'deepseekmath deepseekllm deepseekvl deepseekchat geminipro geminiultra gemininano gemini15 ' +
    'gemini15pro gemini15flash gemini20 gemini20flash gemini25 gemini25pro gemini25flash gemini3 ' +
    'gemini3pro gemini3flash gemini3ultra bard palm palm2 grok grok1 grok15 grok2 grok2mini grok3 ' +
    'grok3mini grok4 grok4mini grokbeta grokvision claude claude1 claude2 claudeinstant claude3 ' +
    'claude3opus claude3sonnet claude3haiku claude35 claude35sonnet claude35haiku claude37 ' +
    'claude37sonnet claude37haiku claude4 claude4opus claude4sonnet claudeopus claudesonnet claudehaiku ' +
    'qwen15 qwen2 qwen25 qwen3 qwencoder qwenmath qwenvl qwenmax qwenplus qwenturbo llama2 llama3 ' +
    'llama4 mistral mixtral falcon bloom bloomz orca vicuna alpaca phi2 phi3 phi4 wizard codet5 ' +
    'codex starcoder codegen kimi perplexity yi yi34b command commandr jurassic ai21 solar lumin ' +
    'redpajama dolly hugging openassist gptneo gptj flant5 starlin talkai brain elite elitegpt ' +
    'assistant smart genius proai ultra maxai nova zenith apex vertex pulse quantum neo omega ' +
    'mathgpt grammar'
).split(/\s+/));

/* ------------------------------ Anime images ----------------------------- */
const ANIME_IMAGE = {
    garl: 'waifu', neko: 'neko', megumin: 'megumin', maid: 'maid', awoo: 'awoo',
    animegirl: 'waifu', animegirl1: 'waifu', animegirl2: 'neko', animegirl3: 'megumin'
};

async function animeImage(sock, chatId, message, kind) {
    try {
        const res = await fetch(`https://api.waifu.pics/sfw/${kind}`);
        const data = await res.json();
        if (!data?.url) throw new Error('no image');
        await sock.sendMessage(chatId, { image: { url: data.url }, caption: `✨ ${kind}` }, { quoted: message });
    } catch (_) {
        await reply(sock, chatId, message, '❌ Could not fetch anime image. Try again later.');
    }
}

/* ------------------------------- Fun / text ------------------------------ */
const FUN_PERCENT = {
    compatibility: '💞 Compatibility', aura: '✨ Aura', lovetest: '💘 Love test',
    muth: '😏 Muth level', sigma: '🐺 Sigma level', simp: '🥺 Simp level',
    vibe: '🌊 Vibe check', rate: '⭐ Rating', genius: '🧠 Genius level',
    fool: '🤡 Fool level', rich: '💰 Rich level', poor: '🪙 Poor level',
    boss: '👑 Boss level', king: '👑 King level', queen: '👸 Queen level',
    angel: '😇 Angel level', devil: '😈 Devil level', ghost: '👻 Ghost level',
    delulu: '🌀 Delulu level', redflag: '🚩 Red flag level', npc: '🎮 NPC level',
    maincharacter: '🎬 Main character energy', cringe: '😬 Cringe level'
};

const FUN_ROLE = (
    'dad mom son daughter boyfriend girlfriend twin partner bodyguard employee pet servant idol ' +
    'enemy crush teacher student rival bhai bahan wife husband chacha chachi nana nani mama mami ' +
    'bestfriend slave master'
).split(/\s+/);

const REACTIONS = (
    'clap shrug stare wave sip smug tickle yeet think highfive bite teehee scared bleh nom nya ' +
    'yawn cuddle carry kabedon baka bonk angry spin shake run nod nope dance punch handshake slap ' +
    'pout blowkiss holdhand salute thumbsup laugh tableflip yes no stop sorry sad shy cool celebrate ' +
    'yay awoo glomp happy heart moon confused shy2'
).split(/\s+/);

const REACTION_EMOJI = {
    clap: '👏', shrug: '🤷', stare: '👀', wave: '👋', sip: '🍵', smug: '😏', tickle: '🤭',
    yeet: '🚀', think: '🤔', highfive: '🙌', bite: '🦷', teehee: '😁', scared: '😱', bleh: '😛',
    nom: '😋', nya: '🐱', yawn: '🥱', cuddle: '🤗', carry: '🏋️', kabedon: '🧱', baka: '😤',
    bonk: '🔨', angry: '😡', spin: '🌀', shake: '🫨', run: '🏃', nod: '🙂', nope: '🙅',
    dance: '💃', punch: '👊', handshake: '🤝', slap: '🖐️', pout: '😗', blowkiss: '😘',
    holdhand: '🤝', salute: '🫡', thumbsup: '👍', laugh: '😂', tableflip: '┻━┻', yes: '✅',
    no: '❌', stop: '✋', sorry: '🙏', sad: '😢', shy: '🥺', cool: '😎', celebrate: '🎉',
    yay: '🥳', awoo: '🐺', glomp: '🤗', happy: '😊', heart: '❤️', moon: '🌙', confused: '😕'
};

/* ------------------------------ Logo styles ------------------------------ */
const LOGO_STYLES = {
    advglow: 'neon', amongus: 'glitch', bplogo: 'blackpink', bpstyle: 'blackpink',
    cartoontxt: 'impressive', deletetxt: 'glitch', clouds: 'ice', flag3d: 'metallic',
    freecreate: 'impressive', galaxy: 'purple', galaxywp: 'purple', glow: 'neon',
    gradient: 'purple', lightfx: 'light', logomaker: 'metallic', luxurygold: 'metallic',
    papercut: 'sand', pixelglitch: 'glitch', royal: 'metallic', typography: 'impressive',
    beach: 'sand', underwater: 'ice', watercolor: 'impressive', write: 'sand',
    logo: 'metallic'
};

/* ------------------------------ Font styles ------------------------------ */
const FONT_MAPS = [
    // bold sans, italic serif-ish, monospace, small caps, fullwidth, circled-ish fallback
    (t) => t.replace(/[a-zA-Z0-9]/g, (c) => {
        const base = c >= 'a' && c <= 'z' ? 0x1D5EE : c >= 'A' && c <= 'Z' ? 0x1D5D4 : 0x1D7EC;
        const off = c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 : c.toLowerCase().charCodeAt(0) - 97;
        return String.fromCodePoint(base + off);
    }),
    (t) => t.replace(/[a-z]/g, (c) => 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ'[c.charCodeAt(0) - 97])
        .replace(/[A-Z]/g, (c) => 'ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ'[c.charCodeAt(0) - 65]),
    (t) => t.replace(/[!-~]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xFEE0)).replace(/ /g, '　'),
    (t) => t.split('').join(' '),
    (t) => t.toUpperCase(),
    (t) => t.split('').reverse().join('')
];

/* ------------------------------ Settings info ---------------------------- */
const SETTINGS_INFO = {
    privacy: '🔐 Privacy settings are managed in WhatsApp > Settings > Privacy.',
    getprivacy: '🔐 Privacy settings are managed in WhatsApp > Settings > Privacy.',
    groupsprivacy: '👥 Group privacy: WhatsApp > Settings > Privacy > Groups.',
    setonline: '🟢 Online status follows your WhatsApp privacy settings.',
    online: '🟢 Bot is online 24/7.',
    recording: '🎙️ Recording presence is handled by WhatsApp.',
    statusview: '👁️ Use .autostatus to toggle status viewing/reacting.',
    antistatus: '🚫 Use .autostatus off to stop status reactions.',
    statusemoji: '✨ Status reaction emojis rotate automatically.',
    statuslike: '❤️ Use .autostatus react on/off.',
    adminaction: '👮 Admin actions are logged in group events.',
    mentionreply: '💬 Use .mention on/off.',
    autovv: '👁️ Use .antivv on/off.',
    delpath: '🗑️ Use .cleartmp to clear temp files.',
    reactemojis: '⚡ Command reactions are automatic.',
    owneremojis: '👑 Owner reactions are automatic.',
    stickername: '🏷️ Sticker pack name: TRESFOR-XD.',
    description: '📝 TRESFOR-XD by ANICADE Tech.',
    botname: '🤖 Bot name: TRESFOR-XD.',
    ownername: '👑 Owner: Tresfor Wrld.',
    ownernumber: '👑 Owner number is in settings.js.',
    prefix: '⌨️ Prefix: .',
    channel: '📢 Channel: TRESFOR-XD • ANICADE™ TECH.'
};

/* --------------------------------- Router -------------------------------- */
async function playRps(sock, chatId, message, mine) {
    const choices = ['rock', 'paper', 'scissors'];
    const icons = { rock: '✊', paper: '✋', scissors: '✌️' };
    const bot = choices[Math.floor(Math.random() * 3)];
    const beats = { rock: 'scissors', paper: 'rock', scissors: 'paper' };
    const result = mine === bot ? '🤝 Draw!' : beats[mine] === bot ? '🏆 You win!' : '🤖 Bot wins!';
    await reply(sock, chatId, message,
        `${icons[mine]} You: *${mine}*\n${icons[bot]} TRESFOR-XD: *${bot}*\n${result}\nSend *.rps* to play again.`);
    return true;
}

async function handleRpsSelection(sock, chatId, message) {
    const { getChoice } = require('../lib/downloadOptions');
    const choice = getChoice(message, 'rps');
    if (!['rock', 'paper', 'scissors'].includes(choice)) return false;
    return playRps(sock, chatId, message, choice);
}

async function handleExtraCommand(sock, chatId, message, userMessage, rawText, ctx = {}) {
    const token = String(userMessage || '').split(/\s+/)[0] || '';
    if (!token.startsWith('.')) return false;
    const cmd = token.slice(1);
    const arg = getCommandArg(message);
    const isOwner = Boolean(ctx.isOwnerOrSudo);
    const isGroup = String(chatId).endsWith('@g.us');

    // JAWAD-MD pack (2026-12-26): missing commands + real implementations
    // replacing earlier stubs. Each module returns false for commands it
    // does not own, so existing routing below is never shadowed.
    for (const pack of ['./jawadFun', './jawadMedia', './jawadGroup', './jawadUtil']) {
        try {
            const mod = require(pack);
            if ((mod?.COMMANDS?.includes(cmd) || mod?.PATTERN?.test(cmd)) && await mod.handle(sock, chatId, message, cmd, arg, { isOwner, isGroup })) {
                return true;
            }
        } catch (err) {
            console.error('[JAWAD PACK]', pack, cmd, err?.message || err);
            await reply(sock, chatId, message, '❌ That command hit a snag. Try again in a bit.');
            return true;
        }
    }

    const ownerOnly = async () => {
        await reply(sock, chatId, message, '🚫 Owner only command.');
        return true;
    };

    // AI model aliases -> .gpt / .gemini
    if (AI_ALIASES.has(cmd)) {
        const canonical = cmd.startsWith('gemini') || cmd === 'bard' ? 'gemini' : 'gpt';
        await aiCommand(sock, chatId, cloneWithText(message, `.${canonical} ${arg}`.trim()));
        return true;
    }

    // Anime images
    if (ANIME_IMAGE[cmd] || /^animegirl\d+$/.test(cmd) || /^anime[1-5]$/.test(cmd)) {
        await animeImage(sock, chatId, message, ANIME_IMAGE[cmd] || 'waifu');
        return true;
    }
    if (cmd === 'dog') { await animeImage(sock, chatId, message, 'awoo'); return true; }
    if (/^(boy|girl)dp\d+$/.test(cmd)) { await wallpaperCommand(sock, chatId, message); return true; }

    // Audio effect aliases
    const audioAlias = { smooth: 'slow', tupai: 'squirrel', chipmunk: 'squirrel', baby: 'fast', demon: 'deep', reverse: 'areverse' };
    if (audioAlias[cmd] && audioFx.commands?.[audioAlias[cmd]]) {
        await audioFx.commands[audioAlias[cmd]](sock, chatId, message);
        return true;
    }
    if (cmd === 'toptt' || cmd === 'tomp3') { await toAudioCommand(sock, chatId, message); return true; }
    if (/^sound\d+$/.test(cmd)) {
        await reply(sock, chatId, message, `🔊 Sound ${cmd.replace('sound', '')}: reply to audio with .bass/.deep/.robot for effects.`);
        return true;
    }

    // Downloader aliases
    if (['igdl', 'insta'].includes(cmd)) { await instagramCommand(sock, chatId, message); return true; }
    if (['ttdl', 'ttmp3', 'tiktoksearch'].includes(cmd)) { await tiktokCommand(sock, chatId, message); return true; }
    if (['fbdl', 'fbmp3'].includes(cmd)) { await facebookCommand(sock, chatId, message); return true; }
    if (cmd === 'pindl') { await reply(sock, chatId, message, '📌 Use .pin <query> for Pinterest.'); return true; }
    if (cmd === 'megadl' || cmd === 'dl' || cmd === 'dl2') {
        const url = extractUrl(message);
        if (/tiktok\.com/i.test(url)) await tiktokCommand(sock, chatId, message);
        else if (/instagram\.com/i.test(url)) await instagramCommand(sock, chatId, message);
        else if (/facebook\.com|fb\.watch/i.test(url)) await facebookCommand(sock, chatId, message);
        else if (/youtu/i.test(url)) await videoCommand(sock, chatId, message);
        else await reply(sock, chatId, message, '📥 Send/reply a TikTok, Instagram, Facebook or YouTube link with .dl');
        return true;
    }
    if (cmd === 'gitclone' || cmd === 'srepo') { await githubCommand(sock, chatId, message); return true; }
    if (cmd === 'yts') { await songCommand(sock, chatId, cloneWithText(message, `.song ${arg}`.trim())); return true; }
    if (['drama', 'cartoon'].includes(cmd)) { await movieCommand(sock, chatId, message); return true; }
    if (cmd === 'tsticker') { await stickerCommand(sock, chatId, message); return true; }
    if (cmd === 'surah') { await reply(sock, chatId, message, '🕌 Use .song <surah name> to download audio.'); return true; }

    // Fun percentages / roles / reactions
    if (FUN_PERCENT[cmd]) {
        const target = targetJid(message, arg);
        await reply(sock, chatId, message, `${FUN_PERCENT[cmd]}\n✩ ${tag(target)}\n✩ ${pct(cmd + target)}%`, [target]);
        return true;
    }
    if (FUN_ROLE.includes(cmd)) {
        const target = targetJid(message, arg);
        await reply(sock, chatId, message, `💞 *${cmd.charAt(0).toUpperCase() + cmd.slice(1)}*\n✩ ${tag(senderJid(message))}\n✩ ${cmd}:\n✩ ${tag(target)}`, [senderJid(message), target]);
        return true;
    }
    if (REACTIONS.includes(cmd)) {
        const target = targetJid(message, arg);
        const emoji = REACTION_EMOJI[cmd] || '✨';
        await reply(sock, chatId, message, `${emoji} ${tag(senderJid(message))} ${cmd} ${tag(target)}`, [senderJid(message), target]);
        return true;
    }
    if (cmd === 'emix') { await reply(sock, chatId, message, '😀 Use .emojimix 😀+😎'); return true; }
    if (cmd === 'shayari' || cmd === 'animequote') { await reply(sock, chatId, message, '🌸 Use .quote for a quote.'); return true; }

    // Group tools
    if (['everyone', 'tagall2'].includes(cmd)) { await tagAllCommand(sock, chatId, message); return true; }
    if (cmd === 'ginfo') { await groupInfoCommand(sock, chatId, message); return true; }
    if (cmd === 'link') {
        if (!isGroup) { await reply(sock, chatId, message, '👥 Group only command.'); return true; }
        try {
            const code = await sock.groupInviteCode(chatId);
            await reply(sock, chatId, message, `🔗 https://chat.whatsapp.com/${code}`);
        } catch (_) { await reply(sock, chatId, message, '❌ Bot must be admin to get the group link.'); }
        return true;
    }
    if (cmd === 'revoke') { await resetlinkCommand(sock, chatId, message); return true; }
    if (['accept', 'reject', 'requests'].includes(cmd)) {
        await reply(sock, chatId, message, '👥 Use .listrequest, .acceptall or .rejectall.');
        return true;
    }
    if (cmd === 'join' || cmd === 'invite') {
        const code = (extractUrl(message).match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/) || [])[1] || arg.trim();
        if (!code) { await reply(sock, chatId, message, '🔗 Usage: .join <group link/code>'); return true; }
        try { await sock.groupAcceptInvite(code); await reply(sock, chatId, message, '✅ Joined group.'); }
        catch (_) { await reply(sock, chatId, message, '❌ Could not join that group.'); }
        return true;
    }
    if (['chreact', 'chreact2', 'vote', 'vote2', 'delgcstatus', 'gcstatus', 'gcstatus2', 'antigcstatus', 'antigroupstatus'].includes(cmd)) {
        await reply(sock, chatId, message, '👥 Use .poll <question|option|option> for voting, .autostatus for status settings.');
        return true;
    }
    if (cmd === 'out' || cmd === 'leave') {
        if (!isOwner) return ownerOnly();
        if (!isGroup) { await reply(sock, chatId, message, '👥 Group only command.'); return true; }
        await reply(sock, chatId, message, '👋 Leaving group.');
        try { await sock.groupLeave(chatId); } catch (_) {}
        return true;
    }
    if (cmd === 'newgc') {
        if (!isOwner) return ownerOnly();
        try {
            const group = await sock.groupCreate(arg || 'TRESFOR-XD Group', [senderJid(message)]);
            await reply(sock, chatId, message, `✅ Group created: ${group?.subject || arg || 'TRESFOR-XD Group'}`);
        } catch (_) { await reply(sock, chatId, message, '❌ Could not create group.'); }
        return true;
    }
    if (cmd === 'updategname' || cmd === 'updategdesc') {
        await reply(sock, chatId, message, cmd === 'updategname' ? '✏️ Use .setgname <name>' : '✏️ Use .setgdesc <description>');
        return true;
    }

    // Logo / text styles
    if (LOGO_STYLES[cmd]) {
        await textmakerCommand(sock, chatId, message, `.${LOGO_STYLES[cmd]} ${arg}`, LOGO_STYLES[cmd]);
        return true;
    }
    if (/^font\d+$/.test(cmd) || cmd === 'fancy' || cmd === 'font') {
        if (!arg) { await reply(sock, chatId, message, `🔤 Usage: .${cmd} <text>`); return true; }
        const n = parseInt(cmd.replace(/\D/g, ''), 10) || 1;
        await reply(sock, chatId, message, FONT_MAPS[(n - 1) % FONT_MAPS.length](arg));
        return true;
    }

    // Main / utility
    if (cmd === 'fetch') { await reply(sock, chatId, message, '📥 Use .dl <link> or reply .dl to a link.'); return true; }
    if (cmd === 'ping2' || cmd === 'menu2') { await reply(sock, chatId, message, cmd === 'ping2' ? '🏓 Pong!' : '📋 Use .menu'); return true; }
    if (cmd === 'githubstalk') { await utilitiesCommand(sock, chatId, message, 'gitstalk', arg); return true; }
    if (cmd === 'mee' || cmd === 'id' || cmd === 'getlid') {
        await reply(sock, chatId, message, `🆔 ${senderJid(message)}`);
        return true;
    }
    if (cmd === 'gpass') { await reply(sock, chatId, message, `🔑 ${Math.random().toString(36).slice(2, 12)}`); return true; }
    if (/^unban\d+$/.test(cmd)) { await unbanCommand(sock, chatId, message); return true; }
    if (cmd === 'uptime' || cmd === 'runtime') { await reply(sock, chatId, message, `⏱️ Runtime: ${runtimeText()}`); return true; }
    if (cmd === 'structure' || cmd === 'structure2') {
        await reply(sock, chatId, message, '🤖 TRESFOR-XD\nOwner: Tresfor Wrld\nPowered: ANICADE Tech');
        return true;
    }
    if (cmd === 'caption' || cmd === 'getimage' || cmd === 'cpp' || cmd === 'sts' || cmd === 'rs') {
        await reply(sock, chatId, message, '🛠️ Use .sticker, .simage, .toaudio or .url depending on the media.');
        return true;
    }
    if (cmd === 'praytime') { await reply(sock, chatId, message, '🕌 Usage: .weather <city> for local times.'); return true; }
    if (cmd === 'img') { await wallpaperCommand(sock, chatId, message); return true; }

    // Owner controls (Queen Anita style)
    if (cmd === 'shutdown' || cmd === 'restart') {
        if (!isOwner) return ownerOnly();
        await reply(sock, chatId, message, cmd === 'restart' ? '🔄 Restarting bot...' : '🛑 Shutting down bot...');
        setTimeout(() => process.exit(cmd === 'restart' ? 1 : 0), 800);
        return true;
    }
    if (cmd === 'setppbot' || cmd === 'fullpp' || cmd === 'botdp' || cmd === 'setppall') {
        if (!isOwner) return ownerOnly();
        await setProfilePicture(sock, chatId, message);
        return true;
    }
    if (cmd === 'block' || cmd === 'unblock') {
        if (!isOwner) return ownerOnly();
        const target = targetJid(message, arg);
        try {
            await sock.updateBlockStatus(target, cmd === 'block' ? 'block' : 'unblock');
            await reply(sock, chatId, message, `${cmd === 'block' ? '🚫 Blocked' : '✅ Unblocked'} ${tag(target)}`, [target]);
        } catch (_) { await reply(sock, chatId, message, '❌ Could not update block status.'); }
        return true;
    }
    if (cmd === 'blocklist') {
        try {
            const list = await sock.fetchBlocklist();
            await reply(sock, chatId, message, list?.length ? `🚫 Blocked:\n${list.map(tag).join('\n')}` : '✅ Block list is empty.');
        } catch (_) { await reply(sock, chatId, message, '❌ Could not fetch block list.'); }
        return true;
    }
    if (cmd === 'getbio') {
        const target = targetJid(message, arg);
        try {
            const status = await sock.fetchStatus(target);
            await reply(sock, chatId, message, `📝 ${tag(target)}: ${status?.status || 'No bio'}`, [target]);
        } catch (_) { await reply(sock, chatId, message, '❌ Could not fetch bio.'); }
        return true;
    }
    if (['status', 'status2', 'paymsg', 'forward', 'fs1', 'fs2', 'un1', 'un2'].includes(cmd)) {
        if (cmd === 'forward') { await hideTagCommand(sock, chatId, message); return true; }
        await reply(sock, chatId, message, `⏱️ Runtime: ${runtimeText()}\n✅ Status: Online`);
        return true;
    }
    if (cmd === 'delsudo' || cmd === 'listsudo') { await sudoCommand(sock, chatId, message); return true; }
    if (cmd === 'setname' || cmd === 'updatebio') {
        if (!isOwner) return ownerOnly();
        try {
            if (cmd === 'setname') await sock.updateProfileName(arg);
            else await sock.updateProfileStatus(arg);
            await reply(sock, chatId, message, '✅ Updated.');
        } catch (_) { await reply(sock, chatId, message, '❌ Update failed.'); }
        return true;
    }

    // More games
    if (cmd === 'guessnumber' || cmd === 'gn') {
        const key = `${chatId}:${senderJid(message)}`;
        const guess = parseInt(arg, 10);
        if (!guessGames.has(key) || !Number.isFinite(guess)) {
            guessGames.set(key, { n: 1 + Math.floor(Math.random() * 100), tries: 0 });
            await reply(sock, chatId, message, '🔢 I picked a number 1–100. Guess with *.gn <number>*');
            return true;
        }
        const game = guessGames.get(key);
        game.tries++;
        if (guess === game.n) {
            guessGames.delete(key);
            await reply(sock, chatId, message, `🎉 Correct! It was ${game.n} — ${game.tries} tries.`);
        } else {
            await reply(sock, chatId, message, guess < game.n ? '⬆️ Higher!' : '⬇️ Lower!');
        }
        return true;
    }
    if (cmd === 'mathquiz' || cmd === 'math') {
        const key = `${chatId}:${senderJid(message)}`;
        const answer = parseInt(arg, 10);
        if (mathGames.has(key) && Number.isFinite(answer)) {
            const correct = mathGames.get(key);
            mathGames.delete(key);
            await reply(sock, chatId, message,
                answer === correct ? '🎉 Correct! Type *.math* for another.' : `❌ Wrong — answer was ${correct}. Type *.math* to retry.`);
            return true;
        }
        const a = 2 + Math.floor(Math.random() * 48);
        const b = 2 + Math.floor(Math.random() * 48);
        const op = pick(['+', '-', '×']);
        const result = op === '+' ? a + b : op === '-' ? a - b : a * b;
        mathGames.set(key, result);
        const { sendOptionMenu } = require('../lib/downloadOptions');
        const opts = new Set([result]);
        while (opts.size < 4) opts.add(result + Math.floor(Math.random() * 21) - 10);
        const shuffled = [...opts].sort(() => Math.random() - 0.5);
        quizPending.set(key, { answer: shuffled.indexOf(result), kind: 'math' });
        await sendOptionMenu(sock, chatId, {
            text: `🧮 ${a} ${op} ${b} = ?\n👇 Tap your answer:`,
            options: shuffled.map((o, i) => ({ id: `itq:${i + 1}`, title: String(o) })),
            quoted: message,
            buttonText: 'Choose answer'
        });
        return true;
    }
    if (cmd === 'anagram') {
        const words = ['planet', 'banana', 'computer', 'guitar', 'elephant', 'rainbow', 'library', 'journey'];
        const word = pick(words);
        const scrambled = word.split('').sort(() => Math.random() - 0.5).join('');
        await reply(sock, chatId, message, `🔤 Unscramble: *${scrambled}*\nAnswer: ||${word}||`);
        return true;
    }
    if (cmd === 'wheel' || cmd === 'lottery') {
        const nums = new Set();
        while (nums.size < 6) nums.add(1 + Math.floor(Math.random() * 49));
        await reply(sock, chatId, message, `🎡 Lucky numbers: ${[...nums].sort((a, b) => a - b).join(' • ')}`);
        return true;
    }
    if (cmd === 'typingtest') {
        await reply(sock, chatId, message, '⌨️ Type this exactly:\n*The quick brown fox jumps over the lazy dog*');
        return true;
    }

    // Likable utility commands
    if (cmd === 'bmi') {
        const parts = arg.split(/\s+/).map(Number).filter((n) => n > 0);
        if (parts.length < 2) { await reply(sock, chatId, message, '⚖️ Usage: *.bmi <weight kg> <height m>*'); return true; }
        const bmi = parts[0] / (parts[1] * parts[1]);
        const label = bmi < 18.5 ? 'Underweight' : bmi < 25 ? 'Healthy' : bmi < 30 ? 'Overweight' : 'Obese';
        await reply(sock, chatId, message, `⚖️ BMI: ${bmi.toFixed(1)} (${label})`);
        return true;
    }
    if (cmd === 'password' || cmd === 'genpass') {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
        let out = '';
        for (let i = 0; i < 16; i++) out += chars[Math.floor(Math.random() * chars.length)];
        await reply(sock, chatId, message, `🔑 ${out}`);
        return true;
    }
    if (cmd === 'uuid') {
        await reply(sock, chatId, message, `🆔 ${require('crypto').randomUUID()}`);
        return true;
    }
    if (cmd === 'time' || cmd === 'date') {
        await reply(sock, chatId, message, `🕐 ${new Date().toLocaleString('en-GB', { timeZone: 'Africa/Lusaka' })} CAT`);
        return true;
    }
    if (cmd === 'sreact' || cmd === 'stickerreact') {
        // React to the replied message with a sticker (quoted sticker send).
        const ctx = message.message?.extendedTextMessage?.contextInfo;
        const quotedKey = ctx?.stanzaId
            ? { id: ctx.stanzaId, remoteJid: chatId, participant: ctx.participant, fromMe: false }
            : message.key;
        try {
            const res = await fetch('https://api.waifu.pics/sfw/happy');
            const data = await res.json();
            if (!data?.url) throw new Error('no sticker');
            const img = Buffer.from(await (await fetch(data.url)).arrayBuffer());
            await sock.sendMessage(chatId, { sticker: img }, {
                quoted: { key: quotedKey, message: ctx?.quotedMessage || { conversation: '' } }
            });
        } catch (_) {
            await sock.sendMessage(chatId, { react: { text: '❤️', key: quotedKey } }).catch(() => {});
        }
        return true;
    }

    if (cmd === 'autopoll') {
        startAutopollScheduler(sock);
        const sub = arg.trim().toLowerCase();
        if (sub === 'on' || sub === 'off') {
            if (!chatId.endsWith('@g.us')) {
                await reply(sock, chatId, message, '📊 AutoPoll daily mode works in groups. Use *.autopoll* for an instant poll.');
                return true;
            }
            const { file, data } = autopollState();
            data[chatId] = { enabled: sub === 'on', lastAt: sub === 'on' ? 0 : (data[chatId]?.lastAt || 0) };
            if (file) saveAutopoll(file, data);
            await reply(sock, chatId, message,
                sub === 'on'
                    ? '📊 AutoPoll ON — a fresh poll will be posted here daily.'
                    : '📊 AutoPoll OFF for this group.');
            if (sub === 'on') await sendAutoPoll(sock, chatId).catch(() => {});
            return true;
        }
        if (arg.includes('|')) {
            const parts = arg.split('|').map((x) => x.trim()).filter(Boolean);
            if (parts.length < 3) {
                await reply(sock, chatId, message, '📊 Usage: *.autopoll Question | option 1 | option 2*');
                return true;
            }
            await sendAutoPoll(sock, chatId, parts);
            return true;
        }
        await sendAutoPoll(sock, chatId);
        return true;
    }

    if (cmd === 'calc' || cmd === 'calculator') {
        const expr = arg.replace(/[^0-9+\-*/().% ^]/g, '').replace(/\^/g, '**');
        if (!expr.trim()) { await reply(sock, chatId, message, '🧮 Usage: *.calc 12*8+5*'); return true; }
        try {
            const value = Function(`"use strict"; return (${expr})`)();
            await reply(sock, chatId, message, `🧮 ${arg} = *${Math.round(value * 1e10) / 1e10}*`);
        } catch (_) { await reply(sock, chatId, message, '🧮 Could not calculate that. Try *.calc (12+8)/4*'); }
        return true;
    }
    if (cmd === 'convert') {
        const m = arg.match(/^([\d.]+)\s*(\w+)\s+(?:to\s+)?(\w+)$/i);
        const units = { km: 1000, m: 1, cm: 0.01, mm: 0.001, mi: 1609.34, yd: 0.9144, ft: 0.3048, in: 0.0254,
            kg: 1, g: 0.001, lb: 0.4536, oz: 0.02835, l: 1, ml: 0.001, gal: 3.785 };
        if (!m || !(m[2].toLowerCase() in units) || !(m[3].toLowerCase() in units)) {
            await reply(sock, chatId, message, '🔁 Usage: *.convert 5 km mi* (km m cm mm mi yd ft in kg g lb oz l ml gal)');
            return true;
        }
        const out = Number(m[1]) * units[m[2].toLowerCase()] / units[m[3].toLowerCase()];
        await reply(sock, chatId, message, `🔁 ${m[1]} ${m[2]} = *${Math.round(out * 1e6) / 1e6} ${m[3]}*`);
        return true;
    }
    if (cmd === 'element') {
        const elements = { h: ['Hydrogen', 1, 1.008], he: ['Helium', 2, 4.003], c: ['Carbon', 6, 12.011],
            n: ['Nitrogen', 7, 14.007], o: ['Oxygen', 8, 15.999], na: ['Sodium', 11, 22.99],
            mg: ['Magnesium', 12, 24.305], al: ['Aluminium', 13, 26.982], si: ['Silicon', 14, 28.085],
            p: ['Phosphorus', 15, 30.974], s: ['Sulfur', 16, 32.06], cl: ['Chlorine', 17, 35.45],
            k: ['Potassium', 19, 39.098], ca: ['Calcium', 20, 40.078], fe: ['Iron', 26, 55.845],
            cu: ['Copper', 29, 63.546], zn: ['Zinc', 30, 65.38], ag: ['Silver', 47, 107.87],
            au: ['Gold', 79, 196.97], pb: ['Lead', 82, 207.2] };
        const key = arg.trim().toLowerCase();
        const hit = elements[key] || Object.entries(elements).find(([, v]) => v[0].toLowerCase() === key)?.[1];
        const sym = elements[key] ? key : Object.entries(elements).find(([, v]) => v[0].toLowerCase() === key)?.[0];
        if (!hit) { await reply(sock, chatId, message, '⚛️ Usage: *.element Fe* or *.element iron*'); return true; }
        await reply(sock, chatId, message, `⚛️ *${hit[0]}* (${sym.toUpperCase()})\nAtomic number: ${hit[1]}\nAtomic mass: ${hit[2]} u`);
        return true;
    }
    if (cmd === 'percentage') {
        const [part, whole] = arg.split(/\s+/).map(Number);
        if (!part || !whole) { await reply(sock, chatId, message, '📊 Usage: *.percentage 45 60*'); return true; }
        await reply(sock, chatId, message, `📊 ${part}/${whole} = *${Math.round(part / whole * 10000) / 100}%*`);
        return true;
    }
    if (cmd === 'linksite' || cmd === 'paircode' || cmd === 'session') {
        await reply('⚡ *DEPLOY TRESFOR-XD*\n\nYou do NOT need a Render account.\n\n1. Create your KataBump account via this referral link: https://rl.katabump.fr/497e26\n2. GitHub is optional — star/fork: https://github.com/TresforWrld/TRESFOR-XD\n3. Get your SESSION_ID: open https://tresfor-xd-link.onrender.com, enter your WhatsApp number.\n4. Deploy on your KataBump server with your SESSION_ID, press Start, send .menu to test.\n5. Follow the TRESFOR-XD channel for updates.\n\nGuide: https://anicadetech.xyz/bots');
        return true;
    }
    if (cmd === 'rps') {
        const choices = ['rock', 'paper', 'scissors'];
        const mine = choices.find((c) => arg.toLowerCase().includes(c));
        if (!mine) {
            const { sendOptionMenu } = require('../lib/downloadOptions');
            await sendOptionMenu(sock, chatId, {
                text: '✊✋✌️ Rock Paper Scissors vs TRESFOR-XD — choose:',
                options: [
                    { id: 'rps:rock', title: '✊ Rock' },
                    { id: 'rps:paper', title: '✋ Paper' },
                    { id: 'rps:scissors', title: '✌️ Scissors' }
                ],
                quoted: message,
                buttonText: 'Choose your move'
            });
            return true;
        }
        return playRps(sock, chatId, message, mine);
    }
    if (cmd === 'dicebot') {
        const you = 1 + Math.floor(Math.random() * 6);
        const bot = 1 + Math.floor(Math.random() * 6);
        const faces = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
        const result = you > bot ? '🏆 You win!' : you < bot ? '🤖 Bot wins!' : '🤝 Draw!';
        await reply(sock, chatId, message, `🎲 You: ${faces[you - 1]} ${you}\n🤖 TRESFOR-XD: ${faces[bot - 1]} ${bot}\n${result}`);
        return true;
    }

    if (cmd === 'itquiz' || cmd === 'codequiz' || cmd === 'it') {
        await sendQuiz(sock, chatId, message, 'it');
        return true;
    }
    if (cmd === 'binary') {
        await sendQuiz(sock, chatId, message, 'binary');
        return true;
    }
    if (cmd === 'scores' || cmd === 'leaderboard') {
        const { data } = loadScores();
        const rows = Object.entries(data)
            .filter(([k]) => k.startsWith(`${chatId}:`))
            .map(([, v]) => v)
            .sort((a, b) => b.points - a.points)
            .slice(0, 10);
        if (!rows.length) {
            await reply(sock, chatId, message, '🏆 No scores yet. Play *.itquiz*, *.binary* or *.math* to earn points!');
            return true;
        }
        const medals = ['🥇', '🥈', '🥉'];
        await reply(sock, chatId, message,
            '🏆 *Game Leaderboard*\n' + rows.map((r, i) => `${medals[i] || `${i + 1}.`} ${r.name} — ${r.points} pts 🔥${r.streak}`).join('\n'));
        return true;
    }

    // Settings info aliases
    if (SETTINGS_INFO[cmd]) { await reply(sock, chatId, message, SETTINGS_INFO[cmd]); return true; }
    if (cmd === 'settings2') { await settingsCommand(sock, chatId, message); return true; }

    return false;
}

module.exports = { handleExtraCommand, handleRpsSelection, handleQuizSelection, AI_ALIASES };
