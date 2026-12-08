const axios = require('axios');
const yts = require('yt-search');
const fs = require('fs');
const path = require('path');
const { toAudio } = require('../lib/converter');
const settings = require('../settings');

const AXIOS_DEFAULTS = {
	timeout: 60000,
	headers: {
		'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
		'Accept': 'application/json, text/plain, */*'
	}
};

function formatSongBanner(lines) {
	const body = lines.map((line) => `✩ ${line}`).join('\n');
	return `
┏━━━━━━━━━━━━━❥❥❥
┃ ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
┗━━━━━━━━━━━━━❥❥❥

${body}

🚘 ❄️🌹𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃🌹❄️
`.trim();
}

function extractMessageText(message) {
	const msg = message?.message || {};
	return String(
		msg.conversation ||
		msg.extendedTextMessage?.text ||
		msg.imageMessage?.caption ||
		msg.videoMessage?.caption ||
		''
	).trim();
}

function sanitizeFileName(name, fallback = 'song') {
	const cleaned = String(name || fallback)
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
				await new Promise(r => setTimeout(r, 1000 * attempt));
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

async function downloadAudioBuffer(audioUrl) {
	const headers = {
		'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
		'Accept': '*/*',
		'Accept-Encoding': 'identity',
		'Referer': 'https://www.youtube.com/'
	};

	const audioResponse = await axios.get(audioUrl, {
		responseType: 'arraybuffer',
		timeout: 90000,
		maxContentLength: Infinity,
		maxBodyLength: Infinity,
		decompress: true,
		validateStatus: s => s >= 200 && s < 400,
		headers
	});

	const buf = Buffer.from(audioResponse.data);
	const contentType = audioResponse.headers?.['content-type'] || '';
	if (buf && buf.length > 1024 && !isLikelyHtmlOrJsonError(buf, contentType)) {
		return buf;
	}

	throw new Error(`Invalid audio payload (size=${buf?.length || 0}, type=${contentType || 'unknown'})`);
}

// KnightBot API - Primary
async function getKnightBotAudio(youtubeUrl) {
	const apiKey = settings.knightApiKey || 'knight';
	const apiUrl = `https://knightbotapi.stream/api/download?apikey=${encodeURIComponent(apiKey)}&type=mp3&url=${encodeURIComponent(youtubeUrl)}`;
	const res = await tryRequest(() => axios.get(apiUrl, {
		...AXIOS_DEFAULTS,
		responseType: 'arraybuffer'
	}));

	const rawBuf = Buffer.from(res.data || '');
	const contentType = String(res.headers?.['content-type'] || '').toLowerCase();

	// Case 1: API returned raw audio bytes directly
	if (rawBuf.length > 1024 && !isLikelyHtmlOrJsonError(rawBuf, contentType)) {
		return {
			buffer: rawBuf,
			title: ''
		};
	}

	// Case 2: API returned JSON containing a download link
	let parsed = null;
	try {
		parsed = JSON.parse(rawBuf.toString('utf8'));
	} catch {
		parsed = null;
	}

	const download = extractUrlFromPayload(parsed);
	if (download && download.startsWith('http')) {
		const buf = await downloadAudioBuffer(download);
		return {
			buffer: buf,
			title: extractTitleFromPayload(parsed)
		};
	}

	throw new Error('KnightBot API returned no valid audio or download URL');
}

async function fetchUrlEndpoint(name, templateUrl, youtubeUrl) {
	const apiUrl = templateUrl.replace('{url}', encodeURIComponent(youtubeUrl));
	const res = await tryRequest(() => axios.get(apiUrl, AXIOS_DEFAULTS));
	const download = extractUrlFromPayload(res?.data);
	if (download && download.startsWith('http')) {
		const buf = await downloadAudioBuffer(download);
		return {
			buffer: buf,
			title: extractTitleFromPayload(res?.data)
		};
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
					if (file.endsWith('.mp3') || file.endsWith('.m4a') || /^\d+\.(mp3|m4a)$/.test(file)) {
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

async function songCommand(sock, chatId, message) {
	const botName = settings.botName || '𝐓𝐑𝐄𝐒𝐅𝐎𝐑-𝐗𝐃';

	try {
		if (!sock || !chatId || !message) return;

		const rawText = extractMessageText(message);
		const used = rawText ? rawText.split(/\s+/)[0] : '.song';
		const query = rawText.slice(used.length).trim();

		if (!query) {
			await sock.sendMessage(chatId, {
				text: formatSongBanner([
					'⚠️ 𝐔𝐬𝐚𝐠𝐞 : *.𝐬𝐨𝐧𝐠 <𝐬𝐨𝐧𝐠 𝐧𝐚𝐦𝐞 𝐨𝐫 𝐘𝐨𝐮𝐓𝐮𝐛𝐞 𝐥𝐢𝐧𝐤>*',
					'𝐄𝐱𝐚𝐦𝐩𝐥𝐞 : *.𝐬𝐨𝐧𝐠 𝐬𝐡𝐚𝐩𝐞 𝐨𝐟 𝐲𝐨𝐮*'
				])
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
						'❌ 𝐍𝐨 𝐑𝐞𝐬𝐮𝐥𝐭𝐬 𝐅𝐨𝐮𝐧𝐝',
						`𝐐𝐮𝐞𝐫𝐲 : ${query}`
					])
				}, { quoted: message });
				return;
			}
			video = search.videos[0];
		}

		const statusBanner = formatSongBanner([
			'🎵 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝𝐢𝐧𝐠 𝐒𝐨𝐧𝐠',
			`𝐓𝐢𝐭𝐥𝐞     : ${video.title || 'Unknown Title'}`,
			`𝐃𝐮𝐫𝐚𝐭𝐢𝐨𝐧 : ${video.timestamp || 'N/A'}`
		]);

		if (video.thumbnail) {
			try {
				await sock.sendMessage(chatId, {
					image: { url: video.thumbnail },
					caption: statusBanner
				}, { quoted: message });
			} catch (thumbErr) {
				console.warn('[SONG] thumbnail send failed, falling back to text:', thumbErr?.message || thumbErr);
				await sock.sendMessage(chatId, { text: statusBanner }, { quoted: message });
			}
		} else {
			await sock.sendMessage(chatId, { text: statusBanner }, { quoted: message });
		}

		let audioResult = null;
		const sources = [
			{ name: 'KnightBot', run: () => getKnightBotAudio(video.url) },
			{
				name: 'EliteProTech',
				run: () => fetchUrlEndpoint(
					'EliteProTech',
					'https://eliteprotech-apis.zone.id/ytdown?url={url}&format=mp3',
					video.url
				)
			},
			{
				name: 'Okatsu',
				run: () => fetchUrlEndpoint(
					'Okatsu',
					'https://okatsu-rolezapiiz.vercel.app/downloader/ytmp3?url={url}',
					video.url
				)
			}
		];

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

		const audioBuffer = audioResult.buffer;
		const { detectedFormat, fileExtension } = detectAudioFormat(audioBuffer);

		let finalBuffer = audioBuffer;
		let finalMimetype = 'audio/mpeg';
		let finalExtension = 'mp3';

		if (fileExtension !== 'mp3') {
			try {
				finalBuffer = await toAudio(audioBuffer, fileExtension);
				if (!finalBuffer || finalBuffer.length === 0) {
					throw new Error('Conversion returned empty buffer');
				}
				finalMimetype = 'audio/mpeg';
				finalExtension = 'mp3';
			} catch (convErr) {
				throw new Error(`Failed to convert ${detectedFormat} to MP3: ${convErr.message}`);
			}
		}

		const safeTitle = sanitizeFileName(audioResult.title || video.title || 'song', 'song');
		await sock.sendMessage(chatId, {
			audio: finalBuffer,
			mimetype: finalMimetype,
			fileName: `${safeTitle}.${finalExtension}`,
			ptt: false,
			contextInfo: {
				forwardingScore: 1,
				isForwarded: true,
				forwardedNewsletterMessageInfo: {
					newsletterJid: '',
					newsletterName: botName,
					serverMessageId: -1
				}
			}
		}, { quoted: message });

		cleanupTempAudioFiles();
	} catch (err) {
		console.error('[SONG] command error:', err?.message || err);

		const errorLines = ['❌ 𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐅𝐚𝐢𝐥𝐞𝐝'];
		if (err?.message && err.message.includes('blocked')) {
			errorLines.push('𝐃𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐛𝐥𝐨𝐜𝐤𝐞𝐝 𝐢𝐧 𝐲𝐨𝐮𝐫 𝐫𝐞𝐠𝐢𝐨𝐧 𝐨𝐫 𝐛𝐲 𝐫𝐞𝐬𝐭𝐫𝐢𝐜𝐭𝐢𝐨𝐧𝐬.');
		} else if (err?.response?.status === 451 || err?.status === 451) {
			errorLines.push('𝐂𝐨𝐧𝐭𝐞𝐧𝐭 𝐮𝐧𝐚𝐯𝐚𝐢𝐥𝐚𝐛𝐥𝐞 (𝟒𝟓𝟏).');
		} else if (err?.message && err.message.includes('All download sources failed')) {
			errorLines.push('𝐀𝐥𝐥 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐬𝐨𝐮𝐫𝐜𝐞𝐬 𝐟𝐚𝐢𝐥𝐞𝐝.');
		} else {
			errorLines.push('𝐅𝐚𝐢𝐥𝐞𝐝 𝐭𝐨 𝐝𝐨𝐰𝐧𝐥𝐨𝐚𝐝 𝐬𝐨𝐧𝐠. 𝐓𝐫𝐲 𝐚𝐠𝐚𝐢𝐧 𝐥𝐚𝐭𝐞𝐫.');
		}

		try {
			await sock.sendMessage(chatId, {
				text: formatSongBanner(errorLines)
			}, { quoted: message });
		} catch (sendErr) {
			console.error('[SONG] error reply failed:', sendErr?.message || sendErr);
		}
	}
}

module.exports = songCommand;
