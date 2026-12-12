/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * File        : commands/update.js
 * Description : Check GitHub for a newer version and install it into the
 *               host's files (Katabump) without git.
 *
 * Commands    : .checkupdate  -> shows if an update exists (date, time, size)
 *               .update       -> installs with live progress, then restarts
 *
 * Needs       : nothing extra (built-in zip reader, no npm package)
 *               lib/launcher.js (restarts the bot after exit code 100)
 *
 * Optional env vars:
 *   UPDATE_REPO    owner/repo           (default: TresforWrld/TRESFOR-XD)
 *   UPDATE_BRANCH  branch to follow     (default: repo's default branch)
 *   GITHUB_TOKEN   only if the repo is private
 *   UPDATE_KEEP    extra comma-separated files/folders to never overwrite
 *                  (settings.js and config.js are always kept)
 *   AUTO_UPDATE    "true" = install automatically when a new version appears
 * ============================================================================ */

const axios = require('axios');
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');
const { execFile } = require('child_process');
const { formatCard, formatError } = require('../lib/uiFormat');
const isOwnerOrSudo = require('../lib/isOwner');

const REPO = process.env.UPDATE_REPO || 'TresforWrld/TRESFOR-XD';
const BRANCH = process.env.UPDATE_BRANCH || '';
const TOKEN = process.env.GITHUB_TOKEN || '';
const ROOT = process.cwd();
const STATE_FILE = path.join(ROOT, 'data', 'update.json');
const MAX_ZIP_BYTES = 100 * 1024 * 1024;

// Top-level files/folders that an update must NEVER overwrite or delete.
// Add your session folder name here if it is not already listed.
const PROTECTED = new Set([
    'node_modules', '.git', '.env', 'data', 'temp', 'tmp',
    'session', 'sessions', 'auth_info_baileys', 'auth', 'creds.json',
    'settings.js', 'config.js', // users set ownerNumber / API keys here
    ...String(process.env.UPDATE_KEEP || '').split(',').map((s) => s.trim()).filter(Boolean)
]);

let busy = false;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function ghHeaders() {
    const h = { 'User-Agent': 'TRESFOR-XD-updater', 'Accept': 'application/vnd.github+json' };
    if (TOKEN) h['Authorization'] = `Bearer ${TOKEN}`;
    return h;
}

async function gh(apiPath) {
    const res = await axios.get(`https://api.github.com${apiPath}`, { headers: ghHeaders(), timeout: 20000 });
    return res.data;
}

function readState() {
    try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (_) { return {}; }
}

function writeState(state) {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function fmtDateTime(iso) {
    // "2026-12-12T09:41:07Z" -> date "2026-12-12", time "09:41 UTC"
    return { date: iso.slice(0, 10), time: `${iso.slice(11, 16)} UTC` };
}

function fmtSize(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

async function isOwner(sock, chatId, message) {
    if (message?.key?.fromMe) return true;
    try {
        const senderId = message?.key?.participant || message?.key?.remoteJid;
        return Boolean(await isOwnerOrSudo(senderId, sock, chatId));
    } catch (_) {
        return false;
    }
}

async function getLatest() {
    const repo = await gh(`/repos/${REPO}`);
    const branch = BRANCH || repo.default_branch;
    const commit = await gh(`/repos/${REPO}/commits/${encodeURIComponent(branch)}`);

    // Size of the files an update would write (uncompressed, protected files excluded).
    // GitHub's repo "size" includes the whole git history, so it is not used unless this fails.
    let sizeBytes = (repo.size || 0) * 1024;
    try {
        const tree = await gh(`/repos/${REPO}/git/trees/${commit.commit.tree.sha}?recursive=1`);
        if (Array.isArray(tree.tree) && !tree.truncated) {
            sizeBytes = tree.tree
                .filter((n) => n.type === 'blob' && !PROTECTED.has(String(n.path).split('/')[0]))
                .reduce((sum, n) => sum + (n.size || 0), 0);
        }
    } catch (_) {}

    return {
        sha: commit.sha,
        short: commit.sha.slice(0, 7),
        branch,
        iso: commit.commit.committer.date,
        message: String(commit.commit.message || '').split('\n')[0].slice(0, 80),
        repoBytes: sizeBytes
    };
}

// ---------------------------------------------------------------------------
// Progress bar (one message, edited in place)
// ---------------------------------------------------------------------------
function progressCard(percent, stage) {
    const filled = Math.round(percent / 10);
    const brand = '❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️';
    return [
        '┏━━━━━━━━━━━━━❥❥❥',
        `┃ ${brand}`,
        '┗━━━━━━━━━━━━━❥❥❥',
        '',
        '✩ 🔄 𝐔𝐩𝐝𝐚𝐭𝐢𝐧𝐠 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃...',
        `✩ 📊 [${'█'.repeat(filled)}${'░'.repeat(10 - filled)}] ${percent}%`,
        `✩ ⚙️ ${stage}`,
        '',
        `🚘 ${brand}`
    ].join('\n');
}

function createProgress(sock, chatId, key) {
    let lastAt = Date.now();
    let lastPercent = 0;
    let queue = Promise.resolve();

    return (percent, stage, force = false) => {
        const value = Math.max(lastPercent, Math.min(100, Math.round(percent)));
        // Throttled so WhatsApp is not flooded with edits.
        if (!key || (!force && (Date.now() - lastAt < 1500 || value === lastPercent))) return queue;
        lastAt = Date.now();
        lastPercent = value;
        queue = queue
            .then(() => sock.sendMessage(chatId, { text: progressCard(value, stage), edit: key }))
            .catch((err) => console.warn('[UPDATE] progress edit failed:', err?.message || err));
        return queue;
    };
}

// ---------------------------------------------------------------------------
// Core install logic (no chat UI in here, so auto-update can reuse it)
// ---------------------------------------------------------------------------
// Minimal built-in ZIP reader (no npm package needed). Handles the standard
// deflate/stored archives GitHub produces.
function readZipEntries(buf) {
    let eocd = -1;
    const lowest = Math.max(0, buf.length - 22 - 65535);
    for (let i = buf.length - 22; i >= lowest; i--) {
        if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('downloaded file is not a valid zip');

    const total = buf.readUInt16LE(eocd + 10);
    let off = buf.readUInt32LE(eocd + 16);
    const entries = [];

    for (let n = 0; n < total; n++) {
        if (buf.readUInt32LE(off) !== 0x02014b50) throw new Error('corrupt zip directory');
        const method = buf.readUInt16LE(off + 10);
        const compSize = buf.readUInt32LE(off + 20);
        const nameLen = buf.readUInt16LE(off + 28);
        const extraLen = buf.readUInt16LE(off + 30);
        const commentLen = buf.readUInt16LE(off + 32);
        const localOff = buf.readUInt32LE(off + 42);
        const name = buf.toString('utf8', off + 46, off + 46 + nameLen);
        if (compSize === 0xffffffff || localOff === 0xffffffff) throw new Error('zip64 archives are not supported');
        entries.push({ name, method, compSize, localOff });
        off += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
}

function readZipEntryData(buf, entry) {
    const lo = entry.localOff;
    if (buf.readUInt32LE(lo) !== 0x04034b50) throw new Error('corrupt zip entry');
    const nameLen = buf.readUInt16LE(lo + 26);
    const extraLen = buf.readUInt16LE(lo + 28);
    const start = lo + 30 + nameLen + extraLen;
    const raw = buf.subarray(start, start + entry.compSize);

    if (entry.method === 0) return Buffer.from(raw);
    if (entry.method === 8) return zlib.inflateRawSync(raw, { maxOutputLength: 50 * 1024 * 1024 });
    throw new Error(`unsupported zip compression method ${entry.method}`);
}

async function performUpdate(latest, notifyJid, progress = () => {}) {
    await progress(5, 'Downloading update...', true);
    const res = await axios.get(`https://api.github.com/repos/${REPO}/zipball/${latest.sha}`, {
        headers: ghHeaders(),
        responseType: 'arraybuffer',
        timeout: 120000,
        maxContentLength: MAX_ZIP_BYTES,
        maxBodyLength: MAX_ZIP_BYTES,
        onDownloadProgress: (e) => {
            // GitHub often sends no total, so fall back to an estimate.
            const total = e.total || latest.repoBytes || 1;
            progress(5 + Math.min(1, e.loaded / total) * 55, 'Downloading update...');
        }
    });

    const zipBuffer = Buffer.from(res.data);
    const entries = readZipEntries(zipBuffer);
    if (!entries.length) throw new Error('downloaded archive is empty');
    await progress(60, 'Applying files & preserving config...', true);

    // GitHub wraps everything in one folder like "TresforWrld-TRESFOR-XD-abc1234/"
    const first = entries.find((e) => e.name.includes('/'));
    if (!first) throw new Error('unexpected archive layout');
    const prefix = first.name.split('/')[0] + '/';
    let written = 0;
    let done = 0;
    let pkgChanged = false;

    for (const entry of entries) {
        done++;
        if (entry.name.endsWith('/') || !entry.name.startsWith(prefix)) continue;
        const rel = entry.name.slice(prefix.length);
        if (!rel) continue;

        const top = rel.split('/')[0];
        if (PROTECTED.has(top)) continue;

        const target = path.join(ROOT, rel);
        if (!target.startsWith(ROOT + path.sep)) continue; // block path traversal

        const data = readZipEntryData(zipBuffer, entry);
        if (rel === 'package.json') {
            try { pkgChanged = fs.readFileSync(target, 'utf8') !== data.toString('utf8'); } catch (_) { pkgChanged = true; }
        }

        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, data);
        written++;
        await progress(60 + (done / entries.length) * 30, 'Applying files & preserving config...');
    }

    let npmNote = 'not needed';
    if (pkgChanged) {
        await progress(92, 'Installing packages...', true);
        npmNote = await new Promise((resolve) => {
            execFile('npm', ['install', '--omit=dev', '--no-audit', '--no-fund'],
                { cwd: ROOT, timeout: 240000 },
                (err) => resolve(err ? 'failed (run npm install manually)' : 'done'));
        });
    }

    // "notify" is read after the restart to announce the finished update.
    writeState({
        sha: latest.sha,
        date: latest.iso,
        updatedAt: new Date().toISOString(),
        notify: { jid: notifyJid, message: latest.message, written, npmNote }
    });
    return { written, zipBytes: zipBuffer.length, npmNote };
}

function restartSoon() {
    // Exit code 100 tells lib/launcher.js to start the bot again.
    setTimeout(() => process.exit(100), 2500);
}

// Call when the connection opens: announces an update that was just installed.
async function sendUpdateNotice(sock) {
    const { notify, ...state } = readState();
    if (!notify?.jid) return;

    await sock.sendMessage(notify.jid, {
        text: formatCard('🔔 𝐁𝐎𝐓 𝐔𝐏𝐃𝐀𝐓𝐄𝐃', [
            `Version : ${state.sha.slice(0, 7)}`,
            `Change  : ${notify.message}`,
            `Files   : ${notify.written} updated`,
            `npm     : ${notify.npmNote}`,
            'Status  : Restarted and online'
        ], { includeFooterEmoji: false })
    });
    writeState(state); // cleared only after it was sent
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------
async function checkUpdateCommand(sock, chatId, message) {
    try {
        if (!(await isOwner(sock, chatId, message))) {
            await sock.sendMessage(chatId, { text: formatError('🚫 𝐎𝐖𝐍𝐄𝐑 𝐎𝐍𝐋𝐘', 'Only the bot owner can check for updates.') }, { quoted: message });
            return;
        }

        const latest = await getLatest();
        const state = readState();
        const { date, time } = fmtDateTime(latest.iso);

        if (state.sha === latest.sha) {
            await sock.sendMessage(chatId, {
                text: formatCard('✅ 𝐔𝐏 𝐓𝐎 𝐃𝐀𝐓𝐄', [
                    `Version : ${latest.short}`,
                    `Date    : ${date}`,
                    `Time    : ${time}`
                ], { includeFooterEmoji: false })
            }, { quoted: message });
            return;
        }

        await sock.sendMessage(chatId, {
            text: formatCard('🆕 𝐔𝐏𝐃𝐀𝐓𝐄 𝐀𝐕𝐀𝐈𝐋𝐀𝐁𝐋𝐄', [
                `Latest  : ${latest.short} (${latest.branch})`,
                `Date    : ${date}`,
                `Time    : ${time}`,
                `Size    : ~${fmtSize(latest.repoBytes)}`,
                `Change  : ${latest.message}`,
                state.sha ? `Current : ${state.sha.slice(0, 7)}` : 'Current : unknown',
                '',
                'Send *.update* to install it.'
            ], { includeFooterEmoji: false })
        }, { quoted: message });
    } catch (err) {
        console.error('[UPDATE] check failed:', err?.response?.status || '', err?.message || err);
        await sock.sendMessage(chatId, { text: formatError('❌ 𝐂𝐇𝐄𝐂𝐊 𝐅𝐀𝐈𝐋𝐄𝐃', 'Could not reach GitHub. Try again later.') }, { quoted: message });
    }
}

async function updateCommand(sock, chatId, message) {
    if (!(await isOwner(sock, chatId, message))) {
        await sock.sendMessage(chatId, { text: formatError('🚫 𝐎𝐖𝐍𝐄𝐑 𝐎𝐍𝐋𝐘', 'Only the bot owner can update the bot.') }, { quoted: message });
        return;
    }
    if (busy) {
        await sock.sendMessage(chatId, { text: formatError('⏳ 𝐁𝐔𝐒𝐘', 'An update is already running.') }, { quoted: message });
        return;
    }

    busy = true;
    try {
        const latest = await getLatest();
        const state = readState();

        if (state.sha === latest.sha) {
            await sock.sendMessage(chatId, { text: formatCard('✅ 𝐔𝐏 𝐓𝐎 𝐃𝐀𝐓𝐄', [`Version : ${latest.short}`], { includeFooterEmoji: false }) }, { quoted: message });
            return;
        }

        const status = await sock.sendMessage(chatId, { text: progressCard(0, 'Starting update...') }, { quoted: message });
        const progress = createProgress(sock, chatId, status?.key);

        const result = await performUpdate(latest, chatId, progress);

        await progress(100, `Done: ${result.written} files. Restarting bot...`, true);
        restartSoon();
    } catch (err) {
        console.error('[UPDATE] install failed:', err?.response?.status || '', err?.stack || err?.message || err);
        await sock.sendMessage(chatId, { text: formatError('❌ 𝐔𝐏𝐃𝐀𝐓𝐄 𝐅𝐀𝐈𝐋𝐄𝐃', 'Update failed. Nothing was restarted. Check the console log.') }, { quoted: message });
    } finally {
        busy = false;
    }
}

// ---------------------------------------------------------------------------
// Optional background check. Call once after the bot connects:
//   startAutoUpdate(sock, ownerJid)
// Notifies the owner of new versions, or installs them if AUTO_UPDATE=true.
// ---------------------------------------------------------------------------
let autoStarted = false;
let currentSock = null;

function startAutoUpdate(sock, ownerJid, everyHours = 6) {
    currentSock = sock; // keep the newest socket after reconnects
    if (autoStarted) return;
    autoStarted = true;
    let lastNotified = '';

    const tick = async () => {
        if (busy) return;
        try {
            const latest = await getLatest();
            if (readState().sha === latest.sha) return;

            if (String(process.env.AUTO_UPDATE).toLowerCase() === 'true') {
                busy = true;
                try {
                    await performUpdate(latest, ownerJid);
                    restartSoon();
                } finally { busy = false; }
            } else if (lastNotified !== latest.sha) {
                lastNotified = latest.sha;
                const { date, time } = fmtDateTime(latest.iso);
                await currentSock.sendMessage(ownerJid, {
                    text: formatCard('🆕 𝐔𝐏𝐃𝐀𝐓𝐄 𝐀𝐕𝐀𝐈𝐋𝐀𝐁𝐋𝐄', [`Latest : ${latest.short}`, `Date   : ${date}`, `Time   : ${time}`, `Size   : ~${fmtSize(latest.repoBytes)}`, '', 'Send *.update* to install.'], { includeFooterEmoji: false })
                });
            }
        } catch (err) {
            console.error('[UPDATE] background check failed:', err?.message || err);
        }
    };

    setTimeout(tick, 60 * 1000);
    setInterval(tick, everyHours * 60 * 60 * 1000);
}

module.exports = { checkUpdateCommand, updateCommand, startAutoUpdate, sendUpdateNotice };
