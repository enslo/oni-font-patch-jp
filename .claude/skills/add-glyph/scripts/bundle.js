// Reads the legacy TextMesh Pro font assets in an asset bundle, without Unity.
const fs = require('fs');
const { execFileSync } = require('child_process');

const MONO_BEHAVIOUR = 114;

/** Unpacks an asset bundle (UnityFS). Returns the files in it by name. */
function readBundle(path) {
    const buffer = fs.readFileSync(path);
    let position = 0;
    const string = () => {
        const end = buffer.indexOf(0, position);
        const value = buffer.toString('utf8', position, end);
        position = end + 1;
        return value;
    };
    const uint32 = () => buffer.readUInt32BE((position += 4) - 4);

    if (string() !== 'UnityFS') {
        throw new Error(`${path} is not an asset bundle.`);
    }

    position += 4; // Format version
    string();
    string();
    position += 8; // File size
    const [compressedSize, size, flags] = [uint32(), uint32(), uint32()];
    const infoAtEnd = (flags & 0x80) !== 0;
    const infoStart = infoAtEnd ? buffer.length - compressedSize : position;
    const info = decompress(buffer.subarray(infoStart, infoStart + compressedSize), size, flags & 0x3f);
    position = infoAtEnd ? position : infoStart + compressedSize;

    const blocks = [];
    let cursor = 16; // Hash
    const blockCount = info.readInt32BE(cursor);
    cursor += 4;
    for (let i = 0; i < blockCount; i++, cursor += 10) {
        const packed = info.readUInt32BE(cursor + 4);
        blocks.push(decompress(buffer.subarray(position, position + packed), info.readUInt32BE(cursor), info.readUInt16BE(cursor + 8) & 0x3f));
        position += packed;
    }

    const data = Buffer.concat(blocks);
    const files = new Map();
    const fileCount = info.readInt32BE(cursor);
    cursor += 4;
    for (let i = 0; i < fileCount; i++) {
        const offset = Number(info.readBigInt64BE(cursor));
        const length = Number(info.readBigInt64BE(cursor + 8));
        const end = info.indexOf(0, cursor + 20);
        files.set(info.toString('utf8', cursor + 20, end), data.subarray(offset, offset + length));
        cursor = end + 1;
    }

    return files;
}

function decompress(source, size, method) {
    if (method === 0) {
        return source;
    }

    if (method === 2 || method === 3) {
        return decompressLz4(source, size);
    }

    // Unity omits the uncompressed size, which the header of an .lzma file has after the 5 bytes of properties.
    const header = Buffer.alloc(13);
    source.copy(header, 0, 0, 5);
    header.writeBigUInt64LE(BigInt(size), 5);
    return execFileSync('xz', ['--format=lzma', '--decompress', '--stdout'], {
        input: Buffer.concat([header, source.subarray(5)]),
        maxBuffer: 1 << 30,
    });
}

function decompressLz4(source, size) {
    const output = Buffer.alloc(size);
    let [position, end] = [0, 0];
    const extended = length => {
        for (let next = length === 15 ? 255 : 0; next === 255;) {
            next = source[position++];
            length += next;
        }

        return length;
    };

    while (position < source.length) {
        const token = source[position++];
        const literals = extended(token >> 4);
        source.copy(output, end, position, position + literals);
        position += literals;
        end += literals;
        if (position >= source.length) {
            break;
        }

        const distance = source.readUInt16LE(position);
        position += 2;
        const matchEnd = end + extended(token & 15) + 4;
        for (; end < matchEnd; end++) {
            output[end] = output[end - distance];
        }
    }

    return output;
}

/** Lists the objects in a serialized file. */
function readObjects(file) {
    const dataOffset = file.readUInt32BE(12);
    let position = file.indexOf(0, 20) + 1; // Header and Unity version
    position += 4; // Platform
    const hasTypeTree = file[position++] !== 0;

    const classIds = [];
    const typeCount = file.readInt32LE(position);
    position += 4;
    for (let i = 0; i < typeCount; i++) {
        const classId = file.readInt32LE(position);
        classIds.push(classId);
        position += 7 + (classId === MONO_BEHAVIOUR ? 32 : 16);
        if (hasTypeTree) {
            position += 8 + (file.readInt32LE(position) * 24) + file.readInt32LE(position + 4);
        }
    }

    const objects = new Map();
    const objectCount = file.readInt32LE(position);
    position += 4;
    for (let i = 0; i < objectCount; i++) {
        position = align(position);
        const start = dataOffset + file.readUInt32LE(position + 8);
        objects.set(file.readBigInt64LE(position), {
            classId: classIds[file.readInt32LE(position + 16)],
            data: file.subarray(start, start + file.readUInt32LE(position + 12)),
        });
        position += 20;
    }

    return objects;
}

const align = position => (position + 3) & ~3;

/** Loads the font assets in a bundle, by name. */
function loadFonts(path) {
    const files = readBundle(path);
    const objects = readObjects([...files].find(([name]) => !name.endsWith('.resS'))[1]);
    const fonts = new Map();

    for (const { classId, data } of objects.values()) {
        if (classId !== MONO_BEHAVIOUR) {
            continue;
        }

        let position = 28; // m_GameObject, m_Enabled and m_Script
        const string = () => {
            const length = data.readInt32LE(position);
            const value = data.toString('utf8', position + 4, position + 4 + length);
            position = align(position + 4 + length);
            return value;
        };

        const name = string();
        position += 24; // hashCode, material, materialHashCode and fontAssetType
        string(); // m_fontInfo.Name
        const face = index => data.readFloatLE(position + (index * 4));
        const [ascender, padding, atlasWidth, atlasHeight] = [face(5), face(17), face(18), face(19)];
        const texture = objects.get(data.readBigInt64LE(position + 84));
        position += 92;

        const glyphs = new Map();
        const count = data.readInt32LE(position);
        position += 4;
        for (let i = 0; i < count; i++, position += 36) {
            const [x, y, width, height, xOffset, yOffset, xAdvance] = Array.from({ length: 7 }, (_, k) => data.readFloatLE(position + 4 + (k * 4)));
            glyphs.set(data.readInt32LE(position), { x, y, width, height, xOffset, yOffset, xAdvance });
        }

        // The pixels are in a separate file. The rows are stored from the bottom to the top.
        const pathStart = texture.data.indexOf('archive:/');
        const pathLength = texture.data.readInt32LE(pathStart - 4);
        const pixels = files.get(texture.data.toString('utf8', pathStart, pathStart + pathLength).split('/').pop());
        const offset = texture.data.readUInt32LE(pathStart - 12);

        fonts.set(name, {
            name, ascender, padding, glyphs,
            pixel: (x, y) => (x < 0 || y < 0 || x >= atlasWidth || y >= atlasHeight ? 0 : pixels[offset + ((atlasHeight - 1 - y) * atlasWidth) + x]),
        });
    }

    return fonts;
}

module.exports = { loadFonts };
