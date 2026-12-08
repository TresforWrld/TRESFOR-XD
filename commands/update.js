const { exec } = require('child_process');
const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const isOwnerOrSudo = require('../lib/isOwner');

function formatUpdateBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function buildAsciiProgress(percent, width = 10) {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    const filled = Math.round((clamped / 100) * width);
    const empty = Math.max(0, width - filled);
    return `[${'█'.repeat(filled)}${'░'.repeat(empty)}] ${clamped}%`;
}

async function sendProgressBanner(sock, chatId, message, percent, stageLabel, extraLines = []) {
    const bar = buildAsciiProgress(percent);
    await sock.sendMessage(chatId, {
        text: formatUpdateBanner([
            '🔄 𝐔𝐩𝐝𝐚𝐭𝐢𝐧𝐠 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃...',
            `📊 ${bar}`,
            `⚙️ ${stageLabel}`,
            ...extraLines
        ])
    }, { quoted: message });
}

function run(cmd) {
    return new Promise((resolve, reject) => {
        exec(cmd, { windowsHide: true }, (err, stdout, stderr) => {
            if (err) return reject(new Error((stderr || stdout || err.message || '').toString()));
            resolve((stdout || '').toString());
        });
    });
}

async function hasGitRepo() {
    const gitDir = path.join(process.cwd(), '.git');
    if (!fs.existsSync(gitDir)) return false;
    try {
        await run('git --version');
        return true;
    } catch {
        return false;
    }
}

async function updateViaGit() {
    const oldRev = (await run('git rev-parse HEAD').catch(() => 'unknown')).trim();
    await run('git fetch --all --prune');
    const newRev = (await run('git rev-parse origin/main')).trim();
    const alreadyUpToDate = oldRev === newRev;
    const commits = alreadyUpToDate
        ? ''
        : await run(`git log --pretty=format:"%h %s (%an)" ${oldRev}..${newRev}`).catch(() => '');
    const files = alreadyUpToDate
        ? ''
        : await run(`git diff --name-status ${oldRev} ${newRev}`).catch(() => '');
    await run(`git reset --hard ${newRev}`);
    await run('git clean -fd');
    return { oldRev, newRev, alreadyUpToDate, commits, files };
}

function downloadFile(url, dest, visited = new Set()) {
    return new Promise((resolve, reject) => {
        try {
            if (visited.has(url) || visited.size > 5) {
                return reject(new Error('Too many redirects'));
            }
            visited.add(url);

            const useHttps = url.startsWith('https://');
            const client = useHttps ? require('https') : require('http');
            const req = client.get(url, {
                headers: {
                    'User-Agent': 'TRESFOR-XD-Updater/1.0',
                    'Accept': '*/*'
                }
            }, (res) => {
                if ([301, 302, 303, 307, 308].includes(res.statusCode)) {
                    const location = res.headers.location;
                    if (!location) return reject(new Error(`HTTP ${res.statusCode} without Location`));
                    const nextUrl = new URL(location, url).toString();
                    res.resume();
                    return downloadFile(nextUrl, dest, visited).then(resolve).catch(reject);
                }

                if (res.statusCode !== 200) {
                    return reject(new Error(`HTTP ${res.statusCode}`));
                }

                const file = fs.createWriteStream(dest);
                res.pipe(file);
                file.on('finish', () => file.close(resolve));
                file.on('error', (err) => {
                    try { file.close(() => {}); } catch {}
                    fs.unlink(dest, () => reject(err));
                });
            });

            req.on('error', (err) => {
                fs.unlink(dest, () => reject(err));
            });
        } catch (e) {
            reject(e);
        }
    });
}

async function extractZip(zipPath, outDir) {
    if (process.platform === 'win32') {
        const cmd = `powershell -NoProfile -Command "Expand-Archive -Path '${zipPath}' -DestinationPath '${outDir.replace(/\\/g, '/')}' -Force"`;
        await run(cmd);
        return;
    }

    try {
        await run('command -v unzip');
        await run(`unzip -o '${zipPath}' -d '${outDir}'`);
        return;
    } catch {}

    try {
        await run('command -v 7z');
        await run(`7z x -y '${zipPath}' -o'${outDir}'`);
        return;
    } catch {}

    try {
        await run('busybox unzip -h');
        await run(`busybox unzip -o '${zipPath}' -d '${outDir}'`);
        return;
    } catch {}

    throw new Error('No system unzip tool found (unzip/7z/busybox). Git mode is recommended on this panel.');
}

