/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : lib/commandReact.js
 * Description : Every command gets a reaction that suits the command itself.
 *               The suitable emoji is sent to the command message as soon as
 *               the command is accepted for dispatch (after ban / private /
 *               admin / owner guards), so users see e.g. 🎵 on .song, 🎧 on
 *               .spotify, 📂 on .menu and 🎓 on university commands.
 *               Handler status reactions (⏳ while downloading, ✅/❌ results)
 *               may replace it later, which reads as a status update.
 *               Unknown commands get no emoji here; the dispatcher already
 *               answers them with ❌. Plain chatter and selector taps never
 *               reach this module.
 * ============================================================================ */

// ---------------------------------------------------------------------------
// Section fallbacks: every command listed in the .menu sections, grouped by
// section with that section's emoji. Specific overrides below win over these.
// ---------------------------------------------------------------------------
const SECTION_GROUPS = [
    ['🌐', 'cmdsections sec new requestcmd topmembers categories help menu newcmds progresscmds pacecmds reqcmd cmdreqs sections section info ping alive owner groupinfo staff admins jid url vv vv2 getpp'],
    ['👮', 'infogp infogrupo listreqs anularlink listadmin revoke antimention add antigroupmention save savestatus history vcf timeout untimeout timeouts contact ban unban kick promote demote mute unmute warn warnings delete del clear antilink antibadword antitag tag hidetag tagall tagnotadmin chatbot resetlink welcome goodbye setgdesc setgname setgpp'],
    ['👑', 'clearsesi areact autoreaction tostatus broadcast bc mode settings checkupdate update clearsession cleartmp antidelete antivv antiviewonce anticall snowfx setpp autoreact autostatus autotyping autoread pmblocker setmention mention sudo sitescan'],
    ['🤖', 'minibot mb pair relink'],
    ['🎓', 'dict thesaurus finddoc translate cancelremind myreminders define docfind cite outline arxiv gdrive wiki synonym gpa remind reminders unremind antonym scholar gscholar refs references evidence essayplan grammar wordcount calc convert element percentage'],
    ['🌸', 'anirec anisite animewall animu animuquote randanime watchanime wallpaper awall anicade anime animerec index animeani animesite'],
    ['🛠️', 'tourl screenshot ssweb iss app qr shorten short trt ss weather news hash base64 binary ascii age currency crypto earthquake npm gitstalk'],
    ['🤖', 'dalle gpt gemini imagine flux sora tts attp lyrics diffusion bananagen qwen allam txt2video'],
    ['📥', 'mp3 music ytmp3 ig insta gdl movie apk yvideo toaudio play song spotify video instagram facebook pin pinterest tiktok tt ytmp4'],
    ['🎨', 'emix enhance upscale rmbg nobg steal tg stickertelegram telesticker spack ssearch tomp3 audiosticker asticker sticker s simage crop blur removebg remini tgsticker stickerpack stickersearch take emojimix igs igsc'],
    ['🔤', 'metallic ice snow impressive matrix light neon devil purple thunder leaves 1917 arena hacker sand blackpink glitch fire'],
    ['🎮', 'move surrender gn connect4 c4 aviator crash tictactoe ttt hangman guess trivia answer truth dare wordle scramble riddle guessflag hint rps dice slots wyr'],
    ['🌸', 'waifu roll harem wallet'],
    ['🎉', 'shayri vibecheck lovenight char charcheck waste roast flip coin meme joke quote fact 8ball compliment insult flirt shayari goodnight roseday character wasted ship simp stupid'],
    ['🧩', 'itssostupid heart horny circle lgbt lolice simpcard tonikawa its namecard oogway oogway2 tweet ytcomment comrade gay glass jail passed triggered'],
    ['⛩️', 'nom poke cry kiss pat hug wink facepalm loli'],
    ['🌏', 'pies china indonesia japan korea india malaysia thailand'],
    ['🎚️', 'bass deep blown earrape fast slow fat squirrel nightcore robot areverse 8d echo reverb vibrato tremolo radio alien volume tempo audiofx'],
    ['✨', 'toanime ghibli tochibi tocartoon topixar todisney tomanga tofigure toroblox topolaroid tobald editai imageedit'],
    ['🛡️', 'antibot antispam slowmode antifakenumber antichannelfwd antichannel acceptall rejectall listrequest lockat unlockat cancellock cancelunlock kickall rules afk poll autopoll linksite tagadmins'],
    ['🤖', 'ai chatgpt gpt4 gpt5 gemini25 deepseek claude grok llama3 mistral copilot perplexity qwen3'],
    ['✨', 'aura compatibility lovetest sigma boyfriend girlfriend bestfriend clap dance bonk neko megumin maid garl'],
    ['📥', 'dl igdl ttdl fbdl gitclone yts drama cartoon chipmunk baby demon toptt'],
    ['🎨', 'logo advglow amongus galaxy clouds beach typography font1 fancy'],
    ['👑', 'restart shutdown setppbot block unblock blocklist getbio leave uptime link join everyone guessnumber dicebot cpp itquiz scores mathquiz anagram lottery bmi password sreact'],
    ['💻', 'git github sc script repo']
];

