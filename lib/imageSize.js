/* Parse real pixel dimensions so WhatsApp shows the full image
 * instead of cropping / blurring the sides. */
function imageSize(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 24) return null;
    // PNG
    if (buf.readUInt32BE(0) === 0x89504e47) {
        return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }
    // GIF
    if (buf.toString('ascii', 0, 3) === 'GIF') {
        return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
    }
    // WebP
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
        const type = buf.toString('ascii', 12, 16);
        if (type === 'VP8X') {
            return {
                width: 1 + buf.readUIntLE(24, 3),
                height: 1 + buf.readUIntLE(27, 3)
            };
        }
        if (type === 'VP8 ') {
            return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
        }
        if (type === 'VP8L') {
            const b = buf.readUInt32LE(21);
            return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
        }
        return null;
    }
    // JPEG
    if (buf[0] === 0xff && buf[1] === 0xd8) {
        let off = 2;
        while (off + 9 < buf.length) {
            if (buf[off] !== 0xff) { off++; continue; }
            const marker = buf[off + 1];
            if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
                return { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) };
            }
            const len = buf.readUInt16BE(off + 2);
            if (len < 2) break;
            off += 2 + len;
        }
    }
    return null;
}
module.exports = { imageSize };
