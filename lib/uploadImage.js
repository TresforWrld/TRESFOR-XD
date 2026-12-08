const fetch = require('node-fetch');
const FormData = require('form-data');
const FileType = require('file-type');
const fs = require('fs');
const path = require('path');

async function parseJsonSafe(response) {
    const rawText = await response.text();
    try {
        return { ok: true, data: JSON.parse(rawText), rawText };
    } catch (_) {
        return { ok: false, data: null, rawText };
    }
}

/**
 * Upload image buffer to qu.ax with fallback to telegra.ph and catbox.moe
 * @param {Buffer} buffer File Buffer
 * @return {Promise<string>}
 */
async function uploadImage(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
        throw new Error('Invalid or empty image buffer');
    }

    const tmpDir = path.join(process.cwd(), 'tmp');
    if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
    }

    const fileType = await FileType.fromBuffer(buffer);
    const { ext, mime } = fileType || { ext: 'png', mime: 'image/png' };
    const tempFile = path.join(tmpDir, `temp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`);

    fs.writeFileSync(tempFile, buffer);

    try {
        // 1. Try qu.ax
        try {
            const form = new FormData();
            form.append('files[]', fs.createReadStream(tempFile), {
                filename: `upload.${ext}`,
                contentType: mime
            });

            const response = await fetch('https://qu.ax/upload.php', {
                method: 'POST',
                body: form,
                headers: {
                    ...form.getHeaders(),
                    'User-Agent': 'Mozilla/5.0'
                }
            });

            const parsed = await parseJsonSafe(response);
            const quaxUrl =
                parsed.data?.files?.[0]?.url ||
                parsed.data?.data?.url ||
                parsed.data?.url;

            if (response.ok && typeof quaxUrl === 'string' && /^https?:\/\//i.test(quaxUrl)) {
                return quaxUrl.trim();
            }
        } catch (quaxErr) {
            console.warn('[uploadImage] qu.ax failed:', quaxErr?.message || quaxErr);
        }

        // 2. Fallback to telegra.ph
        try {
            const telegraphForm = new FormData();
            telegraphForm.append('file', fs.createReadStream(tempFile), {
                filename: `upload.${ext}`,
                contentType: mime
            });

            const telegraphResponse = await fetch('https://telegra.ph/upload', {
                method: 'POST',
                body: telegraphForm,
                headers: {
                    ...telegraphForm.getHeaders(),
                    'User-Agent': 'Mozilla/5.0'
                }
            });

            const parsedTelegraph = await parseJsonSafe(telegraphResponse);
            const src = Array.isArray(parsedTelegraph.data) ? parsedTelegraph.data[0]?.src : null;

            if (telegraphResponse.ok && typeof src === 'string' && src.length > 0) {
                return `https://telegra.ph${src.startsWith('/') ? src : `/${src}`}`;
            }
        } catch (telegraphErr) {
            console.warn('[uploadImage] telegra.ph failed:', telegraphErr?.message || telegraphErr);
        }

        // 3. Fallback to catbox.moe
        try {
            const catboxForm = new FormData();
            catboxForm.append('reqtype', 'fileupload');
            catboxForm.append('fileToUpload', fs.createReadStream(tempFile), {
                filename: `upload.${ext}`,
                contentType: mime
            });

            const catboxResponse = await fetch('https://catbox.moe/user/api.php', {
                method: 'POST',
                body: catboxForm,
                headers: {
                    ...catboxForm.getHeaders(),
                    'User-Agent': 'Mozilla/5.0'
                }
            });

            const catboxText = (await catboxResponse.text()).trim();
            if (catboxResponse.ok && /^https?:\/\//i.test(catboxText)) {
                return catboxText;
            }
        } catch (catboxErr) {
            console.warn('[uploadImage] catbox.moe failed:', catboxErr?.message || catboxErr);
        }

        throw new Error('Failed to upload image to all configured hosts');
    } catch (error) {
        console.error('Upload error:', error);
        throw error;
    } finally {
        try {
            if (fs.existsSync(tempFile)) {
                fs.unlinkSync(tempFile);
            }
        } catch (_) {
            // Ignore cleanup failure
        }
    }
}

module.exports = { uploadImage };