// ---------------------------------------------------------------------------
// Extra-router commands (commands/extraCommands.js) that are not in the menu.
// ---------------------------------------------------------------------------
const ROUTER_GROUPS = [
    // Fun percentages / roles / settings info / logo styles / anime images
    ['🎉', 'muth vibe rate genius fool rich poor boss king queen angel devil ghost delulu redflag npc maincharacter cringe'],
    ['💞', 'dad mom son daughter twin partner bodyguard employee pet servant idol enemy crush teacher student rival bhai bahan wife husband chacha chachi nana nani mama mami slave master'],
    ['⚙️', 'privacy getprivacy groupsprivacy setonline online recording statusview antistatus statusemoji statuslike adminaction mentionreply autovv delpath reactemojis owneremojis stickername description botname ownername ownernumber prefix channel settings2'],
    ['🎨', 'bplogo bpstyle cartoontxt deletetxt flag3d freecreate glow gradient lightfx logomaker luxurygold papercut pixelglitch royal underwater watercolor write font'],
    ['🌸', 'awoo animegirl animegirl1 animegirl2 animegirl3 dog'],
    ['🖼️', 'boydp girldp'],
    ['💰', 'claim'],
    // Downloader / audio aliases
    ['📥', 'ttmp3 tiktoksearch fbmp3 pindl megadl dl2 fetch'],
    ['🎚️', 'smooth tupai reverse'],
    // Group / owner / utility aliases
    ['👥', 'tagall2 ginfo accept reject requests invite newgc updategname updategdesc'],
    ['📢', 'chreact chreact2 vote vote2 delgcstatus gcstatus gcstatus2 antigcstatus antigroupstatus'],
    ['🚪', 'out'],
    ['👑', 'fullpp botdp setppall delsudo listsudo setname updatebio'],
    ['🛠️', 'githubstalk mee id getlid gpass structure structure2 caption getimage sts rs img calculator genpass uuid time date leaderboard codequiz it math wheel typingtest paircode session srepo forward fs1 fs2 paymsg status status2 un1 un2 galaxywp'],
    ['🕌', 'surah praytime'],
    ['✨', 'stickerreact tsticker'],
    ['🎮', 'animequote']
];

