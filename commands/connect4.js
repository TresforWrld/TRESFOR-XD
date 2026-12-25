/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/connect4.js
 * Description : Graphical 7x6 Connect Four game with emoji grid rendering,
 *               solo vs bot or 2-player group play, and column drop input.
 * ============================================================================ */

const settings = require('../settings');
const { formatCatTime } = require('../lib/time');

const ROWS = 6;
const COLS = 7;
const EMPTY = '⚪';
const P1 = '🔴';
const P2 = '🟡';

const activeGames = new Map(); // chatId -> game state

function createEmptyBoard() {
    return Array.from({ length: ROWS }, () => Array(COLS).fill(EMPTY));
}

function renderBoard(board) {
    const header = '1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣';
    const rows = board.map((r) => r.join('')).join('\n');
    return `${header}\n${rows}`;
}

function dropDisc(board, colIndex, disc) {
    for (let r = ROWS - 1; r >= 0; r--) {
        if (board[r][colIndex] === EMPTY) {
            board[r][colIndex] = disc;
            return r;
        }
    }
    return -1;
}

function checkWinner(board, disc) {
    const dirs = [
        [0, 1],
        [1, 0],
        [1, 1],
        [1, -1]
    ];
    for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
            if (board[r][c] !== disc) continue;
            for (const [dr, dc] of dirs) {
                let count = 1;
                for (let step = 1; step < 4; step++) {
                    const nr = r + dr * step;
                    const nc = c + dc * step;
                    if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS || board[nr][nc] !== disc) break;
                    count++;
                }
                if (count >= 4) return true;
            }
        }
    }
    return false;
}

function isBoardFull(board) {
    return board[0].every((cell) => cell !== EMPTY);
}

