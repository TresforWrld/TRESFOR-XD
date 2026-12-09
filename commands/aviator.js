/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/aviator.js
 * Description : Aviator-style multiplier climb and cash-out game integrated
 *               with the TRESFOR-XD virtual wallet.
 * ============================================================================ */

const fs = require('fs');
const path = require('path');
const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

const DB_FILE = path.join(__dirname, '../data/waifu_economy.json');
const STARTER_BALANCE = 300;

function loadDb() {
    try {
        if (!fs.existsSync(DB_FILE)) return { users: {} };
        const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
        return { users: parsed?.users || {} };
    } catch (_) {
        return { users: {} };
    }
}

function saveDb(db) {
    try {
        const dir = path.dirname(DB_FILE);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
    } catch (err) {
        console.error('[AVIATOR] Failed saving wallet:', err?.message || err);
    }
}

function ensureUser(db, jid) {
    const key = String(jid || 'unknown');
    if (!db.users[key]) {
        db.users[key] = { balance: STARTER_BALANCE, lastDaily: 0, harem: [] };
    }
    if (typeof db.users[key].balance !== 'number') db.users[key].balance = STARTER_BALANCE;
    return db.users[key];
}

function generateCrashPoint() {
    const r = Math.random();
    if (r < 0.14) return 1.0; // instant takeoff stall
    const raw = Number((0.99 / Math.max(0.08, 1 - r * 0.92)).toFixed(2));
    return Math.min(Math.max(1.05, raw), 12.5);
}

function getSenderJid(message) {
    return (
        message?.key?.participant ||
        message?.key?.participantPn ||
        message?.participant ||
        message?.key?.remoteJid ||
        ''
    );
}

async function aviatorCommand(sock, chatId, message, args = []) {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const prefix = settings?.prefix || '.';
    const senderJid = getSenderJid(message);
    const tag = senderJid ? `@${senderJid.split('@')[0]}` : 'Pilot';

    const stake = Number(args?.[0]);
    const targetMult = Number(args?.[1]);

    if (!stake || stake < 10 || !targetMult || targetMult < 1.1 || targetMult > 10) {
        await sock.sendMessage(
            chatId,
            {
                text: `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ✈️ 𝐀𝐕𝐈𝐀𝐓𝐎𝐑 𝐂𝐋𝐈𝐌𝐁
┗━━━━━━━━━━━━━❥❥❥

✩ Usage  : *${prefix}aviator <stake>=10> <cashout_mult 1.1–10>*
✩ Exampl : *${prefix}aviator 50 2.2*
✩ Time   : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim()
            },
            { quoted: message }
        );
        return;
    }

    const db = loadDb();
    const user = ensureUser(db, senderJid);

    if (user.balance < stake) {
        await sock.sendMessage(
            chatId,
            {
                text: `❌ Insufficient balance! Your wallet has *¥${user.balance}* (needed *¥${stake}*).`
            },
            { quoted: message }
        );
        return;
    }

    user.balance -= stake;
    const crashAt = generateCrashPoint();
    const cashedOut = crashAt >= targetMult;

    let payout = 0;
    if (cashedOut) {
        payout = Math.round(stake * targetMult);
        user.balance += payout;
    }
    saveDb(db);

    const flightBar = cashedOut
        ? `🛫 1.00x ──▶ 📈 ${targetMult.toFixed(2)}x 💰 [CASHED OUT!] ──▶ 💥 ${crashAt.toFixed(2)}x`
        : `🛫 1.00x ──▶ 💥 CRASHED AT ${crashAt.toFixed(2)}x (Target: ${targetMult.toFixed(2)}x)`;

    const resultText = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ✈️ 𝐀𝐕𝐈𝐀𝐓𝐎𝐑 𝐑𝐄𝐒𝐔𝐋𝐓
┗━━━━━━━━━━━━━❥❥❥

✩ Pilot   : ${tag}
✩ Flight  : ${flightBar}
✩ Stake   : ¥${stake}
✩ Crash   : ${crashAt.toFixed(2)}x
✩ Outcome : ${cashedOut ? `✅ Won +¥${payout}` : `💥 Lost -¥${stake}`}
✩ Wallet  : ¥${user.balance}
✩ Time    : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim();

    await sock.sendMessage(
        chatId,
        { text: resultText, mentions: senderJid ? [senderJid] : [] },
        { quoted: message }
    );
}

module.exports = aviatorCommand;