// Anime reaction commands react with the reaction they perform.
const REACTION_COMMANDS = {
    clap: '👏', shrug: '🤷', stare: '👀', wave: '👋', sip: '🍵', smug: '😏',
    tickle: '🤭', yeet: '🚀', think: '🤔', highfive: '🙌', bite: '🦷',
    teehee: '😁', scared: '😱', bleh: '😛', nya: '🐱', yawn: '🥱',
    cuddle: '🤗', carry: '🏋️', kabedon: '🧱', baka: '😤', bonk: '🔨',
    angry: '😡', spin: '🌀', shake: '🫨', run: '🏃', nod: '🙂', nope: '🙅',
    dance: '💃', punch: '👊', handshake: '🤝', slap: '🖐️', pout: '😗',
    blowkiss: '😘', holdhand: '🤝', salute: '🫡', thumbsup: '👍',
    laugh: '😂', tableflip: '🙃', yes: '✅', no: '❌', stop: '✋',
    sorry: '🙏', sad: '😢', shy: '🥺', shy2: '🥺', cool: '😎',
    celebrate: '🎉', yay: '🥳', awoo: '🐺', glomp: '🤗', happy: '😊',
    heart: '❤️', moon: '🌙', confused: '😕'
};

// ---------------------------------------------------------------------------
// Specific overrides: the emoji that suits this exact command.
// ---------------------------------------------------------------------------
const OVERRIDES = {
    // Core / info
    menu: '📂', help: '📂', cmdsections: '📂', sections: '📂', categories: '📂',
    sec: '📂', section: '📂', menu2: '📂', new: '🆕', newcmds: '🆕',
    ping: '🏓', ping2: '🏓', alive: '🟢', owner: '👑', info: 'ℹ️',
    groupinfo: '👥', infogp: '👥', infogrupo: '👥', ginfo: '👥',
    staff: '👮', admins: '👮', listadmin: '👮', jid: '🆔', url: '🔗',
    vv: '👁️', vv2: '👁️', viewonce: '👁️', antivv: '👁️', antiviewonce: '👁️',
    getpp: '🖼️', topmembers: '🏆', requestcmd: '💡', reqcmd: '💡',
    cmdreqs: '💡', progresscmds: '📈', pacecmds: '📈',
    cmdguide: '❓', cmdinfo: '❓', whatcmds: '❓',

    // Music / video / downloads
    song: '🎵', play: '🎵', music: '🎵', mp3: '🎵', ytmp3: '🎵',
    tomp3: '🎵', toaudio: '🎵', toptt: '🎵', spotify: '🎧', lyrics: '🎤',
    tts: '🔊', video: '🎬', yvideo: '🎬', ytmp4: '🎬', txt2video: '🎬',
    tt: '🎶', tiktok: '🎶', ttdl: '🎶', ttmp3: '🎶', tiktoksearch: '🎶',
    instagram: '📸', insta: '📸', ig: '📸', igdl: '📸',
    facebook: '📘', fb: '📘', fbdl: '📘', fbmp3: '📘',
    pin: '📌', pinterest: '📌', pindl: '📌',
    movie: '🍿', drama: '🍿', cartoon: '🍿', apk: '📱', app: '📱',
    dl: '⬇️', dl2: '⬇️', megadl: '⬇️', gdl: '⬇️', fetch: '⬇️', yts: '🔍',

    // Stickers / media editing
    sticker: '✨', s: '✨', asticker: '✨', audiosticker: '✨',
    tsticker: '✨', sreact: '✨', stickerreact: '✨',
    stickerpack: '📦', spack: '📦', stickersearch: '🔍', ssearch: '🔍',
    tg: '✨', tgsticker: '✨', stickertelegram: '✨', telesticker: '✨',
    emojimix: '😀', emix: '😀', removebg: '✂️', rmbg: '✂️', nobg: '✂️',
    remini: '✨', enhance: '✨', upscale: '✨', font: '🔤', fancy: '🔤', steal: '🏷️', take: '🏷️',
    crop: '✂️', blur: '🌫️', simage: '🖼️', igs: '📸', igsc: '📸',

    // Games
    ttt: '❌', tictactoe: '❌', connect4: '🔴', c4: '🔴', hangman: '🎮',
    trivia: '❓', itquiz: '🎓', codequiz: '🎓', it: '🎓', wordle: '🟩',
    dice: '🎲', dicebot: '🎲', coin: '🪙', flip: '🪙', rps: '✊',
    slots: '🎰', aviator: '✈️', crash: '✈️', wallet: '💰', roll: '🎲',
    waifu: '🌸', harem: '🌸', guess: '🔢', guessnumber: '🔢', gn: '🔢',
    mathquiz: '➗', math: '➗', anagram: '🔤', lottery: '🎡', wheel: '🎡',
    binary: '💻', scores: '🏆', leaderboard: '🏆', cpp: '💑',
    truth: '🎲', dare: '🎲', '8ball': '🎱',

    // Tools
    weather: '🌦️', news: '📰', translate: '🌐', trt: '🌐',
    calc: '🧮', calculator: '🧮', qr: '🔳', shorten: '🔗', short: '🔗',
    screenshot: '📸', ss: '📸', ssweb: '📸', tourl: '🔗',
    hash: '🔐', base64: '🔐', ascii: '🔐', currency: '💱', crypto: '🪙',
    earthquake: '🌍', npm: '📦', gitstalk: '🐙', githubstalk: '🐙',
    iss: '🛰️', sitescan: '🔍', age: '🎂', convert: '🔄', element: '⚗️',
    percentage: '📊', bmi: '⚖️', password: '🔑', genpass: '🔑',
    gpass: '🔑', uuid: '🆔', time: '🕐', date: '📅', typingtest: '⌨️',

    // University / study
    dict: '📖', define: '📖', thesaurus: '📚', synonym: '📚',
    antonym: '📚', antonyms: '📚', docfind: '📄', finddoc: '📄',
    cite: '📑', refs: '📑', references: '📑', evidence: '📑',
    outline: '📝', essayplan: '📝', arxiv: '🎓', scholar: '🎓',
    gscholar: '🎓', gdrive: '📁', wiki: '🌐', gpa: '🎓',
    remind: '⏰', reminders: '⏰', myreminders: '⏰',
    cancelremind: '🔕', unremind: '🔕', grammar: '✍️', wordcount: '🔢',

    // Anime
    wallpaper: '🖼️', awall: '🖼️', img: '🖼️', watchanime: '📺',
    animequote: '💬', animuquote: '💬',

    // AI
    dalle: '🎨', imagine: '🎨', flux: '🎨', diffusion: '🎨',
    bananagen: '🎨', sora: '🎬', attp: '✨',

    // Group admin / protection
    add: '➕', kick: '🚪', kickall: '🚪', ban: '🚫', unban: '✅',
    promote: '⬆️', demote: '⬇️', mute: '🔇', unmute: '🔊',
    warn: '⚠️', warnings: '⚠️', delete: '🗑️', del: '🗑️', clear: '🧹',
    tag: '🏷️', tagall: '🏷️', tagall2: '🏷️', hidetag: '🏷️',
    everyone: '🏷️', tagnotadmin: '🏷️', tagadmins: '🏷️',
    welcome: '👋', goodbye: '👋', setgdesc: '✏️', setgname: '✏️',
    setgpp: '🖼️', history: '📜', vcf: '📇', contact: '📇',
    save: '📥', savestatus: '📥', timeout: '⏱️', untimeout: '⏱️',
    timeouts: '⏱️', chatbot: '🤖', resetlink: '🔗', revoke: '🔗',
    anularlink: '🔗', listreqs: '📥', listrequest: '📥', requests: '📥',
    accept: '✅', reject: '❌', poll: '📊', autopoll: '📊', afk: '💤',
    rules: '📜', lockat: '🔒', unlockat: '🔓',

    // Owner / bot control
    mode: '⚙️', settings: '⚙️', settings2: '⚙️',
    update: '🔄', checkupdate: '🔄', broadcast: '📣', bc: '📣',
    antidelete: '🛡️', anticall: '📵', snowfx: '❄️', business: '💼', catalogue: '🛍️', catalog: '🛍️', order: '🛒', book: '📅', faq: '❓', setpp: '🖼️', setppbot: '🖼️',
    fullpp: '🖼️', botdp: '🖼️', setppall: '🖼️',
    autostatus: '👀', tostatus: '👀', autotyping: '⌨️', autoread: '👁️',
    areact: '✨', autoreact: '✨', autoreaction: '✨', pmblocker: '🚫',
    clearsession: '🧹', clearsesi: '🧹', cleartmp: '🧹',
    sudo: '👑', delsudo: '👑', listsudo: '👑',
    restart: '🔄', shutdown: '🛑', block: '🚫', unblock: '✅',
    blocklist: '🚫', getbio: '👤', leave: '🚪', out: '🚪',
    uptime: '⏱️', runtime: '⏱️', join: '🔗', invite: '🔗',
    link: '🔗', linksite: '🔗', paircode: '🔗', session: '🔗',
    minibot: '🤖', mb: '🤖', pair: '🔗', relink: '🔗',
    mention: '💬', setmention: '💬',

    // Fun / social
    joke: '😂', meme: '🤣', quote: '💬', fact: '💡', compliment: '🥰',
    insult: '🔥', roast: '🔥', flirt: '😘', ship: '💞',
    character: '🎭', char: '🎭', goodnight: '🌙',
    shayari: '🌸', shayri: '🌸', vibecheck: '🌊', vibe: '🌊',
    aura: '✨', compatibility: '💞', lovetest: '💘', sigma: '🐺',

    // Audio effects
    volume: '🔊', tempo: '⏩', bass: '🔊', robot: '🤖', alien: '👽',
    radio: '📻', echo: '🔊',

    // Text studio / logo
    fire: '🔥', snow: '❄️', neon: '💡', hacker: '💻', blackpink: '💗',
    glitch: '⚡', matrix: '💚', thunder: '⚡', leaves: '🍃', purple: '💜',
    devil: '😈', ice: '🧊', metallic: '✨', light: '💡', arena: '🏟️',
    sand: '🏖️', '1917': '🎞️',

    // Cards / effects
    heart: '❤️', jail: '🔒', triggered: '😡', tweet: '🐦',
    ytcomment: '💬', circle: '⭕',

    // Anime reactions
    nom: '😋', poke: '👉', cry: '😢', kiss: '😘', pat: '🤗', hug: '🤗',
    wink: '😉', facepalm: '🤦', loli: '🌸',

    // Gallery countries
    pies: '🥧', china: '🇨🇳', indonesia: '🇮🇩', japan: '🇯🇵',
    korea: '🇰🇷', india: '🇮🇳', malaysia: '🇲🇾', thailand: '🇹🇭',

    // AI photo styles
    toanime: '🌸', ghibli: '🌿', tochibi: '🌸', tocartoon: '🎨',
    topixar: '🎬', todisney: '🏰', tomanga: '📖', tofigure: '🧸',
    toroblox: '🎮', topolaroid: '📸', tobald: '🧑‍🦲',
    editai: '✏️', imageedit: '✏️',

    // Repo
    git: '🐙', github: '🐙', sc: '🐙', script: '🐙', repo: '🐙',
    gitclone: '🐙', srepo: '🐙',

    // Faith
    surah: '🕌', praytime: '🕌',

    // Misc router aliases
    status: '🟢', status2: '🟢', forward: '🏷️', galaxywp: '🎨',
    paymsg: '💰',
    // JAWAD pack (2026-12-26)
    afk: '💤', alchemist: '⚗️', alieninvasion: '👽', anticallmsg: '📵',
    antigcstatus: '🛡️', antigroupstatus: '🛡️', astral: '🌌', atlantis: '🌊',
    bacha: '🧒', bachi: '👧', bibleverse: '📖', blurface: '🌫️',
    blush: '😳', bored: '🥱', botinfo: '🤖', bully: '😈',
    cake: '🎂', caption: '💬', cd: '⏱️', centaur: '🏹',
    chad: '🗿', chreact: '📢', chreact2: '📢', circket: '🏏',
    clock: '🕐', colorize: '🎨', conjurer: '🪄', cosplay: '🎭',
    crescent: '🏏', cricket: '🏏', csearch: '🔍', cupcoming: '🏏',
    cyborg: '🤖', delgcstatus: '🗑️', diviner: '🔮', dlnpm: '📦',
    dog: '🐶', donate: '💝', dragonfire: '🐉', emix: '😀',
    emoji: '😀', enchanter: '✨', end: '🔚', fairy: '🧚',
    fakechat: '💬', fan: '🌟', feed: '🍽️', fetch: '⬇️',
    fing: '👉', football: '⚽', fs1: '📊', fs2: '📊',
    gcpp: '🖼️', gcstatus: '👀', gcstatus2: '👀', getimage: '🖼️',
    getlid: '🆔', gladiator: '🏟️', goldprice: '🥇', greenflag: '🟢',
    griffin: '🦅', grouplink: '🔗', guru: '🙏', handhold: '🤝',
    headbang: '🤘', horoscope: '🔮', hurricane: '🌀', id: '🆔',
    igmp3: '📸', illusionist: '🎩', imdb: '🎬', iplookup: '🌐',
    kill: '💀', knight: '🛡️', loading: '⏳', lurk: '👀',
    manga: '📚', marige: '💍', mayan: '🗿', medium: '🔮',
    mee: '🆔', menu2: '📂', mermaid: '🧜', monk: '🧘',
    mystic: '🔮', necromancer: '💀', nikal: '🚪', ninja: '🥷',
    nosebleed: '🩸', note: '📝', notes: '📝', nuzzle: '🥰',
    olympus: '⚡', oracle: '🔮', ownercard: '👑', paymsg: '💰',
    peck: '😗', pegasus: '🦄', pharaoh: '👑', phoenix: '🔥',
    pickup: '💘', pindl: '📌', ping2: '🏓', pirate: '🏴‍☠️',
    praytime: '🕌', prophet: '📜', quranverse: '🕌', removebg2: '✂️',
    repeat: '🔁', rizz: '😎', rocket: '🚀', rs: '✨',
    runmureed: '🧕', sage: '📿', samurai: '⚔️', seer: '👁️',
    serverinfo: '🖥️', setgoodbye: '👋', setwelcome: '👋', shaman: '🔮',
    shayari: '🌸', shipname: '💞', shocked: '😲', shoot: '🔫',
    sigh: '😮‍💨', sleep: '😴', smile: '😊', sorcerer: '🧙',
    sound: '🔊', spartan: '⚔️', speedtest: '⚡', spinner: '🌀',
    structure: '🏗️', structure2: '🏗️', sts: '✨', surah: '🕌',
    surprised: '😮', taroun: '😏', technologia: '💻', telepath: '🧠',
    tired: '😩', toimg: '🖼️', tomp4: '🎬', tornado: '🌪️',
    tsunami: '🌊', type: '⌨️', un1: '✅', un2: '✅',
    unblur: '🔍', updategdesc: '✏️', updategname: '✏️', valhalla: '⚔️',
    vampire: '🧛', videosticker: '✨', viking: '🪓', volcano: '🌋',
    vote: '📊', vote2: '📊', warnlist: '⚠️', werewolf: '🐺',
    whois: '🔍', witchspell: '🧙', wizardmagic: '🧙', wthr: '🌦️',
    yogi: '🧘', zombie: '🧟',
};

