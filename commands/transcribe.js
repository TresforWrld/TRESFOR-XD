'use strict';
/* .transcribe — reply to a voice note / audio to get its text.
 * Providers, in order (first configured wins, nothing fake):
 *  1. GROQ_API_KEY   -> Groq whisper-large-v3-turbo (free tier available)
 *  2. OPENAI_API_KEY -> OpenAI whisper-1
 *  3. Local `whisper` CLI on PATH (WHISPER_CMD to override), if installed
 * With none configured the user is told exactly how the owner enables it. */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { formatCard, formatError } = require('../lib/uiFormat');

const MAX_BYTES = 25 * 1024 * 1024;
function unwrap(m) {
    if (!m || typeof m !== 'object') return m;
    return m.ephemeralMessage?.message || m.viewOnceMessage?.message || m.viewOnceMessageV2?.message || m.documentWithCaptionMessage?.message || m;
}
function quotedAudio(message) {
    const ctx = message?.message?.extendedTextMessage?.contextInfo;
    const q = unwrap(ctx?.quotedMessage);
    if (q?.audioMessage) return q.audioMessage;
    const own = unwrap(message?.message);
    return own?.audioMessage || null;
}
async function downloadAudio(audioMessage, deps = {}) {
    const dl = deps.downloadContentFromMessage || require('@whiskeysockets/baileys').downloadContentFromMessage;
    const stream = await dl(audioMessage, 'audio');
    const chunks = [];
    for await (const c of stream) { chunks.push(c); if (Buffer.concat(chunks).length > MAX_BYTES) throw new Error('Audio is over 25 MB — send a shorter voice note.'); }
    return Buffer.concat(chunks);
}
async function apiTranscribe(url, key, model, buf, mime, fetchImpl) {
    const form = new FormData();
    form.append('file', new Blob([buf], { type: mime || 'audio/ogg' }), 'voice.ogg');
    form.append('model', model);
    form.append('response_format', 'json');
    const res = await fetchImpl(url, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal: AbortSignal.timeout(120000) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `Transcription API error ${res.status}`);
    return String(data.text || '').trim();
}
function localWhisper(buf, deps = {}) {
    return new Promise((resolve, reject) => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'txd-stt-'));
        const file = path.join(dir, 'voice.ogg');
        fs.writeFileSync(file, buf);
        const cmd = process.env.WHISPER_CMD || 'whisper';
        execFile(cmd, [file, '--model', process.env.WHISPER_MODEL || 'base', '--output_format', 'txt', '--output_dir', dir],
            { timeout: 300000 }, (err) => {
                try {
                    if (err) return reject(err);
                    resolve(fs.readFileSync(path.join(dir, 'voice.txt'), 'utf8').trim());
                } catch (e) { reject(e); }
                finally { fs.rmSync(dir, { recursive: true, force: true }); }
            });
    });
}
async function transcribeBuffer(buf, mime, deps = {}) {
    const fetchImpl = deps.fetch || fetch;
    const groq = process.env.GROQ_API_KEY, openai = process.env.OPENAI_API_KEY;
    if (groq) return { text: await apiTranscribe('https://api.groq.com/openai/v1/audio/transcriptions', groq, 'whisper-large-v3-turbo', buf, mime, fetchImpl), provider: 'Groq Whisper' };
    if (openai) return { text: await apiTranscribe('https://api.openai.com/v1/audio/transcriptions', openai, 'whisper-1', buf, mime, fetchImpl), provider: 'OpenAI Whisper' };
    if (deps.localWhisper || process.env.WHISPER_CMD) return { text: await (deps.localWhisper || localWhisper)(buf, deps), provider: 'local Whisper' };
    // Probe PATH for a whisper binary before giving up.
    const { execFileSync } = require('child_process');
    try { execFileSync('which', ['whisper'], { stdio: 'ignore' }); return { text: await localWhisper(buf, deps), provider: 'local Whisper' }; } catch (_) {}
    return null;
}
async function transcribeCommand(sock, chatId, message, args = '', deps = {}) {
    const send = (text) => sock.sendMessage(chatId, { text }, { quoted: message });
    const audio = quotedAudio(message);
    if (!audio) return send(formatError('TRANSCRIBE', 'Reply to a voice note or audio with *.transcribe* and I will turn it into text.', { command: 'transcribe' }));
    try { await sock.sendMessage(chatId, { react: { text: '🎙️', key: message.key } }); } catch (_) {}
    try {
        const buf = deps.buffer || await downloadAudio(audio, deps);
        const out = await transcribeBuffer(buf, audio.mimetype, deps);
        if (!out) return send(formatError('TRANSCRIBE NOT SET UP',
            'Voice transcription needs one free key on the bot host: set GROQ_API_KEY (free at console.groq.com) or OPENAI_API_KEY, or install local Whisper. Owner: add it to the panel environment and restart — then .transcribe works for everyone.',
            { command: 'transcribe' }));
        if (!out.text) return send(formatError('TRANSCRIBE', 'No speech could be heard in that audio.', { command: 'transcribe' }));
        return send(formatCard('VOICE TRANSCRIPT', [out.text, `— via ${out.provider}`], { command: 'transcribe' }));
    } catch (e) {
        return send(formatError('TRANSCRIBE FAILED', String(e.message || e).slice(0, 300), { command: 'transcribe' }));
    }
}
module.exports = { transcribeCommand, transcribeBuffer, quotedAudio };