function pickBotColumn(board) {
    const validCols = [];
    for (let c = 0; c < COLS; c++) {
        if (board[0][c] === EMPTY) validCols.push(c);
    }
    if (!validCols.length) return -1;

    // 1. Win if possible
    for (const c of validCols) {
        const copy = board.map((r) => [...r]);
        dropDisc(copy, c, P2);
        if (checkWinner(copy, P2)) return c;
    }
    // 2. Block player win if possible
    for (const c of validCols) {
        const copy = board.map((r) => [...r]);
        dropDisc(copy, c, P1);
        if (checkWinner(copy, P1)) return c;
    }
    // 3. Prefer center column
    if (validCols.includes(3)) return 3;
    return validCols[Math.floor(Math.random() * validCols.length)];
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

async function connect4Command(sock, chatId, message, args = []) {
    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const prefix = settings?.prefix || '.';
    const senderJid = getSenderJid(message);
    const mentioned = message?.message?.extendedTextMessage?.contextInfo?.mentionedJid || [];
    const opponentJid = mentioned[0] || 'BOT';

    // Allow `.c4 <1-7>` to drop directly into an existing game
    const firstArgNum = Number(args?.[0]);
    if (activeGames.has(chatId) && Number.isInteger(firstArgNum) && firstArgNum >= 1 && firstArgNum <= 7) {
        return handleConnect4Drop(sock, chatId, senderJid, firstArgNum, message);
    }

    const board = createEmptyBoard();
    activeGames.set(chatId, {
        board,
        p1: senderJid,
        p2: opponentJid,
        isBotOpponent: opponentJid === 'BOT',
        turn: senderJid
    });

    const p1Tag = senderJid ? `@${senderJid.split('@')[0]}` : 'Player 1';
    const p2Tag = opponentJid === 'BOT' ? `🤖 ${brand}` : `@${opponentJid.split('@')[0]}`;

    const text = `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🔴 𝐂𝐎𝐍𝐍𝐄𝐂𝐓 𝐅𝐎𝐔𝐑 🟡
┗━━━━━━━━━━━━━❥❥❥

${renderBoard(board)}

✩ ${P1} P1 : ${p1Tag}
✩ ${P2} P2 : ${p2Tag}
✩ Turn  : ${p1Tag}
✩ Move  : Reply *c1*–*c7* or *${prefix}c4 <1-7>*
✩ Time  : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim();

    const mentions = [senderJid, opponentJid !== 'BOT' ? opponentJid : null].filter(Boolean);
    await sock.sendMessage(chatId, { text, mentions }, { quoted: message });
}

async function handleConnect4Drop(sock, chatId, senderJid, colNumber, message) {
    const game = activeGames.get(chatId);
    if (!game) return false;

    const colIndex = colNumber - 1;
    if (colIndex < 0 || colIndex >= COLS) return false;

    if (game.isBotOpponent && senderJid !== game.p1) {
        return false; // bystanders cannot play the solo game
    }
    if (!game.isBotOpponent && game.turn !== senderJid) {
        await sock.sendMessage(chatId, { text: '⏳ It is not your turn in Connect Four!' }, { quoted: message });
        return true;
    }

    const isP1 = senderJid === game.p1;
    const disc = isP1 ? P1 : P2;
    const placedRow = dropDisc(game.board, colIndex, disc);

    if (placedRow === -1) {
        await sock.sendMessage(chatId, { text: `⚠️ Column ${colNumber} is full! Pick another column (1-7).` }, { quoted: message });
        return true;
    }

    const brand = settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
    const p1Tag = game.p1 ? `@${game.p1.split('@')[0]}` : 'Player 1';
    const p2Tag = game.isBotOpponent ? `🤖 ${brand}` : `@${game.p2.split('@')[0]}`;

    if (checkWinner(game.board, disc)) {
        activeGames.delete(chatId);
        const winnerTag = isP1 ? p1Tag : p2Tag;
        await sock.sendMessage(
            chatId,
            {
                text: `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🏆 𝐂𝐎𝐍𝐍𝐄𝐂𝐓 𝐅𝐎𝐔𝐑 𝐖𝐈𝐍
┗━━━━━━━━━━━━━❥❥❥

${renderBoard(game.board)}

✩ Winner : ${disc} ${winnerTag}
✩ Time   : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim(),
                mentions: [game.p1, !game.isBotOpponent ? game.p2 : null].filter(Boolean)
            },
            { quoted: message }
        );
        return true;
    }

    if (isBoardFull(game.board)) {
        activeGames.delete(chatId);
        await sock.sendMessage(
            chatId,
            {
                text: `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🤝 𝐂𝐎𝐍𝐍𝐄𝐂𝐓 𝐅𝐎𝐔𝐑 𝐃𝐑𝐀𝐖
┗━━━━━━━━━━━━━❥❥❥

${renderBoard(game.board)}

✩ Result : Board full — Draw!
✩ Time   : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim()
            },
            { quoted: message }
        );
        return true;
    }

    // Bot reply move if playing solo
    if (game.isBotOpponent) {
        const botCol = pickBotColumn(game.board);
        if (botCol !== -1) {
            dropDisc(game.board, botCol, P2);
            if (checkWinner(game.board, P2)) {
                activeGames.delete(chatId);
                await sock.sendMessage(
                    chatId,
                    {
                        text: `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🤖 𝐁𝐎𝐓 𝐖𝐈𝐍𝐒 𝐂𝐎𝐍𝐍𝐄𝐂𝐓 𝐅𝐎𝐔𝐑
┗━━━━━━━━━━━━━❥❥❥

${renderBoard(game.board)}

✩ Bot dropped in Column ${botCol + 1}
✩ Time : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim(),
                        mentions: [game.p1].filter(Boolean)
                    },
                    { quoted: message }
                );
                return true;
            }
        }
        game.turn = game.p1;
    } else {
        game.turn = isP1 ? game.p2 : game.p1;
    }

    const nextTag = game.turn === game.p1 ? p1Tag : p2Tag;
    await sock.sendMessage(
        chatId,
        {
            text: `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🔴 𝐂𝐎𝐍𝐍𝐄𝐂𝐓 𝐅𝐎𝐔𝐑 🟡
┗━━━━━━━━━━━━━❥❥❥

${renderBoard(game.board)}

✩ Last Drop : Column ${colNumber}
✩ Next Turn : ${nextTag}
✩ Reply *c1*–*c7* to drop
✩ Time      : ${formatCatTime()}

Brought to you by ANICADE Tech
`.trim(),
            mentions: [game.p1, !game.isBotOpponent ? game.p2 : null].filter(Boolean)
        },
        { quoted: message }
    );

    return true;
}

module.exports = { connect4Command, handleConnect4Drop };