// AI model aliases from the extra router that pattern rules don't cover.
const AI_ALIAS_NAMES = (
    'bot bard palm palm2 o1 o1mini o1preview o3 o3mini o4 o4mini o5 o5mini ' +
    'mscopilot elitecopilot mixtral falcon bloom bloomz orca vicuna alpaca ' +
    'phi2 phi3 phi4 wizard codet5 codex starcoder codegen kimi yi yi34b ' +
    'command commandr jurassic ai21 solar lumin redpajama dolly hugging ' +
    'openassist gptneo gptj flant5 starlin talkai brain elite elitegpt ' +
    'assistant smart genius proai ultra maxai nova zenith apex vertex ' +
    'pulse quantum neo omega mathgpt'
).split(/\s+/);

// ---------------------------------------------------------------------------
// Build the lookup: section/router groups first, reaction commands and
// overrides on top.
// ---------------------------------------------------------------------------
const COMMAND_EMOJI = new Map();
for (const [emoji, names] of [...SECTION_GROUPS, ...ROUTER_GROUPS]) {
    for (const name of names.split(/\s+/)) {
        if (name && !COMMAND_EMOJI.has(name)) COMMAND_EMOJI.set(name, emoji);
    }
}
for (const name of AI_ALIAS_NAMES) COMMAND_EMOJI.set(name, '🤖');
for (const [name, emoji] of Object.entries(REACTION_COMMANDS)) {
    COMMAND_EMOJI.set(name, emoji);
}
for (const [name, emoji] of Object.entries(OVERRIDES)) {
    COMMAND_EMOJI.set(name, emoji);
}

