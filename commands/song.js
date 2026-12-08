const axios = require('axios');
const yts = require('yt-search');
const fs = require('fs');
const path = require('path');
const { toAudio } = require('../lib/converter');
const settings = require('../settings');

const processedMessages = new Set();
const pendingSongSelections = new Map();

const SELECTION_TTL_MS = 3 * 60 * 1000;

const AXIOS_DEFAULTS = {
	timeout: 60000,
	maxRedirects: 5,
	headers: {
		'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
		'Accept': 'application/json, text/plain, */*'
	}
};

function formatSongBanner(lines, headerTag = '🎶 𝐌𝐔𝐒𝐈𝐂 𝐒𝐓𝐔𝐃𝐈𝐎') {
	const body = lines.map((line) => `✩ ${line}`).join('\n');
	return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┃ ${headerTag}
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function getMessageText(message) {
	const m = message?.message || {};
	return String(
		m.conversation ||
		m.extendedTextMessage?.text ||
		m.imageMessage?.caption ||
		m.videoMessage?.caption ||
		m.buttonsResponseMessage?.selectedButtonId ||
		m.templateButtonReplyMessage?.selectedId ||
		''
	).trim();
}

function normalizeChoiceNumber(rawText) {
	const cleaned = String(rawText || '').trim();
	const match = cleaned.match(/^[1-3](?:[.)\s]|$)/);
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
		payload.downloadURL ||
		payload.download_url ||
		payload.download ||
		payload.dl ||
		payload.audio ||
		payload.mp3 ||
		payload.url ||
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
	return payload.title || d.title || r.title || fallback;
}

function isLikelyHtmlOrJsonError(buf, contentType = '') {
	const ct = String(contentType || '').toLowerCase();
	if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) {
		return true;
	}
	const head = buf.slice(0, 64).toString('utf8').trimStart().toLowerCase();
	return head.startsWith('<!doctype') || head.startsWith('<html') || head.startsWith('{') || head.startsWith('[');
}

