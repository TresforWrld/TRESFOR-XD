/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * File        : commands/update.js
 * Description : Check GitHub for a newer version and install it into the
 *               host's files (Katabump) without git.
 *
 * Commands    : .checkupdate  -> shows if an update exists (date, time, size, what changed)
 *               .update       -> installs with live progress, then restarts
 *
 * Also        : startAutoUpdate() warns the owner when the bot is out of date.
 *               hasPendingUpdateNotice() lets index.js skip the normal
 *               "connected" message on a restart caused by an update.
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
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
        try {
            const res = await axios.get(`https://api.github.com${apiPath}`, { headers: ghHeaders(), timeout: 20000 });
            return res.data;
        } catch (err) {
            lastErr = err;
            const status = err?.response?.status;
            if (status && status < 500 && status !== 403 && status !== 429) throw err;
            await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        }
    }
    throw lastErr;
}

function readState() {
    try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (_) { return {}; }
}

function writeState(state) {
    fs.mkdirSync(path.dirname(STATE_FILE), { recursive: true });
    fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
}

function patchState(patch) {
    writeState({ ...readState(), ...patch });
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
    let repo;
    try {
        repo = await gh(`/repos/${REPO}`);
    } catch (err) {
        // GitHub API rate-limited/unreachable on this host: fall back to
        // the branch archive (codeload) which needs no API quota.
        const branch = BRANCH || 'main';
        // Resolve the real commit SHA from the public Atom feed (no API quota).
        let sha = `branch-${branch}`;
        try {
            const feed = await axios.get(`https://github.com/${REPO}/commits/${branch}.atom`, {
                headers: { 'User-Agent': 'TRESFOR-XD-updater' }, timeout: 15000
            });
            const m = String(feed.data).match(/Commit\/([0-9a-f]{40})/i);
            if (m) sha = m[1];
        } catch (_) {}
        return {
            sha,
            short: sha.slice(0, 7),
            branch,
            iso: new Date().toISOString(),
            message: 'Latest version',
            repoBytes: 5 * 1024 * 1024,
            apiFallback: true
        };
    }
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
// "What changed": every commit and file since the installed version, grouped
// into a short readable summary (instead of only the newest commit message).
// ---------------------------------------------------------------------------
// Commit messages like "Update play.js" say nothing the file list doesn't already say.
const GENERIC_MSG = /^(?:(?:update|create|delete|rename|upload)\s+\S+|add files? via upload|initial commit|merge\b.*)$/i;

function areaOf(file) {
    const base = path.basename(file).replace(/\.[^.]+$/, '');
    if (file.startsWith('commands/')) return ['Commands', base];
    if (file.startsWith('lib/')) return ['Core libs', base];
    if (/^(index|main)\.js$/.test(file)) return ['Core', base];
    if (/^package(-lock)?\.json$/.test(file)) return ['Dependencies', 'packages'];
    if (/\.md$/i.test(file) || file.startsWith('docs/')) return ['Docs', base];
    if (/^(assets|media|public|images?)\//.test(file)) return ['Assets', base];
    return ['Other', base];
}

function summarizeChanges({ commits = [], files = [], recent = false }) {
    const rows = [];
    const commitCount = commits.length;
    const fileCount = files.length;

    rows.push(recent
        ? `Recent  : last ${commitCount} commit${commitCount === 1 ? '' : 's'}`
        : `Updates : ${commitCount} commit${commitCount === 1 ? '' : 's'}${fileCount ? `, ${fileCount} file${fileCount === 1 ? '' : 's'}` : ''}`);

    // Where the changes are
    const areas = new Map();
    let removed = 0;
    for (const f of files) {
        if (f.status === 'removed') { removed++; continue; }
        const [area, name] = areaOf(f.filename);
        if (!areas.has(area)) areas.set(area, new Set());
        areas.get(area).add(name);
    }
    for (const [area, names] of areas) {
        const list = [...names];
        const shown = list.slice(0, 5).join(', ');
        rows.push(`• ${area}: ${shown}${list.length > 5 ? `, +${list.length - 5} more` : ''}`);
    }
    if (removed) rows.push(`• Removed: ${removed} file${removed === 1 ? '' : 's'}`);

    // What the author wrote (newest first, duplicates and filler dropped)
    const seen = new Set();
    const notes = [];
    for (const c of [...commits].reverse()) {
        if ((c.parents || []).length > 1) continue;
        const msg = String(c.commit?.message || '').split('\n')[0].trim();
        if (!msg || GENERIC_MSG.test(msg)) continue;
        const key = msg.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        notes.push(msg.length > 60 ? `${msg.slice(0, 57)}...` : msg);
    }
    notes.slice(0, 5).forEach((n) => rows.push(`• ${n}`));
    if (notes.length > 5) rows.push(`• +${notes.length - 5} more changes`);

    return { rows, commitCount, fileCount };
}

// fromSha = the version installed now (may be unknown on a bot that never updated)
async function getChanges(fromSha, latest) {
    if (fromSha && fromSha !== latest.sha) {
        try {
            const cmp = await gh(`/repos/${REPO}/compare/${fromSha}...${latest.sha}?per_page=100`);
            const out = summarizeChanges({ commits: cmp.commits || [], files: cmp.files || [] });
            // status 'behind'/'identical' or ahead_by 0 means the installed
            // version is NOT older than latest — no update available.
            out.behind = (cmp.status === 'behind' || cmp.status === 'identical')
                ? 0
                : (cmp.ahead_by || 0);
            out.status = cmp.status;
            return out;
        } catch (err) {
            console.warn('[UPDATE] compare failed, using recent commits:', err?.response?.status || err?.message || err);
        }
    }
    try {
        const list = await gh(`/repos/${REPO}/commits?sha=${encodeURIComponent(latest.branch)}&per_page=8`);
        const out = summarizeChanges({ commits: list, recent: true });
        out.behind = null;
        return out;
    } catch (_) {
        return null;
    }
}

// ---------------------------------------------------------------------------
// Progress bar (one message, edited in place)
// ---------------------------------------------------------------------------
function progressCard(percent, stage) {
    const filled = Math.round(percent / 10);
    return formatCard('UPDATING', [
        `[${'█'.repeat(filled)}${'░'.repeat(10 - filled)}] ${percent}%`,
        String(stage || '')
    ]);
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

    // Work out what changed before the installed version is overwritten.
    const changes = latest.changes || await getChanges(readState().sha, latest).catch(() => null);

    const zipUrl = latest.apiFallback
        ? `https://codeload.github.com/${REPO}/zip/refs/heads/${latest.branch}`
        : `https://api.github.com/repos/${REPO}/zipball/${latest.sha}`;
    let res;
    try {
        res = await axios.get(zipUrl, {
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
    } catch (err) {
        if (latest.apiFallback) throw err;
        // API zipball failed (rate limit etc.) — retry via codeload.
        res = await axios.get(`https://codeload.github.com/${REPO}/zip/refs/heads/${latest.branch}`, {
            headers: { 'User-Agent': 'TRESFOR-XD-updater' },
            responseType: 'arraybuffer',
            timeout: 120000,
            maxContentLength: MAX_ZIP_BYTES,
            maxBodyLength: MAX_ZIP_BYTES
        });
    }

    const zipBuffer = Buffer.from(res.data);
    const entries = readZipEntries(zipBuffer);
    if (!entries.length) throw new Error('downloaded archive is empty');
    await progress(60, 'Applying files & preserving config...', true);

    // GitHub wraps everything in one folder like "TresforWrld-TRESFOR-XD-abc1234/"
    const first = entries.find((e) => e.name.includes('/'));
    if (!first) throw new Error('unexpected archive layout');
    const prefix = first.name.split('/')[0] + '/';
    let added = 0;     // files that did not exist before
    let modified = 0;  // files whose content really changed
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
        let existing = null;
        try { existing = fs.readFileSync(target); } catch (_) {}

        // Identical file: leave it alone and do not count it as updated.
        if (existing && existing.equals(data)) continue;

        if (rel === 'package.json') pkgChanged = true;

        try {
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, data);
        } catch (writeErr) {
            console.warn('[UPDATE] skipped file:', rel, writeErr?.message || writeErr);
            continue;
        }
        if (existing) modified++; else added++;
        await progress(60 + (done / entries.length) * 30, 'Applying files & preserving config...');
    }
    const written = added + modified;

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
        notify: { jid: notifyJid, message: latest.message, written, added, npmNote, changes: changes?.rows || [] }
    });
    return { written, added, modified, zipBytes: zipBuffer.length, npmNote };
}