function copyRecursive(src, dest, ignore = [], relative = '', outList = []) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
        if (ignore.includes(entry)) continue;
        const s = path.join(src, entry);
        const d = path.join(dest, entry);
        const stat = fs.lstatSync(s);
        if (stat.isDirectory()) {
            copyRecursive(s, d, ignore, path.join(relative, entry), outList);
        } else {
            fs.copyFileSync(s, d);
            if (outList) outList.push(path.join(relative, entry).replace(/\\/g, '/'));
        }
    }
}

async function updateViaZip(zipOverride, sock, chatId, message) {
    const zipUrl = (
        zipOverride ||
        settings?.updateZipUrl ||
        process.env.UPDATE_ZIP_URL ||
        'https://github.com/TresforWrld/TRESFOR-XD/archive/refs/heads/main.zip'
    ).trim();

    if (!zipUrl) {
        throw new Error('No ZIP URL configured. Set settings.updateZipUrl or UPDATE_ZIP_URL env.');
    }

    const tmpDir = path.join(process.cwd(), 'tmp');
    if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

    const zipPath = path.join(tmpDir, 'update.zip');
    const extractTo = path.join(tmpDir, 'update_extract');

    try {
        await sendProgressBanner(sock, chatId, message, 25, 'Downloading update archive...');
        await downloadFile(zipUrl, zipPath);

        await sendProgressBanner(sock, chatId, message, 55, 'Extracting archive files...');
        if (fs.existsSync(extractTo)) fs.rmSync(extractTo, { recursive: true, force: true });
        await extractZip(zipPath, extractTo);

        await sendProgressBanner(sock, chatId, message, 80, 'Applying files & preserving config...');
        const [root] = fs.readdirSync(extractTo).map((n) => path.join(extractTo, n));
        const srcRoot = root && fs.existsSync(root) && fs.lstatSync(root).isDirectory() ? root : extractTo;

        const ignore = ['node_modules', '.git', 'session', 'tmp', 'temp', 'data', 'baileys_store.json'];
        const copied = [];

        let preservedOwner = null;
        let preservedBotOwner = null;
        try {
            const currentSettings = require('../settings');
            preservedOwner = currentSettings && currentSettings.ownerNumber ? String(currentSettings.ownerNumber) : null;
            preservedBotOwner = currentSettings && currentSettings.botOwner ? String(currentSettings.botOwner) : null;
        } catch {}

        copyRecursive(srcRoot, process.cwd(), ignore, '', copied);

        if (preservedOwner) {
            try {
                const settingsPath = path.join(process.cwd(), 'settings.js');
                if (fs.existsSync(settingsPath)) {
                    let text = fs.readFileSync(settingsPath, 'utf8');
                    text = text.replace(/ownerNumber:\s*'[^']*'/, `ownerNumber: '${preservedOwner}'`);
                    if (preservedBotOwner) {
                        text = text.replace(/botOwner:\s*'[^']*'/, `botOwner: '${preservedBotOwner}'`);
                    }
                    fs.writeFileSync(settingsPath, text);
                }
            } catch {}
        }

        return { copiedFiles: copied };
    } finally {
        try { fs.rmSync(extractTo, { recursive: true, force: true }); } catch {}
        try { fs.unlinkSync(zipPath); } catch {}
    }
}

async function restartProcess(sock, chatId, message) {
    try {
        await sock.sendMessage(chatId, {
            text: formatUpdateBanner([
                '✅ 𝐔𝐩𝐝𝐚𝐭𝐞 𝐂𝐨𝐦𝐩𝐥𝐞𝐭𝐞!',
                `📊 ${buildAsciiProgress(100)}`,
                '𝐑𝐞𝐬𝐭𝐚𝐫𝐭𝐢𝐧𝐠 𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃...'
            ])
        }, { quoted: message });
    } catch {}

    try {
        await run('pm2 restart all');
        return;
    } catch {}

    setTimeout(() => {
        process.exit(0);
    }, 500);
}

