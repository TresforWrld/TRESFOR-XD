/* ============================================================================
 * TRESFOR-XD  |  commands/aiStyles.js
 * AI photo styles, image edit/generation and extra chat models.
 *
 * Provider endpoints are configurable (settings.js or env) because AI services
 * change often. Defaults use Pollinations (no key). Set these to switch:
 *   AI_IMAGE_EDIT_URL  template with {prompt} {image} {seed}
 *   AI_IMAGE_URL       template with {prompt} {model} {seed}
 *   AI_CHAT_URL        OpenAI-compatible /chat/completions style endpoint
 *   AI_API_KEY         bearer key if your provider needs one
 *   AI_VIDEO_URL       template with {prompt} {seed} (optional, for .txt2video)
 * ========================================================================== */
const axios = require('axios');
const settings = require('../settings');
const { banner, getMediaTarget, downloadMedia, getRest, getQuotedText, reply, react, splitLong } = require('../lib/botKit');
const { ffmpegConvert, uploadTemp } = require('../lib/mediaKit');

const IMG_EDIT_URL = process.env.AI_IMAGE_EDIT_URL || settings?.aiImageEditUrl ||
    'https://image.pollinations.ai/prompt/{prompt}?model=kontext&image={image}&width=1024&height=1024&nologo=true&seed={seed}';
const IMG_GEN_URL = process.env.AI_IMAGE_URL || settings?.aiImageUrl ||
    'https://image.pollinations.ai/prompt/{prompt}?model={model}&width=1024&height=1024&nologo=true&seed={seed}';
const CHAT_URL = process.env.AI_CHAT_URL || settings?.aiChatUrl || 'https://text.pollinations.ai/openai';
const VIDEO_URL = process.env.AI_VIDEO_URL || settings?.aiVideoUrl || '';
const AI_KEY = process.env.AI_API_KEY || settings?.aiApiKey || '';

const IMAGE_MODELS = { dalle: 'gptimage', diffusion: 'turbo', bananagen: 'nanobanana', ...(settings?.aiImageModels || {}) };
const CHAT_MODELS = { qwen: 'qwen-coder', allam: 'allam', ...(settings?.aiChatModels || {}) };

const STYLES = {
    toanime: 'Redraw this photo as a high quality anime illustration. Keep the same person, face, pose, clothing and composition.',
    ghibli: 'Redraw this photo as a hand-painted Studio Ghibli style animation frame, soft watercolor backgrounds, warm light. Keep the same people and composition.',
    tochibi: 'Turn this photo into a cute chibi character with a big head, tiny body and big eyes. Keep hair, clothing and colors recognisable.',
    tocartoon: 'Convert this photo into a clean colorful cartoon illustration with bold outlines. Keep the same person and pose.',
    topixar: 'Convert this photo into a 3D animated Pixar-style character render. Keep the same person, expression and clothing.',
    todisney: 'Convert this photo into a classic Disney animated movie character illustration. Keep the same person and pose.',
    tomanga: 'Convert this photo into a black and white Japanese manga panel with ink lines and screentone shading.',
    tofigure: 'Turn the person in this photo into a collectible PVC figure standing on a desk, with a toy box beside it. Keep face and outfit recognisable.',
    toroblox: 'Convert the person in this photo into a blocky Roblox avatar with the same hair color and outfit colors.',
    topolaroid: 'Make this photo look like a vintage Polaroid instant print with a white border, film grain and faded warm colors.',
    tobald: 'Edit this photo so the person is bald. Keep everything else exactly the same.'
};

function fill(tpl, vars) {
    return tpl.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(vars[k] ?? ''));
}

const authHeaders = () => (AI_KEY ? { Authorization: `Bearer ${AI_KEY}` } : {});

async function fetchImage(url) {
    const res = await axios.get(url, {
        responseType: 'arraybuffer', timeout: 150000, headers: authHeaders(), validateStatus: (s) => s < 400, maxContentLength: 25 * 1024 * 1024
    });
    const type = String(res.headers['content-type'] || '');
    const buf = Buffer.from(res.data);
    if (!type.startsWith('image/') || buf.length < 2000) throw new Error('Provider did not return an image');
    return buf;
}

async function runStyle(sock, chatId, message, prompt, label) {
    const target = getMediaTarget(message, ['image']);
    if (!target) {
        return reply(sock, chatId, message, banner('🎨 AI PHOTO', [`Reply to a photo (or send one with the caption) using *${label}*`]));
    }
    await react(sock, message, '⏳');
    try {
        const raw = await downloadMedia(target, 15 * 1024 * 1024);
        const small = await ffmpegConvert(raw, 'jpg', 'jpg', ['-vf', "scale='min(1024,iw)':-2", '-q:v', '3']);
        const link = await uploadTemp(small, 'input.jpg', '1h');
        const url = fill(IMG_EDIT_URL, { prompt, image: link, seed: Math.floor(Math.random() * 1e6) });
        const out = await fetchImage(url);
        await sock.sendMessage(chatId, { image: out, caption: banner('🎨 AI PHOTO', [`Style: ${label}`]) }, { quoted: message });
        await react(sock, message, '✅');
    } catch (err) {
        console.error('[AISTYLE]', err?.message || err);
        await reply(sock, chatId, message, banner('⚠️ AI ERROR', ['The AI service did not return an image.', 'It may be busy. Try again in a minute.']));
    }
}