// Pattern-matched aliases the routers accept (numbered variants, AI families).
const PATTERN_RULES = [
    [/^(gpt|chatgpt|gemini|claude|deepseek|qwen|llama|grok|mistral|copilot)/, '🤖'],
    [/^animegirl\d+$/, '🌸'],
    [/^anime[1-5]$/, '🌸'],
    [/^(boy|girl)dp\d+$/, '🖼️'],
    [/^font\d+$/, '🔤'],
    [/^sound\d+$/, '🔊'],
    [/^unban\d+$/, '✅'],
    [/^upscale\d+$/, '✨'],
    [/^enhance\d+$/, '✨'],
    [/^c[1-7]$/, '🎮']
];

function parseCommandName(userMessage = '') {
    const match = String(userMessage || '').trim().toLowerCase()
        .match(/^\.\s*([a-z0-9]+)/);
    return match ? match[1] : '';
}

/**
 * Emoji that suits this command, or null when the command is not recognized
 * (unknown commands are answered with ❌ by the dispatcher, plain chatter
 * and selector taps never get a reaction from here).
 */
function getEmojiForCommand(userMessage = '') {
    const name = parseCommandName(userMessage);
    if (!name) return null;
    if (COMMAND_EMOJI.has(name)) return COMMAND_EMOJI.get(name);
    for (const [pattern, emoji] of PATTERN_RULES) {
        if (pattern.test(name)) return emoji;
    }
    return null;
}

