/* ============================================================================
 * Bot Name    : TRESFOR-XD
 * Creator     : TresforWrld (ANICADE Tech)
 * File        : commands/song.js
 * Description : Searches YouTube tracks, renders a bold 🎶 NOW QUEUED card
 *               with song details and music emojis, handles 1/2/3/4 format
 *               selection, and delivers validated WhatsApp audio/voice notes.
 * ============================================================================ */

const axios = require('axios');
const yts = require('yt-search');
const fs = require('fs');
const path = require('path');
const { toAudio } = require('../lib/converter');
const settings = require('../settings');
const { emmyAppleMusic, emmySoundCloud, emmySoundCloudStream, emmyYoutubeAudio } = require('../lib/emmyBackups');
const { adeelAudio, abzAudio, emmyToolkitAudio } = require('../lib/ytSources');
const { spotifyPlayerOption, buildPlayerMessage } = require('../lib/spotifyPlayer');
const {
	getMessageText: getText,
	getCommandArg,
	getChoice,
	sendOptionMenu
} = require('../lib/downloadOptions');

const processedMessages = new Set();
const pendingSongSelections = new Map();

const SELECTION_TTL_MS = 3 * 60 * 1000;
const MIN_VALID_AUDIO_BYTES = 2048;

const HUNTAPI_BASE_URL = process.env.HUNTAPI_BASE_URL || 'https://api.huntapi.com/v1';
const HUNTAPI_KEY = process.env.HUNTAPI_KEY || settings?.huntApiKey || '';

const BACKUP_AUDIO_API_URL = process.env.BACKUP_AUDIO_API_URL || settings?.backupAudioApiUrl || '';
const BACKUP_AUDIO_API_KEY = process.env.BACKUP_AUDIO_API_KEY || settings?.backupAudioApiKey || '';

const AXIOS_DEFAULTS = {
	timeout: 60000,
	maxRedirects: 5,
	headers: {
		'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
		'Accept': 'application/json, text/plain, */*'
	}
};

function getBrandTitle() {
	return settings?.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
}

