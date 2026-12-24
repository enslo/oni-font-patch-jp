// Reads and writes PNG images in grayscale. A canvas holds the amount of ink of each pixel, from 0 to 1.
const fs = require('fs');
const zlib = require('zlib');

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

class Canvas {
    constructor(width, height) {
        this.width = width;
        this.height = height;
        this.data = new Float32Array(width * height);
    }

    get(x, y) {
        return x < 0 || y < 0 || x >= this.width || y >= this.height ? 0 : this.data[(y * this.width) + x];
    }

    /** Keeps the larger value, to overlay ink on ink. */
    add(x, y, value) {
        if (x >= 0 && y >= 0 && x < this.width && y < this.height) {
            const i = (y * this.width) + x;
            this.data[i] = Math.max(this.data[i], value);
        }
    }
}

function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, checksum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    checksum.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([length, body, checksum]);
}

function writePng(path, canvas) {
    const { width, height, data } = canvas;
    const raw = Buffer.alloc((width + 1) * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            raw[(y * (width + 1)) + 1 + x] = 255 - Math.round(Math.min(1, Math.max(0, data[(y * width) + x])) * 255);
        }
    }

    const header = Buffer.alloc(13);
    header.writeUInt32BE(width, 0);
    header.writeUInt32BE(height, 4);
    header[8] = 8;
    fs.writeFileSync(path, Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

function readPng(path) {
    const file = fs.readFileSync(path);
    const parts = [];
    let header, palette;
    for (let position = 8; position < file.length;) {
        const length = file.readUInt32BE(position);
        const type = file.toString('latin1', position + 4, position + 8);
        const data = file.subarray(position + 8, position + 8 + length);
        header = type === 'IHDR' ? data : header;
        palette = type === 'PLTE' ? data : palette;
        if (type === 'IDAT') {
            parts.push(data);
        }

        position += length + 12;
    }

    const [width, height, depth, color, interlace] = [header.readUInt32BE(0), header.readUInt32BE(4), header[8], header[9], header[12]];
    if (depth !== 8 || interlace !== 0) {
        throw new Error(`${path}: Only non-interlaced images with 8 bits per channel are supported.`);
    }

    const channels = CHANNELS[color];
    const stride = width * channels;
    const raw = zlib.inflateSync(Buffer.concat(parts));
    const pixels = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
        const filter = raw[y * (stride + 1)];
        for (let i = 0; i < stride; i++) {
            const left = i >= channels ? pixels[(y * stride) + i - channels] : 0;
            const up = y > 0 ? pixels[((y - 1) * stride) + i] : 0;
            const upLeft = i >= channels && y > 0 ? pixels[((y - 1) * stride) + i - channels] : 0;
            const estimate = left + up - upLeft;
            const [a, b, c] = [Math.abs(estimate - left), Math.abs(estimate - up), Math.abs(estimate - upLeft)];
            const paeth = a <= b && a <= c ? left : b <= c ? up : upLeft;
            pixels[(y * stride) + i] = raw[(y * (stride + 1)) + 1 + i] + [0, left, up, (left + up) >> 1, paeth][filter];
        }
    }

    const canvas = new Canvas(width, height);
    for (let i = 0; i < width * height; i++) {
        const p = i * channels;
        const rgb = color === 3 ? palette.subarray(pixels[p] * 3, (pixels[p] * 3) + 3) : color >= 2 && color !== 4 ? pixels.subarray(p, p + 3) : [pixels[p]];
        const alpha = color === 4 || color === 6 ? pixels[p + channels - 1] / 255 : 1;
        canvas.data[i] = (1 - (rgb.reduce((sum, value) => sum + value, 0) / rgb.length / 255)) * alpha;
    }

    return canvas;
}

module.exports = { Canvas, readPng, writePng };