function getKnownCommandNames() {
    return [...COMMAND_EMOJI.keys()];
}

async function sendReaction(sock, message, emoji) {
    try {
        if (!sock || !message?.key?.remoteJid || !message?.key?.id || !emoji) return false;
        // Use the message key exactly as received: it already carries the
        // correct participant form (phone JID or LID) for group messages.
        await sock.sendMessage(message.key.remoteJid, {
            react: {
                text: emoji,
                key: message.key
            }
        });
        return true;
    } catch (_) {
        return false;
    }
}

/**
 * React to a command message with the emoji that suits the command.
 * Returns the emoji sent, or null for unrecognized commands.
 * Never throws: a failed reaction must not break the command.
 */
async function reactToCommand(sock, message, userMessage = '') {
    const emoji = getEmojiForCommand(userMessage);
    if (!emoji) return null;
    await sendReaction(sock, message, emoji);
    return emoji;
}

// Kept for compatibility with older call sites.
async function reactHourglass(sock, message) {
    await sendReaction(sock, message, '⏳');
}

async function reactCommandDone(sock, message, userMessage = '') {
    await sendReaction(sock, message, getEmojiForCommand(userMessage) || '⚡');
}

module.exports = {
    getEmojiForCommand,
    getKnownCommandNames,
    parseCommandName,
    reactToCommand,
    reactHourglass,
    reactCommandDone
};