function formatSongBanner(lines, headerTag = '🎶 𝐌𝐔𝐒𝐈𝐂 𝐒𝐓𝐔𝐃𝐈𝐎') {
	const brand = getBrandTitle();
	const body = lines.map((line) => (line === '' ? '' : `✩ ${line}`)).join('\n');
	return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function formatNowQueuedCard(video) {
	const brand = getBrandTitle();
	const title = video?.title || 'Unknown Title';
	const artist = video?.author?.name || 'YouTube Artist';
	const duration = video?.timestamp || 'N/A';

	return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹${brand}🌹❄️
┃ 🎶 𝐍𝐎𝐖 𝐐𝐔𝐄𝐔𝐄𝐃 🎵
┗━━━━━━━━━━━━━❥❥❥

🎼 *${title}* 🎶
🎤 *${artist}* 🎵
⏱ *${duration}* 🎼

🎶 *1 · 🎧 𝐀𝐮𝐝𝐢𝐨 𝐌𝐏𝟑*
🎵 *2 · 📁 𝐀𝐮𝐝𝐢𝐨 𝐅𝐢𝐥𝐞 / 𝐃𝐨𝐜*
🎼 *3 · 🎙️ 𝐕𝐨𝐢𝐜𝐞 𝐍𝐨𝐭𝐞 (𝐏𝐓𝐓)*
🎧 *4 · 🎧 𝐒𝐩𝐨𝐭𝐢𝐟𝐲 𝐏𝐥𝐚𝐲𝐞𝐫*

🎧 *𝐑𝐞𝐩𝐥𝐲 𝐰𝐢𝐭𝐡 𝟏, 𝟐, 𝟑 𝐨𝐫 𝟒 (𝟑 𝐦𝐢𝐧𝐬)* 🎶

🚘 ❄️🌹${brand}🌹❄️
`.trim();
}

function getMessageText(message) {
	return getText(message);
}

function normalizeChoiceNumber(rawText) {
	const cleaned = String(rawText || '').trim();
	const match = cleaned.match(/^[1-4](?:[.)\s]|$)/);
	return match ? cleaned.charAt(0) : '';
}

function getSenderId(message) {
	return (
		message?.key?.participant ||
		message?.key?.participantPn ||
		message?.participant ||
		message?.key?.remoteJid ||
		''
	);
}

function getQuotedStanzaId(message) {
	const m = message?.message || {};
	return (
		m?.extendedTextMessage?.contextInfo?.stanzaId ||
		m?.imageMessage?.contextInfo?.stanzaId ||
		m?.videoMessage?.contextInfo?.stanzaId ||
		m?.documentMessage?.contextInfo?.stanzaId ||
		m?.buttonsResponseMessage?.contextInfo?.stanzaId ||
		m?.templateButtonReplyMessage?.contextInfo?.stanzaId ||
		null
	);
}

function sanitizeFileName(name, fallback = 'song') {
	const cleaned = String(name || fallback)
		.replace(/[\\/:*?"<>|]/g, '')
		.replace(/[^\w\s-]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	return cleaned || fallback;
}

async function tryRequest(getter, attempts = 2) {
	let lastError;
	for (let attempt = 1; attempt <= attempts; attempt++) {
		try {
			return await getter();
		} catch (err) {
			lastError = err;
			const status = err?.response?.status;
			if (status === 404 || err?.code === 'ENOTFOUND') {
				break;
			}
			if (attempt < attempts) {
				await new Promise((r) => setTimeout(r, 1000 * attempt));
			}
		}
	}
	throw lastError;
}

function extractUrlFromPayload(payload) {
	if (!payload || typeof payload !== 'object') return '';
	const d = payload.data && typeof payload.data === 'object' ? payload.data : payload;
	const r = payload.result && typeof payload.result === 'object' ? payload.result : {};
	const candidate =
		r.response ||
		payload.downloadURL ||
		payload.download_url ||
		payload.download ||
		payload.dl ||
		payload.audio ||
		payload.mp3 ||
		payload.url ||
		d.response ||
		d.downloadURL ||
		d.download_url ||
		d.download ||
		d.dl ||
		d.audio ||
		d.mp3 ||
		d.url ||
		r.downloadURL ||
		r.download_url ||
		r.download ||
		r.dl ||
		r.audio ||
		r.mp3 ||
		r.url ||
		'';
	return typeof candidate === 'string' ? candidate.trim() : '';
}

function extractTitleFromPayload(payload, fallback = '') {
	if (!payload || typeof payload !== 'object') return fallback;
	const d = payload.data && typeof payload.data === 'object' ? payload.data : {};
	const r = payload.result && typeof payload.result === 'object' ? payload.result : {};
	const meta = r.metadata && typeof r.metadata === 'object' ? r.metadata : {};
	return meta.title || payload.title || d.title || r.title || fallback;
}

function isLikelyHtmlOrJsonError(buf, contentType = '') {
	if (!Buffer.isBuffer(buf) || buf.length < MIN_VALID_AUDIO_BYTES) return true;
	const ct = String(contentType || '').toLowerCase();
	if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
		return true;
	}
	const head = buf.slice(0, 128).toString('utf8').trimStart().toLowerCase();
	return (
		head.startsWith('<!doctype') ||
		head.startsWith('<html') ||
		head.startsWith('<?xml') ||
		head.startsWith('{') ||
		head.startsWith('[') ||
		head.includes('error') ||
		head.includes('not found')
	);
}

async function downloadBuffer(url, timeout = 120000, maxBytes = 100 * 1024 * 1024) {
	// Chunked Range download: googlevideo throttles plain GETs (~30KB/s)
	// so full songs timed out; Range chunks arrive fast.
	const { rangeDownload } = require('../lib/rangeDownload');
	return rangeDownload(url, { timeout, maxBytes, headers: { 'Referer': 'https://www.youtube.com/' } });
}

async function getKnightBotAudio(youtubeUrl) {
	const apiKey = settings.knightApiKey || 'knight';
	const apiUrl = `https://knightbotapi.stream/api/download?apikey=${encodeURIComponent(apiKey)}&type=mp3&url=${encodeURIComponent(youtubeUrl)}`;
	const res = await tryRequest(() => axios.get(apiUrl, {
		...AXIOS_DEFAULTS,
		responseType: 'arraybuffer'
	}));

	const rawBuf = Buffer.from(res.data || '');
	const contentType = String(res.headers?.['content-type'] || '').toLowerCase();

	if (!isLikelyHtmlOrJsonError(rawBuf, contentType)) {
		return {
			buffer: rawBuf,
			title: ''
		};
	}

	let parsed = null;
	try {
		parsed = JSON.parse(rawBuf.toString('utf8'));
	} catch {
		parsed = null;
	}

	const download = extractUrlFromPayload(parsed);
	if (download && download.startsWith('http')) {
		const dlRes = await downloadBuffer(download, 90000);
		if (!isLikelyHtmlOrJsonError(dlRes.buffer, dlRes.contentType)) {
			return {
				buffer: dlRes.buffer,
				title: extractTitleFromPayload(parsed)
			};
		}
	}

	throw new Error('Primary audio provider returned no valid audio or download URL');
}

async function fetchUrlEndpoint(name, templateUrl, youtubeUrl) {
	const apiUrl = templateUrl.replace('{url}', encodeURIComponent(youtubeUrl));
	const res = await tryRequest(() => axios.get(apiUrl, AXIOS_DEFAULTS));
	const download = extractUrlFromPayload(res?.data);
	if (download && download.startsWith('http')) {
		const dlRes = await downloadBuffer(download, 90000);
		if (!isLikelyHtmlOrJsonError(dlRes.buffer, dlRes.contentType)) {
			return {
				buffer: dlRes.buffer,
				title: extractTitleFromPayload(res?.data)
			};
		}
	}
	throw new Error(`${name} returned no valid download URL`);
}

async function fetchJobAudioProvider(name, baseUrl, apiKey, youtubeUrl) {
	if (!baseUrl || !apiKey) {
		throw new Error(`${name} not configured`);
	}

	const cleanBase = baseUrl.replace(/\/+$/, '');
	const headers = {
		...AXIOS_DEFAULTS.headers,
		'x-api-key': apiKey
	};

	const initRes = await tryRequest(() => axios.get(`${cleanBase}/audio/download`, {
		...AXIOS_DEFAULTS,
		headers,
		params: {
			query: youtubeUrl,
			download_type: 'audio',
			audio_format: 'mp3',
			audio_quality: 'best'
		}
	}));

	const initData = initRes?.data || {};
	const immediateUrl = extractUrlFromPayload(initData);
	if (immediateUrl && immediateUrl.startsWith('http')) {
		const dlRes = await downloadBuffer(immediateUrl, 90000);
		if (!isLikelyHtmlOrJsonError(dlRes.buffer, dlRes.contentType)) {
			return {
				buffer: dlRes.buffer,
				title: extractTitleFromPayload(initData)
			};
		}
	}

	const jobId = initData?.job_id || initData?.result?.job_id;
	if (!jobId) {
		throw new Error(`${name} returned no job_id or download URL`);
	}

	for (let i = 0; i < 30; i += 1) {
		await new Promise((r) => setTimeout(r, 3000));

		const jobRes = await axios.get(`${cleanBase}/jobs/${jobId}`, {
			...AXIOS_DEFAULTS,
			headers
		});

		const jobData = jobRes?.data || {};
		const status = jobData?.status;

		if (status === 'CompletedJob' || status === 'completed' || status === 'done') {
			const downloadLink = extractUrlFromPayload(jobData);
			if (downloadLink && downloadLink.startsWith('http')) {
				const dlRes = await downloadBuffer(downloadLink, 90000);
				if (!isLikelyHtmlOrJsonError(dlRes.buffer, dlRes.contentType)) {
					return {
						buffer: dlRes.buffer,
						title: extractTitleFromPayload(jobData)
					};
				}
			}
			throw new Error(`${name} completed job without valid audio buffer`);
		}

		if (status === 'Error' || status === 'NotFound' || status === 'BadRequest' || status === 'failed') {
			throw new Error(`${name} job failed with status: ${status}`);
		}
	}

	throw new Error(`${name} timed out waiting for job ${jobId}`);
}

async function fetchEmmySource(fn, video) {
	const r = await fn({ youtubeUrl: video.url, title: video.title });
	const dl = r.buffer ? { buffer: r.buffer, contentType: r.contentType || '' } : await downloadBuffer(r.downloadUrl, 90000);
	if (isLikelyHtmlOrJsonError(dl.buffer, dl.contentType)) {
		throw new Error('Emmy source returned invalid audio');
	}
	return { buffer: dl.buffer, title: r.title };
}

function detectAudioFormat(audioBuffer) {
	if (!Buffer.isBuffer(audioBuffer) || audioBuffer.length < 4) {
		return {
			detectedFormat: 'Unknown',
			actualMimetype: 'audio/mpeg',
			fileExtension: 'mp3',
			isKnownContainer: false
		};
	}

	const firstBytes = audioBuffer.slice(0, 12);
	const hexSignature = firstBytes.toString('hex');
	const ftypBox = audioBuffer.length >= 8 ? audioBuffer.slice(4, 8).toString('ascii') : '';

	if (ftypBox === 'ftyp' || hexSignature.startsWith('000000')) {
		return {
			detectedFormat: 'M4A/MP4',
			actualMimetype: 'audio/mp4',
			fileExtension: 'm4a',
			isKnownContainer: true
		};
	}

	if (
		audioBuffer.toString('ascii', 0, 3) === 'ID3' ||
		(audioBuffer.length >= 2 && audioBuffer[0] === 0xFF && (audioBuffer[1] & 0xE0) === 0xE0)
	) {
		return {
			detectedFormat: 'MP3',
			actualMimetype: 'audio/mpeg',
			fileExtension: 'mp3',
			isKnownContainer: true
		};
	}

	if (audioBuffer.toString('ascii', 0, 4) === 'OggS') {
		return {
			detectedFormat: 'OGG/Opus',
			actualMimetype: 'audio/ogg; codecs=opus',
			fileExtension: 'ogg',
			isKnownContainer: true
		};
	}

	if (audioBuffer.toString('ascii', 0, 4) === 'RIFF') {
		return {
			detectedFormat: 'WAV',
			actualMimetype: 'audio/wav',
			fileExtension: 'wav',
			isKnownContainer: true
		};
	}

	return {
		detectedFormat: 'Unknown',
		actualMimetype: 'audio/mpeg',
		fileExtension: 'mp3',
		isKnownContainer: false
	};
}

function cleanupTempAudioFiles() {
	try {
		const tempDir = path.join(__dirname, '../temp');
		if (!fs.existsSync(tempDir)) return;
		const files = fs.readdirSync(tempDir);
		const now = Date.now();
		for (const file of files) {
			const filePath = path.join(tempDir, file);
			try {
				const stats = fs.statSync(filePath);
				if (now - stats.mtimeMs > 10000) {
					if (file.endsWith('.mp3') || file.endsWith('.m4a') || file.endsWith('.ogg') || /^\d+\.(mp3|m4a|ogg)$/.test(file)) {
						fs.unlinkSync(filePath);
					}
				}
			} catch {
				// Ignore individual file errors
			}
		}
	} catch {
		// Ignore cleanup errors
	}
}

async function resolveSongAudio(video, targetMode = 'mp3') {
	const sources = [
		{ name: 'Adeel', run: () => fetchEmmySource(adeelAudio, video) },
		{ name: 'Emmy-ytoolkit', run: () => fetchEmmySource(emmyToolkitAudio, video) },
		{ name: 'SaveTube', run: () => fetchEmmySource(abzAudio, video) },
		{ name: 'yt-dlp', run: async () => { const r = await require('../lib/ytdlp').getAudio(video); return { buffer: r.buffer, title: r.title }; } },
		{ name: 'Emmy-YouTube', run: () => fetchEmmySource(emmyYoutubeAudio, video) },
		{ name: 'Primary', run: () => getKnightBotAudio(video.url) },
		{
			name: 'Fallback-1',
			run: () => fetchUrlEndpoint(
				'Fallback-1',
				'https://eliteprotech-apis.zone.id/ytdown?url={url}&format=mp3',
				video.url
			)
		},
		{
			name: 'Fallback-2',
			run: () => fetchUrlEndpoint(
				'Fallback-2',
				'https://okatsu-rolezapiiz.vercel.app/downloader/ytmp3?url={url}',
				video.url
			)
		},
		{
			name: 'Fallback-3',
			run: () => fetchUrlEndpoint(
				'Fallback-3',
				'https://api.siputzx.my.id/api/d/ytmp3?url={url}',
				video.url
			)
		},
		{
			name: 'Fallback-4',
			run: () => fetchUrlEndpoint(
				'Fallback-4',
				'https://api.ryzendesu.vip/api/downloader/ytmp3?url={url}',
				video.url
			)
		},
		{
			name: 'HuntAPI',
			run: () => fetchJobAudioProvider('HuntAPI', HUNTAPI_BASE_URL, HUNTAPI_KEY, video.url)
		},
		{
			name: 'Backup-API',
			run: () => fetchJobAudioProvider('Backup-API', BACKUP_AUDIO_API_URL, BACKUP_AUDIO_API_KEY, video.url)
		},
		{ name: 'Emmy-SoundCloud', run: () => fetchEmmySource(emmySoundCloud, video) },
		{ name: 'Emmy-AppleMusic', run: () => fetchEmmySource(emmyAppleMusic, video) },
		{ name: 'Emmy-SC-Stream', run: () => fetchEmmySource(emmySoundCloudStream, video) }
	];

	let audioResult = null;
	const failures = [];
	for (const source of sources) {
		try {
			const res = await source.run();
			if (Buffer.isBuffer(res?.buffer) && res.buffer.length >= MIN_VALID_AUDIO_BYTES) {
				audioResult = res;
				break;
			}
		} catch (sourceErr) {
			failures.push(`${source.name}: ${String(sourceErr?.response?.status || sourceErr?.code || sourceErr?.message || sourceErr).slice(0, 80)}`);
			const statusCode = sourceErr?.response?.status || sourceErr?.status;
			if (statusCode === 451) {
				console.log(`[SONG] Download blocked (451) on ${source.name}, trying next provider...`);
			} else {
				console.log(`[SONG] ${source.name} failed:`, sourceErr?.message || sourceErr);
			}
		}
	}

	if (!Buffer.isBuffer(audioResult?.buffer) || audioResult.buffer.length < MIN_VALID_AUDIO_BYTES) {
		throw new Error('All download sources failed. ' + failures.slice(0, 6).join(' | '));
	}

	const initialInfo = detectAudioFormat(audioResult.buffer);

	let finalBuffer = audioResult.buffer;
	let finalMimetype = initialInfo.actualMimetype;
	let finalExtension = initialInfo.fileExtension;
	let isVoiceNote = false;

	if (targetMode === 'ptt') {
		if (initialInfo.fileExtension === 'ogg') {
			finalMimetype = 'audio/ogg; codecs=opus';
			finalExtension = 'ogg';
			isVoiceNote = true;
		} else {
			try {
				const oggBuf = await toAudio(audioResult.buffer, 'ogg');
				const oggCheck = detectAudioFormat(oggBuf);
				if (Buffer.isBuffer(oggBuf) && oggBuf.length >= MIN_VALID_AUDIO_BYTES && oggCheck.fileExtension === 'ogg') {
					finalBuffer = oggBuf;
					finalMimetype = 'audio/ogg; codecs=opus';
					finalExtension = 'ogg';
					isVoiceNote = true;
				} else {
					throw new Error('OGG conversion did not produce a valid OGG stream');
				}
			} catch (convErr) {
				console.warn('[SONG] OGG voice note conversion unavailable, falling back to audio:', convErr?.message || convErr);
				isVoiceNote = false;
			}
		}
	} else {
		isVoiceNote = false;
		if (initialInfo.fileExtension !== 'mp3') {
			try {
				const mp3Buf = await toAudio(audioResult.buffer, 'mp3');
				const mp3Check = detectAudioFormat(mp3Buf);
				if (Buffer.isBuffer(mp3Buf) && mp3Buf.length >= MIN_VALID_AUDIO_BYTES) {
					finalBuffer = mp3Buf;
					finalMimetype = 'audio/mpeg';
					finalExtension = mp3Check.fileExtension === 'mp3' ? 'mp3' : 'mp3';
				}
			} catch (convErr) {
				console.warn(`[SONG] MP3 conversion warning (${initialInfo.detectedFormat}), keeping original format:`, convErr?.message || convErr);
			}
		} else {
			finalMimetype = 'audio/mpeg';
			finalExtension = 'mp3';
		}
	}

	cleanupTempAudioFiles();

	const title = audioResult.title || video.title || 'Song';
	const safeTitle = sanitizeFileName(title, 'song');

	return {
		buffer: finalBuffer,
		mimetype: finalMimetype,
		fileName: `${safeTitle}.${finalExtension}`,
		ptt: isVoiceNote,
		title,
		duration: video.timestamp || 'N/A',
		thumbnail: video.thumbnail || '',
		url: video.url
	};
}

function getSelectionKey(chatId, senderId) {
	return `${chatId}::${senderId || 'default'}`;
}

function pruneExpiredSelections() {
	const now = Date.now();
	for (const [key, entry] of pendingSongSelections.entries()) {
		if (now - entry.createdAt > SELECTION_TTL_MS) {
			pendingSongSelections.delete(key);
		}
	}
}

function findMatchingSelection(chatId, senderId, quotedStanzaId) {
	const exactKey = getSelectionKey(chatId, senderId);
	if (pendingSongSelections.has(exactKey)) {
		return { matchedKey: exactKey, selection: pendingSongSelections.get(exactKey) };
	}

	if (quotedStanzaId) {
		for (const [entryKey, entryVal] of pendingSongSelections.entries()) {
			if (entryKey.startsWith(`${chatId}::`) && entryVal.menuMessageId === quotedStanzaId) {
				return { matchedKey: entryKey, selection: entryVal };
			}
		}
	}

	let latestEntry = null;
	for (const [entryKey, entryVal] of pendingSongSelections.entries()) {
		if (entryKey.startsWith(`${chatId}::`)) {
			if (!latestEntry || entryVal.createdAt > latestEntry.createdAt) {
				latestEntry = { entryKey, entryVal };
			}
		}
	}

	if (latestEntry) {
		return { matchedKey: latestEntry.entryKey, selection: latestEntry.entryVal };
	}

	return null;
}

async function handleSongReply(sock, chatId, message) {
	pruneExpiredSelections();

	if (!sock || !chatId || !message) return false;
	if (!pendingSongSelections.size) return false;

	const choice = getChoice(message, 'song');
	if (!['1', '2', '3', '4'].includes(choice)) {
		return false;
	}

	const senderId = getSenderId(message);
	const quotedStanzaId = getQuotedStanzaId(message);
	const found = findMatchingSelection(chatId, senderId, quotedStanzaId);

	if (!found?.selection) {
		return false;
	}

	const { matchedKey, selection } = found;
	if (matchedKey) {
		pendingSongSelections.delete(matchedKey);
	}

	const botName = getBrandTitle();
	const { video, alternates = [] } = selection;

	if (message?.key) {
		try {
			await sock.sendMessage(chatId, {
				react: { text: '⏳', key: message.key }
			});
		} catch {
			// Ignore reaction errors
		}
	}

	try {
		const targetMode = choice === '3' ? 'ptt' : 'mp3';
		let audioInfo;
		let usedVideo = video;
		try {
			audioInfo = await resolveSongAudio(video, targetMode);
		} catch (firstErr) {
			// Region-blocked / dead track: automatically try next search results.
			let lastErr = firstErr;
			for (const alt of alternates) {
				try { console.log('[SONG] trying alternate:', alt.title); audioInfo = await resolveSongAudio(alt, targetMode); usedVideo = alt; break; }
				catch (e) { lastErr = e; }
			}
			if (!audioInfo) throw lastErr;
		}

		if (choice === '1') {

			await sock.sendMessage(chatId, {
				audio: audioInfo.buffer,
				mimetype: 'audio/mpeg',
				fileName: `${sanitizeFileName(audioInfo.title, 'song')}.mp3`,
				ptt: false
			}, { quoted: message });

			return true;
		}

		if (choice === '2') {

			await sock.sendMessage(chatId, {
				document: audioInfo.buffer,
				mimetype: audioInfo.mimetype,
				fileName: audioInfo.fileName,
				caption: `🎼 ${audioInfo.title}`
			}, { quoted: message });

			return true;
		}

		if (choice === '3') {

			await sock.sendMessage(chatId, {
				audio: audioInfo.buffer,
				mimetype: audioInfo.mimetype,
				fileName: audioInfo.fileName,
				ptt: audioInfo.ptt
			}, { quoted: message });

			return true;
		}

		if (choice === '4') {
			// Spotify Player: ID3-tagged MP3 so WhatsApp shows its
			// player card (title/artist, scrub bar, duration, ±10s, speed).
			const meta = {
				title: usedVideo.title || audioInfo.title,
				artist: usedVideo.author?.name,
				coverUrl: usedVideo.thumbnail,
				durationSeconds: usedVideo.seconds ?? usedVideo.timestamp
			};
			const player = audioInfo.mimetype === 'audio/mpeg'
				? await buildPlayerMessage(audioInfo.buffer, meta)
				: {
					audio: audioInfo.buffer,
					mimetype: audioInfo.mimetype,
					fileName: audioInfo.fileName,
					ptt: false
				};
			await sock.sendMessage(chatId, player, { quoted: message });

			return true;
		}
	} catch (err) {
		console.error(`[SONG] Selection ${choice} failed:`, err?.message || err);

		const errorLines = ['❌ 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐅𝐚𝐢𝐥𝐞𝐝 🎵'];
		if (err?.message && err.message.includes('All download sources failed')) {
			errorLines.push('𝐀𝐥𝐥 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐬𝐨𝐮𝐫𝐜𝐞𝐬 𝐟𝐚𝐢𝐥𝐞𝐝.');
			errorLines.push(String(err.message).replace('All download sources failed. ', '').slice(0, 180));
			errorLines.push('𝐓𝐫𝐲 *.𝐬𝐨𝐧𝐠* 𝐰𝐢𝐭𝐡 𝐚𝐧𝐨𝐭𝐡𝐞𝐫 𝐭𝐢𝐭𝐥𝐞.');
		} else if (err?.response?.status === 451 || err?.status === 451) {
			errorLines.push('𝐂𝐨𝐧𝐭𝐞𝐧𝐭 𝐮𝐧𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 (𝟒𝟓𝟏).');
		} else {
			errorLines.push('𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐬𝐞𝐧𝐝 𝐬𝐞𝐥𝐞𝐜𝐭𝐞𝐝 𝐬𝐨𝐧𝐠 𝐦𝐞𝐝𝐢𝐚.');
			errorLines.push('𝐓𝐫𝐲 𝐫𝐮𝐧𝐧𝐢𝐧𝐠 *.𝐬𝐨𝐧𝐠* 𝐚𝐠𝐚𝐢𝐧.');
		}

		try {
			await sock.sendMessage(chatId, {
				text: formatSongBanner(errorLines, '⚠️ 𝐏𝐋𝐀𝐘𝐄𝐑 𝐄𝐑𝐑𝐎𝐑')
			}, { quoted: message });
		} catch (sendErr) {
			console.error('[SONG] Selection error reply failed:', sendErr?.message || sendErr);
		}
		return true;
	}

	return false;
}

async function songCommand(sock, chatId, message) {
	try {
		if (!sock || !chatId || !message) return;

		const msgId = message?.key?.id;
		if (msgId) {
			if (processedMessages.has(msgId)) return;
			processedMessages.add(msgId);
			setTimeout(() => processedMessages.delete(msgId), 5 * 60 * 1000);
		}

		if (['1', '2', '3', '4'].includes(getChoice(message, 'song'))) {
			const handled = await handleSongReply(sock, chatId, message);
			if (handled) return;
		}

		// ".song <title/link>" and replying ".song" to a link/title both work
		const query = getCommandArg(message);

		if (!query) {
			await sock.sendMessage(chatId, {
				text: formatSongBanner([
					'⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐬𝐨𝐧𝐠 <𝐭𝐢𝐭𝐥𝐞 𝐨𝐫 𝐘𝐨𝐮𝐓𝐮𝐛𝐞 𝐥𝐢𝐧𝐤>* 🎶',
					'𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐬𝐨𝐧𝐠 𝐬𝐡𝐚𝐩𝐞 𝐨𝐟 𝐲𝐨𝐮* 🎵'
				], '🎶 𝐌𝐔𝐒𝐈𝐂 𝐒𝐓𝐔𝐃𝐈𝐎')
			}, { quoted: message });
			return;
		}

		let video;
	let alternates = [];
		if (query.includes('youtube.com') || query.includes('youtu.be')) {
			video = { url: query, title: 'YouTube Track', timestamp: 'N/A', thumbnail: '' };
		} else {
			const search = await yts(query);
			if (!search || !Array.isArray(search.videos) || !search.videos.length) {
				await sock.sendMessage(chatId, {
					text: formatSongBanner([
						'❌ 𝐍𝐨 𝐓𝐫𝐚𝐜𝐤𝐬 𝐅𝐨𝐮𝐧𝐝 🎵',
						`𝐐𝐮𝐞𝐫𝐲 : ${query}`
					], '🎶 𝐌𝐔𝐒𝐈𝐂 𝐒𝐓𝐔𝐃𝐈𝐎')
				}, { quoted: message });
				return;
			}
			video = search.videos[0];
			alternates = search.videos.slice(1, 5);
		}

		if (message?.key) {
			try {
				await sock.sendMessage(chatId, {
					react: { text: '🎶', key: message.key }
				});
			} catch {
				// Ignore reaction errors
			}
		}

		let coverBuffer = null;
		if (video.thumbnail) {
			try {
				const coverRes = await downloadBuffer(video.thumbnail, 20000, 10 * 1024 * 1024);
				if (Buffer.isBuffer(coverRes.buffer) && coverRes.buffer.length > 512) {
					coverBuffer = coverRes.buffer;
				}
			} catch (_) {}
		}

		const sentMenu = await sendOptionMenu(sock, chatId, {
			image: coverBuffer,
			text: [
				'🎶 Now Queued',
				`Track : ${video.title || 'Unknown Title'}`,
				`Artist : ${video.author?.name || 'YouTube Artist'}`,
				`Duration : ${video.timestamp || 'N/A'}`,
				'Tap an option below:'
			].join('\n'),
			options: [
				{ id: 'song:1', title: '🎧 Audio MP3' },
				{ id: 'song:2', title: '📁 Audio File' },
				{ id: 'song:3', title: '🎙️ Voice Note' },
				spotifyPlayerOption('song')
			],
			quoted: message
		});

		const senderId = getSenderId(message);
		const key = getSelectionKey(chatId, senderId);
		pendingSongSelections.set(key, {
			video,
			alternates,
			menuMessageId: sentMenu?.key?.id || null,
			createdAt: Date.now()
		});
	} catch (error) {
		console.error('[SONG] Command Error:', error?.message || error);
		try {
			await sock.sendMessage(chatId, {
				text: formatSongBanner([
					'❌ 𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐩𝐫𝐨𝐜𝐞𝐬𝐬 𝐲𝐨𝐮𝐫 𝐬𝐨𝐧𝐠 𝐫𝐞𝐪𝐮𝐞𝐬𝐭. 🎵',
					'𝐏𝐥𝐞𝐚𝐬𝐞 𝐭𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐬𝐡𝐨𝐫𝐭𝐥𝐲.'
				], '⚠️ 𝐏𝐋𝐀𝐘𝐄𝐑 𝐄𝐑𝐑𝐎𝐑')
			}, { quoted: message });
		} catch (sendErr) {
			console.error('[SONG] error reply failed:', sendErr?.message || sendErr);
		}
	}
}

module.exports = songCommand;
module.exports.handleSongReply = handleSongReply;