async function runGenerate(sock, chatId, message, cmd) {
    const prompt = getRest(message) || getQuotedText(message);
    if (!prompt) return reply(sock, chatId, message, banner('🖼️ AI IMAGE', [`Usage: \`.${cmd} <describe the image>\``]));
    await react(sock, message, '⏳');
    try {
        const url = fill(IMG_GEN_URL, { prompt, model: IMAGE_MODELS[cmd] || 'flux', seed: Math.floor(Math.random() * 1e6) });
        const out = await fetchImage(url);
        await sock.sendMessage(chatId, { image: out, caption: banner('🖼️ AI IMAGE', [`Prompt: ${prompt.slice(0, 200)}`]) }, { quoted: message });
        await react(sock, message, '✅');
    } catch (err) {
        console.error('[AIGEN]', err?.message || err);
        await reply(sock, chatId, message, banner('⚠️ AI ERROR', ['Could not generate that image right now.']));
    }
}

async function runChat(sock, chatId, message, cmd) {
    const q = getRest(message) || getQuotedText(message);
    if (!q) return reply(sock, chatId, message, banner('🤖 AI CHAT', [`Usage: \`.${cmd} <question>\``]));
    await react(sock, message, '🤖');
    try {
        const res = await axios.post(CHAT_URL, {
            model: CHAT_MODELS[cmd],
            messages: [
                { role: 'system', content: 'You are a helpful assistant inside a WhatsApp bot. Keep answers clear and reasonably short.' },
                { role: 'user', content: q }
            ]
        }, { timeout: 90000, headers: { 'Content-Type': 'application/json', ...authHeaders() } });
        const text = res.data?.choices?.[0]?.message?.content || res.data?.response || (typeof res.data === 'string' ? res.data : '');
        if (!text) throw new Error('Empty response');
        for (const part of splitLong(text.trim())) await reply(sock, chatId, message, part);
    } catch (err) {
        console.error('[AICHAT]', err?.message || err);
        await reply(sock, chatId, message, banner('⚠️ AI ERROR', [`${cmd.toUpperCase()} is not responding right now.`]));
    }
}

const commands = {};
for (const [name, prompt] of Object.entries(STYLES)) {
    commands[name] = (sock, chatId, message) => runStyle(sock, chatId, message, prompt, `.${name}`);
}

const editHandler = async (sock, chatId, message) => {
    const instruction = getRest(message);
    if (!instruction) {
        return reply(sock, chatId, message, banner('✏️ AI EDIT', ['Reply to a photo with `.editai <what to change>`', 'Example: `.editai make the background a beach at sunset`']));
    }
    return runStyle(sock, chatId, message, instruction, '.editai');
};
commands.editai = editHandler;
commands.imageedit = editHandler;

['dalle', 'diffusion', 'bananagen'].forEach((n) => { commands[n] = (s, c, m) => runGenerate(s, c, m, n); });
['qwen', 'allam'].forEach((n) => { commands[n] = (s, c, m) => runChat(s, c, m, n); });

commands.txt2video = async (sock, chatId, message) => {
    const prompt = getRest(message);
    if (!prompt) return reply(sock, chatId, message, banner('🎬 TEXT TO VIDEO', ['Usage: `.txt2video <describe the video>`']));
    if (!VIDEO_URL) {
        return reply(sock, chatId, message, banner('🎬 TEXT TO VIDEO', ['No video provider is configured.', 'Set AI_VIDEO_URL (template with {prompt} and {seed}) in your env or settings.js.']));
    }
    await react(sock, message, '⏳');
    try {
        const res = await axios.get(fill(VIDEO_URL, { prompt, seed: Math.floor(Math.random() * 1e6) }), {
            responseType: 'arraybuffer', timeout: 240000, headers: authHeaders(), maxContentLength: 60 * 1024 * 1024
        });
        let buf = Buffer.from(res.data);
        const type = String(res.headers['content-type'] || '');
        if (type.includes('json')) {
            const j = JSON.parse(buf.toString('utf8'));
            const link = j.url || j.video || j.result?.url || j.data?.url;
            if (!link) throw new Error('No video URL in response');
            buf = Buffer.from((await axios.get(link, { responseType: 'arraybuffer', timeout: 120000 })).data);
        }
        await sock.sendMessage(chatId, { video: buf, caption: banner('🎬 AI VIDEO', [`Prompt: ${prompt.slice(0, 200)}`]) }, { quoted: message });
    } catch (err) {
        console.error('[AIVIDEO]', err?.message || err);
        await reply(sock, chatId, message, banner('⚠️ AI ERROR', ['Video generation failed or timed out.']));
    }
};

module.exports = {
    commands,
    menu: [...Object.keys(STYLES), 'editai <text>', 'imageedit <text>', 'dalle <prompt>', 'diffusion <prompt>', 'bananagen <prompt>', 'qwen <q>', 'allam <q>', 'txt2video <prompt>']
};