async function downloadBuffer(url, timeout = 90000, maxBytes = 100 * 1024 * 1024) {
	const response = await axios.get(url, {
		responseType: 'arraybuffer',
		timeout,
		maxContentLength: maxBytes,
		maxBodyLength: maxBytes,
		decompress: true,
		validateStatus: (s) => s >= 200 && s < 400,
		headers: {
			'User-Agent': AXIOS_DEFAULTS.headers['User-Agent'],
			'Accept': '*/*',
			'Accept-Encoding': 'identity',
			'Referer': 'https://www.youtube.com/'
		}
	});
	return {
		buffer: Buffer.from(response.data),
		contentType: String(response.headers?.['content-type'] || '').toLowerCase()
	};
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

	if (rawBuf.length > 1024 && !isLikelyHtmlOrJsonError(rawBuf, contentType)) {
		return {
			buffer: rawBuf,
			title: '',
			source: '𝐊𝐧𝐢𝐠𝐡𝐭𝐁𝐨𝐭'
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
		if (dlRes.buffer.length > 1024 && !isLikelyHtmlOrJsonError(dlRes.buffer, dlRes.contentType)) {
			return {
				buffer: dlRes.buffer,
				title: extractTitleFromPayload(parsed),
				source: '𝐊𝐧𝐢𝐠𝐡𝐭𝐁𝐨𝐭'
			};
		}
	}

	throw new Error('KnightBot API returned no valid audio or download URL');
}

async function fetchUrlEndpoint(name, sourceLabel, templateUrl, youtubeUrl) {
	const apiUrl = templateUrl.replace('{url}', encodeURIComponent(youtubeUrl));
	const res = await tryRequest(() => axios.get(apiUrl, AXIOS_DEFAULTS));
	const download = extractUrlFromPayload(res?.data);
	if (download && download.startsWith('http')) {
		const dlRes = await downloadBuffer(download, 90000);
		if (dlRes.buffer.length > 1024 && !isLikelyHtmlOrJsonError(dlRes.buffer, dlRes.contentType)) {
			return {
				buffer: dlRes.buffer,
				title: extractTitleFromPayload(res?.data),
				source: sourceLabel
			};
		}
	}
	throw new Error(`${name} returned no valid download URL`);
}

function detectAudioFormat(audioBuffer) {
	const firstBytes = audioBuffer.slice(0, 12);
	const hexSignature = firstBytes.toString('hex');
	const ftypBox = audioBuffer.length >= 8 ? audioBuffer.slice(4, 8).toString('ascii') : '';

	if (ftypBox === 'ftyp' || hexSignature.startsWith('000000')) {
		return {
			detectedFormat: 'M4A/MP4',
			actualMimetype: 'audio/mp4',
			fileExtension: 'm4a'
		};
	}

	if (
		audioBuffer.toString('ascii', 0, 3) === 'ID3' ||
		(audioBuffer.length >= 2 && audioBuffer[0] === 0xFF && (audioBuffer[1] & 0xE0) === 0xE0)
	) {
		return {
			detectedFormat: 'MP3',
			actualMimetype: 'audio/mpeg',
			fileExtension: 'mp3'
		};
	}

	if (audioBuffer.toString('ascii', 0, 4) === 'OggS') {
		return {
			detectedFormat: 'OGG/Opus',
			actualMimetype: 'audio/ogg; codecs=opus',
			fileExtension: 'ogg'
		};
	}

	if (audioBuffer.toString('ascii', 0, 4) === 'RIFF') {
		return {
			detectedFormat: 'WAV',
			actualMimetype: 'audio/wav',
			fileExtension: 'wav'
		};
	}

	return {
		detectedFormat: 'Unknown (defaulting to M4A)',
		actualMimetype: 'audio/mp4',
		fileExtension: 'm4a'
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
		{ name: 'KnightBot', run: () => getKnightBotAudio(video.url) },
		{
			name: 'EliteProTech',
			run: () => fetchUrlEndpoint(
				'EliteProTech',
				'𝐄𝐥𝐢𝐭𝐞𝐏𝐫𝐨𝐓𝐞𝐜𝐡',
				'https://eliteprotech-apis.zone.id/ytdown?url={url}&format=mp3',
				video.url
			)
		},
		{
			name: 'Okatsu',
			run: () => fetchUrlEndpoint(
				'Okatsu',
				'𝐎𝐤𝐚𝐭𝐬𝐮',
				'https://okatsu-rolezapiiz.vercel.app/downloader/ytmp3?url={url}',
				video.url
			)
		}
	];

	let audioResult = null;
	for (const source of sources) {
		try {
			const res = await source.run();
			if (res?.buffer && res.buffer.length > 0) {
				audioResult = res;
				break;
			}
		} catch (sourceErr) {
			const statusCode = sourceErr?.response?.status || sourceErr?.status;
			if (statusCode === 451) {
				console.log(`[SONG] Download blocked (451) from ${source.name}, trying next source...`);
			} else {
				console.log(`[SONG] ${source.name} failed:`, sourceErr?.message || sourceErr);
			}
		}
	}

	if (!audioResult?.buffer || audioResult.buffer.length === 0) {
		throw new Error('All download sources failed. The content may be unavailable or blocked in your region.');
	}

	const { detectedFormat, fileExtension } = detectAudioFormat(audioResult.buffer);

	let finalBuffer = audioResult.buffer;
	let finalMimetype = 'audio/mpeg';
	let finalExtension = 'mp3';

	if (targetMode === 'ptt') {
		if (fileExtension !== 'ogg') {
			try {
				finalBuffer = await toAudio(audioResult.buffer, 'ogg');
				if (!finalBuffer || finalBuffer.length === 0) {
					throw new Error('Voice note conversion returned empty buffer');
				}
			} catch (convErr) {
				console.warn('[SONG] OGG conversion failed, falling back to MP3 PTT:', convErr?.message || convErr);
				if (fileExtension !== 'mp3') {
					finalBuffer = await toAudio(audioResult.buffer, fileExtension);
				}
				finalMimetype = 'audio/mpeg';
				finalExtension = 'mp3';
			}
		}
		if (finalExtension === 'mp3' && fileExtension === 'ogg') {
			finalMimetype = 'audio/ogg; codecs=opus';
			finalExtension = 'ogg';
		} else if (detectAudioFormat(finalBuffer).fileExtension === 'ogg') {
			finalMimetype = 'audio/ogg; codecs=opus';
			finalExtension = 'ogg';
		}
	} else if (fileExtension !== 'mp3') {
		try {
			finalBuffer = await toAudio(audioResult.buffer, fileExtension);
			if (!finalBuffer || finalBuffer.length === 0) {
				throw new Error('Conversion returned empty buffer');
			}
			finalMimetype = 'audio/mpeg';
			finalExtension = 'mp3';
		} catch (convErr) {
			throw new Error(`Failed to convert ${detectedFormat} to MP3: ${convErr.message}`);
		}
	}

	cleanupTempAudioFiles();

	const title = audioResult.title || video.title || 'Song';
	const safeTitle = sanitizeFileName(title, 'song');

	return {
		buffer: finalBuffer,
		mimetype: finalMimetype,
		fileName: `${safeTitle}.${finalExtension}`,
		title,
		duration: video.timestamp || 'N/A',
		thumbnail: video.thumbnail || '',
		url: video.url,
		source: audioResult.source || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃'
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
			if (!latestEntry || entryVal.createdAt > latestEntry.entryVal.createdAt) {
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

	const rawText = getMessageText(message);
	const choice = normalizeChoiceNumber(rawText);
	if (!['1', '2', '3'].includes(choice)) {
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

	const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';
	const { video } = selection;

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
		const audioInfo = await resolveSongAudio(video, targetMode);
		const contextInfo = {
			forwardingScore: 1,
			isForwarded: true,
			forwardedNewsletterMessageInfo: {
				newsletterJid: '',
				newsletterName: botName,
				serverMessageId: -1
			}
		};

		if (choice === '1') {
			await sock.sendMessage(chatId, {
				audio: audioInfo.buffer,
				mimetype: audioInfo.mimetype,
				fileName: audioInfo.fileName,
				ptt: false,
				contextInfo
			}, { quoted: message });

			await sock.sendMessage(chatId, {
				text: formatSongBanner([
					'🎧 𝐌𝐏𝟑 𝐀𝐮𝐝𝐢𝐨 𝐃𝐞𝐥𝐢𝐯𝐞𝐫𝐞𝐝',
					`𝐓𝐫𝐚𝐜𝐤   : ${audioInfo.title}`,
					`𝐃𝐮𝐫𝐚𝐭𝐢𝐨𝐧 : ${audioInfo.duration}`,
					`𝐒𝐨𝐮𝐫𝐜𝐞 : ${audioInfo.source}`
				], '🎧 𝐀𝐔𝐃𝐈𝐎 𝐏𝐋𝐀𝐘𝐄𝐑')
			}, { quoted: message });

			return true;
		}

		if (choice === '2') {
			await sock.sendMessage(chatId, {
				document: audioInfo.buffer,
				mimetype: audioInfo.mimetype,
				fileName: audioInfo.fileName,
				contextInfo
			}, { quoted: message });

			await sock.sendMessage(chatId, {
				text: formatSongBanner([
					'💿 𝐀𝐮𝐝𝐢𝐨 𝐅𝐢𝐥𝐞 𝐒𝐚𝐯𝐞𝐝',
					`𝐓𝐫𝐚𝐜𝐤   : ${audioInfo.title}`,
					`𝐅𝐢𝐥𝐞     : ${audioInfo.fileName}`,
					`𝐒𝐨𝐮𝐫𝐜𝐞 : ${audioInfo.source}`
				], '💿 𝐌𝐔𝐒𝐈𝐂 𝐕𝐀𝐔𝐋𝐓')
			}, { quoted: message });

			return true;
		}

		if (choice === '3') {
			await sock.sendMessage(chatId, {
				audio: audioInfo.buffer,
				mimetype: audioInfo.mimetype,
				fileName: audioInfo.fileName,
				ptt: true,
				contextInfo
			}, { quoted: message });

			await sock.sendMessage(chatId, {
				text: formatSongBanner([
					'🎙️ 𝐕𝐨𝐢𝐜𝐞 𝐍𝐨𝐭𝐞 𝐏𝐥𝐚𝐲𝐞𝐝',
					`𝐓𝐫𝐚𝐜𝐤   : ${audioInfo.title}`,
					`𝐃𝐮𝐫𝐚𝐭𝐢𝐨𝐧 : ${audioInfo.duration}`,
					`𝐒𝐨𝐮𝐫𝐜𝐞 : ${audioInfo.source}`
				], '🎙️ 𝐕𝐎𝐈𝐂𝐄 𝐍𝐎𝐓𝐄')
			}, { quoted: message });

			return true;
		}
	} catch (err) {
		console.error(`[SONG] Selection ${choice} failed:`, err?.message || err);

		const errorLines = ['❌ 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐅𝐚𝐢𝐥𝐞𝐝'];
		if (err?.message && err.message.includes('blocked')) {
			errorLines.push('𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐛𝐥𝐨𝐜𝐤𝐞𝐝 𝐢𝐧 𝐲𝐨𝐮𝐫 𝐫𝐞𝐠𝐢𝐨𝐧 𝐨𝐫 𝐛𝐲 𝐫𝐞𝐬𝐭𝐫𝐢𝐜𝐭𝐢𝐨𝐧𝐬.');
		} else if (err?.response?.status === 451 || err?.status === 451) {
			errorLines.push('𝐂𝐨𝐧𝐭𝐞𝐧𝐭 𝐮𝐧𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 (𝟒𝟓𝟏).');
		} else if (err?.message && err.message.includes('All download sources failed')) {
			errorLines.push('𝐀𝐥𝐥 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐬𝐨𝐮𝐫𝐜𝐞𝐬 𝐟𝐚𝐢𝐥𝐞𝐝.');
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

		const rawText = getMessageText(message);
		const trimmed = rawText.trim();

		// If user sends 1, 2, or 3, check active Song menu selections first
		const choice = normalizeChoiceNumber(trimmed);
		if (['1', '2', '3'].includes(choice)) {
			const handled = await handleSongReply(sock, chatId, message);
			if (handled) return;
		}

		const used = trimmed ? trimmed.split(/\s+/)[0] : '.song';
		const query = trimmed.slice(used.length).trim();

		if (!query) {
			await sock.sendMessage(chatId, {
				text: formatSongBanner([
					'⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐬𝐨𝐧𝐠 <𝐭𝐢𝐭𝐥𝐞 𝐨𝐫 𝐘𝐨𝐮𝐓𝐮𝐛𝐞 𝐥𝐢𝐧𝐤>*',
					'𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐬𝐨𝐧𝐠 𝐬𝐡𝐚𝐩𝐞 𝐨𝐟 𝐲𝐨𝐮*'
				], '🎶 𝐌𝐔𝐒𝐈𝐂 𝐒𝐓𝐔𝐃𝐈𝐎')
			}, { quoted: message });
			return;
		}

		let video;
		if (query.includes('youtube.com') || query.includes('youtu.be')) {
			video = { url: query, title: 'YouTube Track', timestamp: 'N/A', thumbnail: '' };
		} else {
			const search = await yts(query);
			if (!search || !Array.isArray(search.videos) || !search.videos.length) {
				await sock.sendMessage(chatId, {
					text: formatSongBanner([
						'❌ 𝐍𝐨 𝐓𝐫𝐚𝐜𝐤𝐬 𝐅𝐨𝐮𝐧𝐝',
						`𝐐𝐮𝐞𝐫𝐲 : ${query}`
					], '🎶 𝐌𝐔𝐒𝐈𝐂 𝐒𝐓𝐔𝐃𝐈𝐎')
				}, { quoted: message });
				return;
			}
			video = search.videos[0];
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

		const menuText = formatSongBanner([
			`♪ 𝐓𝐫𝐚𝐜𝐤 : ${video.title || 'Unknown Title'}`,
			`⏱ 𝐋𝐞𝐧𝐠𝐭𝐡 : ${video.timestamp || 'N/A'}`,
			'𝟏 · 🎧 𝐀𝐮𝐝𝐢𝐨 𝐌𝐏𝟑',
			'𝟐 · 💿 𝐀𝐮𝐝𝐢𝐨 𝐅𝐢𝐥𝐞 / 𝐃𝐨𝐜',
			'𝟑 · 🎙️ 𝐕𝐨𝐢𝐜𝐞 𝐍𝐨𝐭𝐞 (𝐏𝐓𝐓)',
			'𝐑𝐞𝐩𝐥𝐲 𝐰𝐢𝐭𝐡 𝟏, 𝟐, 𝐨𝐫 𝟑 (𝟑 𝐦𝐢𝐧𝐬)'
		], '🎶 𝐍𝐎𝐖 𝐐𝐔𝐄𝐔𝐄𝐃');

		let sentMenu = null;
		if (video.thumbnail) {
			try {
				const coverRes = await downloadBuffer(video.thumbnail, 20000, 10 * 1024 * 1024);
				if (Buffer.isBuffer(coverRes.buffer) && coverRes.buffer.length > 512) {
					sentMenu = await sock.sendMessage(chatId, {
						image: coverRes.buffer,
						caption: menuText
					}, { quoted: message });
				}
			} catch (coverErr) {
				console.warn('[SONG] Cover preview download failed:', coverErr?.message || coverErr);
			}
		}

		if (!sentMenu) {
			sentMenu = await sock.sendMessage(chatId, {
				text: menuText
			}, { quoted: message });
		}

		const senderId = getSenderId(message);
		const key = getSelectionKey(chatId, senderId);
		pendingSongSelections.set(key, {
			video,
			menuMessageId: sentMenu?.key?.id || null,
			createdAt: Date.now()
		});
	} catch (error) {
		console.error('[SONG] Command Error:', error?.message || error);
		try {
			await sock.sendMessage(chatId, {
				text: formatSongBanner([
					'❌ 𝐂𝐨𝐮𝐥𝐝 𝐧𝐨𝐭 𝐩𝐫𝐨𝐜𝐞𝐬𝐬 𝐲𝐨𝐮𝐫 𝐬𝐨𝐧𝐠 𝐫𝐞𝐪𝐮𝐞𝐬𝐭.',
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