async function updateCommand(sock, chatId, message, zipOverride) {
    const senderId = message?.key?.participant || message?.key?.remoteJid;
    const isOwner = await isOwnerOrSudo(senderId, sock, chatId);

    if (!message?.key?.fromMe && !isOwner) {
        await sock.sendMessage(chatId, {
            text: formatUpdateBanner([
                '❌ 𝐀𝐜𝐜𝐞𝐬𝐬 𝐃𝐞𝐧𝐢𝐞𝐝',
                '𝐎𝐧𝐥𝐲 𝐭𝐡𝐞 𝐛𝐨𝐭 𝐨𝐰𝐧𝐞𝐫 𝐨𝐫 𝐬𝐮𝐝𝐨 𝐜𝐚𝐧 𝐮𝐬𝐞 *.𝐮𝐩𝐝𝐚𝐭𝐞*.'
            ])
        }, { quoted: message });
        return;
    }

    try {
        await sendProgressBanner(sock, chatId, message, 10, 'Initializing updater...');

        if (await hasGitRepo()) {
            await sendProgressBanner(sock, chatId, message, 35, 'Fetching latest changes from Git...');
            const { oldRev, newRev, alreadyUpToDate, commits, files } = await updateViaGit();
            const shortOld = oldRev.slice(0, 7);
            const shortNew = newRev.slice(0, 7);
            const changedCount = files ? files.split(/\r?\n/).filter(Boolean).length : 0;

            console.log(`[UPDATE] Git ${shortOld} -> ${shortNew} (upToDate=${alreadyUpToDate})`);
            if (commits) console.log('[UPDATE] Commits:\n' + commits);

            await sendProgressBanner(sock, chatId, message, 75, 'Installing dependencies (npm install)...');
            await run('npm install --no-audit --no-fund');

            await sock.sendMessage(chatId, {
                text: formatUpdateBanner([
                    alreadyUpToDate ? '✅ 𝐀𝐥𝐫𝐞𝐚𝐝𝐲 𝐔𝐩 𝐓𝐨 𝐃𝐚𝐭𝐞' : '✅ 𝐆𝐢𝐭 𝐔𝐩𝐝𝐚𝐭𝐞 𝐀𝐩𝐩𝐥𝐢𝐞𝐝',
                    `📊 ${buildAsciiProgress(100)}`,
                    `📌 𝐑𝐞𝐯   : ${shortNew}`,
                    `📁 𝐅𝐢𝐥𝐞𝐬 : ${changedCount} 𝐜𝐡𝐚𝐧𝐠𝐞𝐝`,
                    '♻️ 𝐑𝐞𝐬𝐭𝐚𝐫𝐭𝐢𝐧𝐠...'
                ])
            }, { quoted: message });
        } else {
            const { copiedFiles } = await updateViaZip(zipOverride, sock, chatId, message);
            console.log(`[UPDATE] ZIP copied ${copiedFiles.length} files`);

            await sock.sendMessage(chatId, {
                text: formatUpdateBanner([
                    '✅ 𝐙𝐈𝐏 𝐔𝐩𝐝𝐚𝐭𝐞 𝐀𝐩𝐩𝐥𝐢𝐞𝐝',
                    `📊 ${buildAsciiProgress(100)}`,
                    `📁 𝐅𝐢𝐥𝐞𝐬 : ${copiedFiles.length} 𝐮𝐩𝐝𝐚𝐭𝐞𝐝`,
                    '♻️ 𝐑𝐞𝐬𝐭𝐚𝐫𝐭𝐢𝐧𝐠...'
                ])
            }, { quoted: message });
        }

        await restartProcess(sock, chatId, message);
    } catch (err) {
        console.error('[UPDATE] Update failed:', err?.message || err);
        await sock.sendMessage(chatId, {
            text: formatUpdateBanner([
                '❌ 𝐔𝐩𝐝𝐚𝐭𝐞 𝐅𝐚𝐢𝐥𝐞𝐝!',
                `📊 ${buildAsciiProgress(0)}`,
                `𝐄𝐫𝐫𝐨𝐫 : ${String(err?.message || err).slice(0, 180)}`
            ])
        }, { quoted: message });
    }
}

module.exports = updateCommand;
