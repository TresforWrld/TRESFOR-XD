// commands/games.js - self-contained, no dependencies
const state = new Map(); // one active puzzle per chat
const TTL = 10 * 60 * 1000;

const WORDS = 'apple brave chair dance eagle flame grape house input jolly knife lemon mango night ocean piano queen river snake table uncle voice water youth zebra bread cloud dream field green heart light money plant smile stone train world music'.split(' ');
const RIDDLES = [
  ['What has keys but opens no locks?', 'piano'],
  ['What gets wetter the more it dries?', 'towel'],
  ['What has hands but cannot clap?', 'clock'],
  ['What has a neck but no head?', 'bottle'],
  ['What has to be broken before you use it?', 'egg'],
  ['What goes up but never comes down?', 'age'],
  ['What has one eye but cannot see?', 'needle'],
];
const FLAGS = [['ZM','zambia'],['ZW','zimbabwe'],['MW','malawi'],['TZ','tanzania'],['KE','kenya'],['NG','nigeria'],['GH','ghana'],['ZA','south africa'],['BW','botswana'],['NA','namibia'],['UG','uganda'],['RW','rwanda'],['ET','ethiopia'],['EG','egypt'],['BR','brazil'],['JP','japan'],['CA','canada'],['IN','india']];
const WYR = [
  'be able to fly or be invisible?',
  'have no internet or no music for a month?',
  'always be 10 minutes late or 1 hour early?',
  'speak every language or play every instrument?',
  'live by the lake or in the mountains?',
];

const pick = (a) => a[Math.floor(Math.random() * a.length)];
const flagEmoji = (c) => String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0)));
const shuffle = (w) => {
  let s = w;
  while (s === w) {
    const a = [...w];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    s = a.join('');
  }
  return s;
};

function score(guess, answer) {
  const out = Array(5).fill('⬛');
  const left = {};
  for (let i = 0; i < 5; i++) {
    if (guess[i] === answer[i]) out[i] = '🟩';
    else left[answer[i]] = (left[answer[i]] || 0) + 1;
  }
  for (let i = 0; i < 5; i++) {
    if (out[i] !== '🟩' && left[guess[i]] > 0) { out[i] = '🟨'; left[guess[i]]--; }
  }
  return out.join('');
}

function start(chatId, type, answer, extra = {}) {
  state.set(chatId, { type, answer, at: Date.now(), ...extra });
}
function current(chatId) {
  const g = state.get(chatId);
  if (g && Date.now() - g.at > TTL) { state.delete(chatId); return null; }
  return g || null;
}

function play(chatId, command, arg = '') {
  const input = arg.trim().toLowerCase();
  const g = current(chatId);
  switch (command) {
    case 'wordle':
      start(chatId, 'wordle', pick(WORDS), { tries: 0 });
      return '🟩 Wordle started. 6 tries: .guess <5-letter word>';
    case 'scramble': {
      const w = pick(WORDS);
      start(chatId, 'scramble', w);
      return `🔀 Unscramble: *${shuffle(w).toUpperCase()}*\nAnswer with .guess <word>`;
    }
    case 'riddle': {
      const [q, a] = pick(RIDDLES);
      start(chatId, 'riddle', a);
      return `🧩 ${q}\nAnswer with .guess <word>`;
    }
    case 'guessflag': {
      const [code, name] = pick(FLAGS);
      start(chatId, 'flag', name);
      return `${flagEmoji(code)} Which country?\nAnswer with .guess <name>`;
    }
    case 'hint':
      if (!g) return 'No active game.';
      return `💡 Starts with *${g.answer[0].toUpperCase()}*, ${g.answer.length} characters.`;
    case 'guess': {
      if (!g) return 'No active game. Try .wordle, .scramble, .riddle or .guessflag';
      if (!input) return 'Usage: .guess <answer>';
      if (g.type === 'wordle') {
        if (!/^[a-z]{5}$/.test(input)) return 'Guess must be 5 letters.';
        g.tries++;
        const row = `${score(input, g.answer)}  ${input.toUpperCase()}`;
        if (input === g.answer) { state.delete(chatId); return `${row}\n🎉 Solved in ${g.tries}/6`; }
        if (g.tries >= 6) { state.delete(chatId); return `${row}\n❌ The word was *${g.answer}*`; }
        return `${row}\n${6 - g.tries} tries left`;
      }
      if (input === g.answer) { state.delete(chatId); return '🎉 Correct!'; }
      return '❌ Not quite. Try again or use .hint';
    }
    case 'rps': {
      const moves = ['rock', 'paper', 'scissors'];
      const you = moves.indexOf(input);
      if (you < 0) return 'Usage: .rps rock|paper|scissors';
      const bot = Math.floor(Math.random() * 3);
      const result = ['Draw', 'You win', 'I win'][(you - bot + 3) % 3];
      return `You: ${moves[you]}\nBot: ${moves[bot]}\n*${result}*`;
    }
    case 'dice':
      return `🎲 You rolled *${1 + Math.floor(Math.random() * 6)}*`;
    case 'slots': {
      const r = [0, 1, 2].map(() => pick(['🍒', '🍋', '🔔', '⭐', '7️⃣']));
      const n = new Set(r).size;
      return `🎰 ${r.join(' | ')}\n${n === 1 ? 'Jackpot!' : n === 2 ? 'Two of a kind' : 'No match'}`;
    }
    case 'wyr':
      return `🤔 Would you rather ${pick(WYR)}`;
    default:
      return null;
  }
}

async function gamesCommand(sock, chatId, message, command, arg) {
  const text = play(chatId, command, arg);
  if (text) await sock.sendMessage(chatId, { text }, { quoted: message });
}

module.exports = gamesCommand;
module.exports.play = play;
module.exports.score = score;
module.exports.isActive = (chatId) => Boolean(current(chatId));
