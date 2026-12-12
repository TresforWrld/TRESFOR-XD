/* ============================================================================
 * TRESFOR-XD  |  commands/audioFx.js
 * Audio effects pack. Reply to an audio / voice note / video with the command.
 * Needs: ffmpeg on PATH.
 * ========================================================================== */
const { banner, getMediaTarget, downloadMedia, getArgs, reply, react, formatBytes } = require('../lib/botKit');
const { ffmpegConvert, extFromMime } = require('../lib/mediaKit');

const MAX_INPUT = 30 * 1024 * 1024;
const MAX_SECONDS = 300;

// Pitch shifts are done with asetrate + atempo so the speed stays natural.
const PRE = 'aresample=44100,';
const FX = {
    bass: { d: 'Heavy bass boost', f: 'equalizer=f=54:width_type=o:width=2:g=20' },
    deep: { d: 'Deep, low voice', f: `${PRE}asetrate=33075,aresample=44100,atempo=1.3333` },
    blown: { d: 'Blown-out distortion', f: 'acrusher=.1:1:64:0:log' },
    earrape: { d: 'Extremely loud (careful!)', f: 'volume=12' },
    fast: { d: 'Faster, same pitch', f: 'atempo=1.6' },
    slow: { d: 'Slower, same pitch', f: 'atempo=0.7' },
    fat: { d: 'Slow and heavy', f: `${PRE}asetrate=26460,aresample=44100,atempo=1.2` },
    squirrel: { d: 'Chipmunk voice', f: `${PRE}asetrate=66150,aresample=44100,atempo=0.6667` },
    nightcore: { d: 'Nightcore (faster + higher)', f: `${PRE}asetrate=55125,aresample=44100` },
    robot: { d: 'Robot voice', f: "afftfilt=real='hypot(re,im)*sin(0)':imag='hypot(re,im)*cos(0)':win_size=512:overlap=0.75" },
    areverse: { d: 'Play backwards', f: 'areverse' },
    '8d': { d: '8D rotating audio (use headphones)', f: 'apulsator=hz=0.125' },
    echo: { d: 'Echo', f: 'aecho=0.8:0.9:1000:0.3' },
    reverb: { d: 'Room reverb', f: 'aecho=0.8:0.88:60|120|240:0.4|0.3|0.2' },
    vibrato: { d: 'Vibrato', f: 'vibrato=f=7:d=0.6' },
    tremolo: { d: 'Tremolo', f: 'tremolo=f=8:d=0.8' },
    radio: { d: 'Old radio / telephone', f: 'highpass=f=400,lowpass=f=3000,acompressor=threshold=0.05:ratio=6,volume=1.5' },
    alien: { d: 'Alien voice', f: `${PRE}asetrate=59535,aresample=44100,atempo=0.74,aphaser=in_gain=0.6:out_gain=0.8:delay=3:decay=0.5:speed=2` }
};

function atempoChain(factor) {
    const parts = [];
    let x = factor;
    while (x > 2) { parts.push(2); x /= 2; }
    while (x < 0.5) { parts.push(0.5); x /= 0.5; }
    parts.push(x);
    return parts.map((v) => `atempo=${v.toFixed(4)}`).join(',');
}

async function applyFilter(sock, chatId, message, name, filter) {
    const target = getMediaTarget(message, ['audio', 'video', 'document']);
    const okDoc = target?.kind !== 'document' || /^(audio|video)\//.test(target.mimetype);
    if (!target || !okDoc) {
        await reply(sock, chatId, message, banner('🎚️ AUDIO FX', [`Reply to an audio, voice note or video with *.${name}*`, 'Use *.audiofx* to see all effects.']));
        return;
    }
    await react(sock, message, '⏳');
    try {
        const input = await downloadMedia(target, MAX_INPUT);
        const out = await ffmpegConvert(
            input, extFromMime(target.mimetype), 'mp3',
            ['-vn', '-t', String(MAX_SECONDS), '-af', filter, '-c:a', 'libmp3lame', '-b:a', '128k']
        );
        await sock.sendMessage(chatId, { audio: out, mimetype: 'audio/mpeg', ptt: false, fileName: `${name}.mp3` }, { quoted: message });
        await react(sock, message, '✅');
    } catch (err) {
        console.error(`[AUDIOFX] ${name}:`, err?.message || err);
        await reply(sock, chatId, message, banner('⚠️ AUDIO FX ERROR', ['Could not process that audio.', `Max input ${formatBytes(MAX_INPUT)}. Make sure ffmpeg is installed.`]));
    }
}

const commands = {};
for (const [name, { f }] of Object.entries(FX)) {
    commands[name] = (sock, chatId, message) => applyFilter(sock, chatId, message, name, f);
}

commands.volume = async (sock, chatId, message) => {
    const n = parseFloat(getArgs(message)[0]);
    if (!Number.isFinite(n) || n < 0.1 || n > 10) {
        return reply(sock, chatId, message, banner('🔊 VOLUME', ['Usage: reply to audio with `.volume <0.1 - 10>`', 'Example: `.volume 2` doubles the volume.']));
    }
    return applyFilter(sock, chatId, message, 'volume', `volume=${n}`);
};

commands.tempo = async (sock, chatId, message) => {
    const n = parseFloat(getArgs(message)[0]);
    if (!Number.isFinite(n) || n < 0.25 || n > 4) {
        return reply(sock, chatId, message, banner('⏩ TEMPO', ['Usage: reply to audio with `.tempo <0.25 - 4>`', 'Example: `.tempo 1.25` plays 25% faster, pitch unchanged.']));
    }
    return applyFilter(sock, chatId, message, 'tempo', atempoChain(n));
};

commands.audiofx = async (sock, chatId, message) => {
    const lines = Object.entries(FX).map(([k, v]) => `• \`.${k}\` ${v.d}`);
    lines.push('• `.volume <n>` Change loudness', '• `.tempo <n>` Change speed only', '', '_Reply to an audio, voice note or video._');
    return reply(sock, chatId, message, banner('🎚️ AUDIO EFFECTS', lines));
};

module.exports = {
    commands,
    menu: [...Object.keys(FX), 'volume <n>', 'tempo <n>', 'audiofx'],
    _test: { atempoChain }
};
