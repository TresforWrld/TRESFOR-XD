const TicTacToe = require('../lib/tictactoe');
const { sendOptionMenu } = require('../lib/downloadOptions');

const SQUARE_NAMES = ['Top-left', 'Top-middle', 'Top-right', 'Middle-left', 'Center', 'Middle-right', 'Bottom-left', 'Bottom-middle', 'Bottom-right'];
const NUM_EMOJI = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣'];
const tttScores = new Map(); // chatId -> {x, o, draws}

function prettyBoard(game, winLine = null) {
    const cell = (v, i) => {
        if (winLine && winLine.includes(i)) return v === 'X' ? '🟥' : '🟦';
        if (v === 'X') return '❎';
        if (v === 'O') return '⭕';
        return NUM_EMOJI[i];
    };
    const b = game.render().map(cell);
    return [
        `${b[0]} ┃ ${b[1]} ┃ ${b[2]}`,
        '━━╋━━╋━━',
        `${b[3]} ┃ ${b[4]} ┃ ${b[5]}`,
        '━━╋━━╋━━',
        `${b[6]} ┃ ${b[7]} ┃ ${b[8]}`
    ];
}

function winningLine(game) {
    const board = game.render();
    const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    return lines.find((l) => board[l[0]] === board[l[1]] && board[l[1]] === board[l[2]]
        && (board[l[0]] === 'X' || board[l[0]] === 'O')) || null;
}

function playerLabel(jid) {
    return jid === BOT_JID ? '🤖 TRESFOR-XD' : `@${String(jid || '').split('@')[0]}`;
}

async function sendBoardWithMoves(sock, chatId, room, headerLines) {
    const board = room.game.render();
    const empty = board.map((v, i) => (v === 'X' || v === 'O' ? null : i + 1)).filter(Boolean);
    const turnJid = room.game.currentTurn;
    const turnMark = turnJid === room.game.playerO ? '⭕' : '❎';
    const score = tttScores.get(chatId);
    const scoreLine = score
        ? `🏆 Score — ❎ ${score.x} · ⭕ ${score.o} · 🤝 ${score.draws}`
        : null;
    await sendOptionMenu(sock, chatId, {
        text: [
            ...headerLines,
            `❎ ${playerLabel(room.game.playerX)}`,
            `⭕ ${playerLabel(room.game.playerO)}`,
            ...(scoreLine ? [scoreLine] : []),
            '',
            ...prettyBoard(room.game),
            '',
            `🎲 Turn: ${playerLabel(turnJid)} ${turnMark}`,
            '👇 Tap a square to move:'
        ].join('\n'),
        options: [
            ...empty.map((n) => ({
                id: `ttt:${n}`,
                title: `${NUM_EMOJI[n - 1]} ${SQUARE_NAMES[n - 1]}`,
                description: `Place ${turnMark} on square ${n}`
            })),
            { id: 'ttt:quit', title: '🏳️ Surrender', description: 'Give up this game' }
        ],
        buttonText: '🎮 Tap your move',
        hideOptionsList: true
    });
}

async function sendFinalWithRematch(sock, chatId, room, finalStr) {
    await sendOptionMenu(sock, chatId, {
        text: finalStr,
        options: [
            { id: 'ttt:again', title: '🤖 Play vs Bot', description: 'Rematch against TRESFOR-XD' },
            { id: 'ttt:friend', title: '👥 Play a Friend', description: 'Open a PvP room' }
        ],
        buttonText: '🔁 Play again',
        hideOptionsList: true
    });
}

// Store games globally
const games = {};