function restartSoon() {
    // Exit code 100 tells lib/launcher.js to start the bot again.
    setTimeout(() => process.exit(100), 2500);
}

// True while a finished update is waiting to be announced. index.js uses this
// to skip the normal "connected" message on a restart caused by an update.
function hasPendingUpdateNotice() {
    return Boolean(readState().notify?.jid);
}

// Call when the connection opens: announces an update that was just installed.
async function sendUpdateNotice(sock) {
    const { notify, ...state } = readState();
    if (!notify?.jid) return;

    const changeRows = Array.isArray(notify.changes) && notify.changes.length
        ? notify.changes
        : [`Change  : ${notify.message}`];
    const filesRow = notify.written === 0
        ? 'Files   : none changed (already up to date)'
        : `Files   : ${notify.written} updated${notify.added ? ` (${notify.added} new)` : ''}`;

    await sock.sendMessage(notify.jid, {
        text: formatCard('✅ 𝐔𝐏𝐃𝐀𝐓𝐄 𝐂𝐎𝐌𝐏𝐋𝐄𝐓𝐄', [
            `Version : ${String(state.sha || '').slice(0, 7)}`,
            filesRow,
            `npm     : ${notify.npmNote}`,
            '',
            ...changeRows,
            '',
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

        const changes = await getChanges(state.sha, latest);
        if (state.sha && changes && !changes.behind) {
            await sock.sendMessage(chatId, {
                text: formatCard('✅ 𝐔𝐏 𝐓𝐎 𝐃𝐀𝐓𝐄', [
                    `Version : ${state.sha.slice(0, 7)}`,
                    'You are on the newest version.'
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
                state.sha ? `Current : ${state.sha.slice(0, 7)}` : 'Current : not tracked yet',
                '',
                ...(changes ? ['What changed:', ...changes.rows, ''] : [`Change  : ${latest.message}`, '']),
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

        if (state.sha === latest.sha && !String(state.sha).startsWith('branch-')) {
            await sock.sendMessage(chatId, { text: formatCard('✅ 𝐔𝐏 𝐓𝐎 𝐃𝐀𝐓𝐄', [`Version : ${latest.short}`], { includeFooterEmoji: false }) }, { quoted: message });
            return;
        }

        const status = await sock.sendMessage(chatId, { text: progressCard(0, 'Starting update...') }, { quoted: message });
        const progress = createProgress(sock, chatId, status?.key);

        const result = await performUpdate(latest, chatId, progress);

        await progress(100, `Done: ${result.written} file${result.written === 1 ? '' : 's'} changed. Restarting bot...`, true);
        restartSoon();
    } catch (err) {
        console.error('[UPDATE] install failed:', err?.response?.status || '', err?.stack || err?.message || err);
        const reason = err?.response?.status === 403 || err?.response?.status === 429
            ? 'GitHub rate limit on this host. Wait a few minutes and send *.update* again.'
            : `Reason: ${String(err?.message || err).slice(0, 120)}`;
        await sock.sendMessage(chatId, { text: formatError('❌ 𝐔𝐏𝐃𝐀𝐓𝐄 𝐅𝐀𝐈𝐋𝐄𝐃', `Update failed. Nothing was restarted. ${reason}`) }, { quoted: message });
    } finally {
        busy = false;
    }
}

// ---------------------------------------------------------------------------
// Background check. Called once from index.js after the bot connects:
//   startAutoUpdate(sock, ownerJid)
// Tells the owner when the bot is out of date (once per new version, even
// across restarts), or installs the update if AUTO_UPDATE=true.
// ---------------------------------------------------------------------------
let autoStarted = false;
let currentSock = null;

function startAutoUpdate(sock, ownerJid, everyHours = 6) {
    currentSock = sock; // keep the newest socket after reconnects
    if (autoStarted) return;
    autoStarted = true;

    const tick = async () => {
        if (busy) return;
        try {
            const latest = await getLatest();
            const state = readState();
            if (state.sha === latest.sha) return;
            // Installed version is newer than (or same age as) latest:
            // never warn about a "new" update that is actually older.
            if (state.date && latest.iso && latest.iso <= state.date) return;
            const preChanges = state.sha ? await getChanges(state.sha, latest) : null;
            if (state.sha && preChanges && !preChanges.behind) return;

            if (String(process.env.AUTO_UPDATE).toLowerCase() === 'true') {
                busy = true;
                try {
                    await performUpdate(latest, ownerJid);
                    restartSoon();
                } finally { busy = false; }
                return;
            }

            if (state.notifiedSha === latest.sha) return; // already warned about this version

            const changes = preChanges || await getChanges(state.sha, latest);
            const { date, time } = fmtDateTime(latest.iso);
            const behind = changes?.behind;
            await currentSock.sendMessage(ownerJid, {
                text: formatCard('⚠️ 𝐁𝐎𝐓 𝐎𝐔𝐓 𝐎𝐅 𝐃𝐀𝐓𝐄', [
                    state.sha
                        ? `Your version : ${state.sha.slice(0, 7)}`
                        : 'Your version : not tracked yet',
                    `Latest       : ${latest.short} (${date} ${time})`,
                    behind ? `Behind       : ${behind} update${behind === 1 ? '' : 's'}` : 'Behind       : a newer version is out',
                    `Size         : ~${fmtSize(latest.repoBytes)}`,
                    '',
                    ...(changes ? ['What changed:', ...changes.rows, ''] : [`Change : ${latest.message}`, '']),
                    'Send *.update* to install it.'
                ], { includeFooterEmoji: false })
            });
            patchState({ notifiedSha: latest.sha }); // only after it was sent
        } catch (err) {
            console.error('[UPDATE] background check failed:', err?.message || err);
        }
    };

    setTimeout(tick, 60 * 1000);
    setInterval(tick, everyHours * 60 * 60 * 1000);
}

module.exports = {
    checkUpdateCommand, updateCommand, startAutoUpdate, sendUpdateNotice, hasPendingUpdateNotice,
    // exported for testing
    summarizeChanges
};