function formatTicTacToeBanner(lines) {
    const body = lines.map((line) => `✩ ${line}`).join('\n');
    return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function renderBoardRows(game) {
    const symbols = {
        X: '❎',
        O: '⭕',
        '1': '1️⃣',
        '2': '2️⃣',
        '3': '3️⃣',
        '4': '4️⃣',
        '5': '5️⃣',
        '6': '6️⃣',
        '7': '7️⃣',
        '8': '8️⃣',
        '9': '9️⃣'
    };

    const arr = game.render().map((v) => symbols[v] || v);
    return [
        arr.slice(0, 3).join(''),
        arr.slice(3, 6).join(''),
        arr.slice(6).join('')
    ];
}

function buildFinalResultsMessage({ room, winnerJid, loserJid, isTie, isSurrender }) {
    const tag = (jid) => (jid === BOT_JID ? '🤖 TRESFOR-XD' : `@${String(jid || '').split('@')[0]}`);
    const [row1, , row2, , row3] = prettyBoard(room.game, winningLine(room.game));
    const totalTurns = Number(room.game.turns || 0);

    const outcomeLines = [];
    if (isSurrender) {
        outcomeLines.push(`🏳️ 𝐒𝐮𝐫𝐫𝐞𝐧𝐝𝐞𝐫 : ${tag(loserJid)} 𝐫𝐞𝐬𝐢𝐠𝐧𝐞𝐝`);
        outcomeLines.push(`🏆 𝐖𝐢𝐧𝐧𝐞𝐫    : ${tag(winnerJid)} (𝐛𝐲 𝐟𝐨𝐫𝐟𝐞𝐢𝐭)`);
    } else if (winnerJid) {
        const winnerSymbol = winnerJid === room.game.playerO ? '⭕' : '❎';
        outcomeLines.push(`🏆 𝐖𝐢𝐧𝐧𝐞𝐫    : ${tag(winnerJid)} (${winnerSymbol})`);
        if (loserJid) {
            outcomeLines.push(`⚔️ 𝐑𝐮𝐧𝐧𝐞𝐫-𝐔𝐩 : ${tag(loserJid)}`);
        }
    } else if (isTie) {
        outcomeLines.push('🤝 𝐑𝐞𝐬𝐮𝐥𝐭    : 𝐃𝐫𝐚𝐰 / 𝐓𝐢𝐞 𝐆𝐚𝐦𝐞');
        outcomeLines.push('👑 𝐒𝐭𝐚𝐭𝐮𝐬    : 𝐁𝐨𝐭𝐡 𝐩𝐥𝐚𝐲𝐞𝐫𝐬 𝐡𝐞𝐥𝐝 𝐬𝐭𝐞𝐚𝐝𝐲');
    }

    return formatTicTacToeBanner([
        '🏁 𝐓𝐈𝐂𝐓𝐀𝐂𝐓𝐎𝐄 — 𝐅𝐈𝐍𝐀𝐋 𝐑𝐄𝐒𝐔𝐋𝐓𝐒',
        ...outcomeLines,
        `🔢 𝐌𝐨𝐯𝐞𝐬     : ${totalTurns}/9`,
        `❎ 𝐏𝐥𝐚𝐲𝐞𝐫 𝐗 : ${tag(room.game.playerX)}`,
        `⭕ 𝐏𝐥𝐚𝐲𝐞𝐫 𝐎 : ${tag(room.game.playerO)}`,
        '𝐅𝐈𝐍𝐀𝐋 𝐁𝐎𝐀𝐑𝐃 :',
        row1,
        row2,
        row3,
        '𝐓𝐲𝐩𝐞 *.𝐭𝐭𝐭* 𝐭𝐨 𝐩𝐥𝐚𝐲 𝐚𝐠𝐚𝐢𝐧!'
    ]);
}

const BOT_JID = 'tresfor-bot@s.whatsapp.net';

function botBestMove(game) {
    const board = game.render();
    const empty = board.map((v, i) => (v === 'X' || v === 'O' ? null : i)).filter((v) => v !== null);
    const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    const wins = (mark) => lines.some((l) => l.every((i) => board[i] === mark));
    for (const i of empty) { board[i] = 'O'; if (wins('O')) return i; board[i] = String(i + 1); }
    for (const i of empty) { board[i] = 'X'; if (wins('X')) return i; board[i] = String(i + 1); }
    if (empty.includes(4)) return 4;
    const corners = empty.filter((i) => [0, 2, 6, 8].includes(i));
    if (corners.length) return corners[Math.floor(Math.random() * corners.length)];
    return empty[Math.floor(Math.random() * empty.length)];
}

async function tictactoeCommand(sock, chatId, senderId, text) {
    try {
        // Check if player is already in a game
        if (Object.values(games).find((room) =>
            room.id.startsWith('tictactoe') &&
            [room.game.playerX, room.game.playerO].includes(senderId)
        )) {
            await sock.sendMessage(chatId, {
                text: formatTicTacToeBanner([
                    '❌ 𝐘𝐨𝐮 𝐚𝐫𝐞 𝐬𝐭𝐢𝐥𝐥 𝐢𝐧 𝐚 𝐠𝐚𝐦𝐞.',
                    '𝐓𝐲𝐩𝐞 *𝐬𝐮𝐫𝐫𝐞𝐧𝐝𝐞𝐫* 𝐭𝐨 𝐪𝐮𝐢𝐭.'
                ])
            }, { quoted: undefined });
            return;
        }

        const vsBot = /^(bot|ai|computer)$/i.test(String(text || '').trim());
        if (vsBot) {
            const room = {
                id: 'tictactoe-' + (+new Date()),
                x: chatId,
                o: chatId,
                game: new TicTacToe(senderId, BOT_JID),
                state: 'PLAYING',
                bot: true
            };
            games[room.id] = room;
            await sendBoardWithMoves(sock, chatId, room, [
                '🎮 TicTacToe vs Bot!',
                'You are ❎, bot is ⭕'
            ]);
            return;
        }

        // Look for existing room (expire stale waiting rooms)
        for (const [id, r] of Object.entries(games)) {
            if (r.state === 'WAITING' && Date.now() - Number(id.split('-')[1] || 0) > 5 * 60 * 1000) {
                delete games[id];
            }
        }
        let room = Object.values(games).find((room) =>
            room.state === 'WAITING' &&
            (text ? room.name === text : true)
        );

        if (room) {
            // Join existing room
            room.o = chatId;
            room.game.playerO = senderId;
            room.state = 'PLAYING';

            await sendBoardWithMoves(sock, chatId, room, [
                '🎮 TicTacToe Game Started!',
                `❎ @${room.game.playerX.split('@')[0]} vs ⭕ @${room.game.playerO.split('@')[0]}`
            ]);
        } else {
            // Create new room
            room = {
                id: 'tictactoe-' + (+new Date()),
                x: chatId,
                o: '',
                game: new TicTacToe(senderId, 'o'),
                state: 'WAITING'
            };

            if (text) room.name = text;

            await sock.sendMessage(chatId, {
                text: formatTicTacToeBanner([
                    '⏳ Waiting for opponent',
                    `Join: type *.ttt ${text || ''}*`,
                    'Or play now: *.ttt bot*'
                ])
            });

            games[room.id] = room;
        }
    } catch (error) {
        console.error('Error in tictactoe command:', error);
        await sock.sendMessage(chatId, {
            text: formatTicTacToeBanner([
                '❌ 𝐄𝐫𝐫𝐨𝐫 𝐬𝐭𝐚𝐫𝐭𝐢𝐧𝐠 𝐠𝐚𝐦𝐞.',
                '𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧.'
            ])
        });
    }
}

async function handleTicTacToeMove(sock, chatId, senderId, text) {
    try {
        // Find player's game
        const room = Object.values(games).find((room) =>
            room.id.startsWith('tictactoe') &&
            [room.game.playerX, room.game.playerO].includes(senderId) &&
            room.state === 'PLAYING'
        );

        if (!room) return;

        const isSurrender = /^(surrender|give up)$/i.test(String(text || '').trim());

        if (!isSurrender && !/^[1-9]$/.test(String(text || '').trim())) return;

        // Allow surrender at any time, not just during player's turn
        if (senderId !== room.game.currentTurn && !isSurrender) {
            await sock.sendMessage(chatId, {
                text: formatTicTacToeBanner(['❌ 𝐍𝐨𝐭 𝐲𝐨𝐮𝐫 𝐭𝐮𝐫𝐧!'])
            });
            return;
        }

        const ok = isSurrender
            ? true
            : room.game.turn(
                senderId === room.game.playerO,
                parseInt(text, 10) - 1
            );

        if (!ok) {
            await sock.sendMessage(chatId, {
                text: formatTicTacToeBanner([
                    '❌ 𝐈𝐧𝐯𝐚𝐥𝐢𝐝 𝐦𝐨𝐯𝐞!',
                    '𝐓𝐡𝐚𝐭 𝐩𝐨𝐬𝐢𝐭𝐢𝐨𝐧 𝐢𝐬 𝐚𝐥𝐫𝐞𝐚𝐝𝐲 𝐭𝐚𝐤𝐞𝐧.'
                ])
            });
            return;
        }

        if (room.bot && !isSurrender && !room.game.winner && room.game.turns < 9 &&
            room.game.currentTurn === BOT_JID) {
            const move = botBestMove(room.game);
            if (move !== undefined && move !== null) room.game.turn(true, move);
        }

        const isTie = !isSurrender && !room.game.winner && room.game.turns === 9;
        let winner = room.game.winner || null;
        let loser = null;

        if (isSurrender) {
            loser = senderId;
            winner = senderId === room.game.playerX ? room.game.playerO : room.game.playerX;
        } else if (winner) {
            loser = winner === room.game.playerX ? room.game.playerO : room.game.playerX;
        }

        const isGameOver = Boolean(winner || isTie || isSurrender);

        if (isGameOver) {
            const finalStr = buildFinalResultsMessage({
                room,
                winnerJid: winner,
                loserJid: loser,
                isTie,
                isSurrender
            });

            const score = tttScores.get(room.x) || { x: 0, o: 0, draws: 0 };
            if (isTie) score.draws += 1;
            else if (winner === room.game.playerX) score.x += 1;
            else if (winner === room.game.playerO) score.o += 1;
            tttScores.set(room.x, score);

            await sendFinalWithRematch(sock, room.x, room, finalStr);
            if (room.o && room.x !== room.o) {
                await sendFinalWithRematch(sock, room.o, room, finalStr);
            }

            delete games[room.id];
            return;
        }

        await sendBoardWithMoves(sock, room.x, room, ['🎮 TicTacToe']);
        if (room.o && room.x !== room.o) {
            await sendBoardWithMoves(sock, room.o, room, ['🎮 TicTacToe']);
        }
    } catch (error) {
        console.error('Error in tictactoe move:', error);
    }
}

function hasActiveTicTacToe(senderId) {
    return Object.values(games).some((room) =>
        room.state === 'PLAYING' &&
        [room.game.playerX, room.game.playerO].includes(senderId)
    );
}

module.exports = {
    tictactoeCommand,
    handleTicTacToeMove,
    hasActiveTicTacToe
};
