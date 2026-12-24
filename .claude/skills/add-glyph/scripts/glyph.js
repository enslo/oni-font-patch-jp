#!/usr/bin/env node
// The entry point of the tools to create glyphs. See ../SKILL.md for how to use them.
const fs = require('fs');
const path = require('path');
const { parseArgs } = require('util');
const { loadFonts } = require('./bundle.js');
const { Glyph, GlyphSource, SCALE } = require('./kit.js');
const { Canvas, readPng, writePng } = require('./png.js');

const ROOT = path.resolve(__dirname, '../../../..');
const BUNDLE = path.join(ROOT, 'fonts/bundles/win/fonts.bundle'); // The atlases are the same on all platforms.

const USAGE = `Usage: glyph.js <command> [options]

  check <characters>            List the characters that each font does not have.
  check --po <strings.po>       The same, for all the characters used in a translation file.
  sheet <out.png> <characters>  Draw existing characters with a grid, to look for parts.
  preview <out.png> <text>      Typeset a text with new and existing characters. Use "|" to break lines.
  export <characters>           Write the images of the characters in the recipes to fonts/glyphs.
  export --check <characters>   Only tell whether the images are the same as what the recipes make.

Options:
  --font <name>         A part of the name of the font asset (default: Kin-iro)
  --recipe <characters> For preview: use the recipes of these characters even if their images exist
  --scale <number>      Pixels per pixel of the atlas (default: 5 for sheet, 4 for preview)
  --columns <number>    For sheet: characters per row (default: 6)`;

const { values: options, positionals: [command, ...args] } = parseArgs({
    allowPositionals: true,
    options: {
        font: { type: 'string', default: 'Kin-iro' },
        po: { type: 'string' },
        check: { type: 'boolean', default: false },
        recipe: { type: 'string', default: '' },
        scale: { type: 'string' },
        columns: { type: 'string', default: '6' },
    },
});

let fonts;

/** Finds the font asset, the images added to it, and the recipes for them. */
function openFont(name) {
    const font = fonts.get(name);
    const recipePath = path.join(__dirname, '../recipes', `${name}.js`);
    const recipes = fs.existsSync(recipePath) ? require(recipePath) : null;
    const source = new GlyphSource(font, recipes?.height ?? defaultHeight(font));
    const directory = path.join(ROOT, 'fonts/glyphs', name);
    const images = new Map((fs.existsSync(directory) ? fs.readdirSync(directory) : [])
        .filter(file => file.endsWith('.png'))
        .map(file => [String.fromCodePoint(parseInt(file, 16)), path.join(directory, file)]));

    const definitions = recipes?.define(advance => new Glyph(source, advance)) ?? {};
    const compose = character => {
        const glyph = definitions[character]();
        return (glyph.isFinished ? glyph : glyph.finish()).canvas;
    };

    return { source, directory, images, compose, hasRecipe: character => Object.hasOwn(definitions, character) };
}

/** The height that covers all kanji, for a font that has no recipes yet. */
function defaultHeight(font) {
    const bottoms = [...font.glyphs].filter(([id, glyph]) => id >= 0x4E00 && id <= 0x9FFF && glyph.height > 0).map(([, glyph]) => glyph.yOffset - glyph.height);
    return Math.ceil(font.ascender - Math.min(...bottoms)) + 4;
}

function selectFont() {
    const matches = [...fonts.keys()].filter(name => name.toLowerCase().includes(options.font.toLowerCase()));
    if (matches.length !== 1) {
        throw new Error(`"${options.font}" must match one of: ${[...fonts.keys()].join(', ')}`);
    }

    return openFont(matches[0]);
}

function check() {
    const counts = new Map();
    const count = text => new Set(text).forEach(character => counts.set(character, (counts.get(character) ?? 0) + 1));
    if (options.po) {
        const entries = fs.readFileSync(options.po, 'utf8').matchAll(/^msgstr((?:\s*"(?:[^"\\]|\\.)*")+)/gm);
        for (const [, text] of entries) {
            count(text.replace(/"\s*"/g, '').replace(/\\n/g, '').replace(/<[^>]*>/g, ''));
        }
    } else {
        count(args.join(''));
    }

    for (const name of fonts.keys()) {
        const { source, images } = openFont(name);
        const missing = [...counts]
            .filter(([character]) => !/[\s\p{Cc}\p{Cf}]/u.test(character) && !source.has(character) && !images.has(character))
            .sort((a, b) => b[1] - a[1]);
        console.log(`${name}: ${missing.length} missing`);
        console.log(`  ${missing.map(([character, uses]) => (options.po ? `${character}(${uses})` : character)).join(' ')}`);
    }
}

/** Digits in 3x5 pixels, a row in each octal digit from the top. */
const DIGITS = ['75557', '26227', '71747', '71717', '55711', '74717', '74757', '71111', '75757', '75717'];

function drawNumber(canvas, value, left, top, size) {
    [...String(value)].forEach((digit, i) => {
        for (let y = 0; y < 5 * size; y++) {
            for (let x = 0; x < 3 * size; x++) {
                if ((Number(DIGITS[digit][Math.floor(y / size)]) >> (2 - Math.floor(x / size))) & 1) {
                    canvas.add(Math.round(left) + (i * 4 * size) + x, Math.round(top) + y, 1);
                }
            }
        }
    });
}

/** Draws a glyph on the canvas in a different scale, averaging the pixels. */
function draw(canvas, glyph, left, top, scale, strength = 1) {
    const ratio = SCALE / scale;
    for (let y = 0; y < Math.floor(glyph.height / ratio); y++) {
        for (let x = 0; x < Math.floor(glyph.width / ratio); x++) {
            let [sum, count] = [0, 0];
            for (let sy = Math.floor(y * ratio); sy < Math.max((y + 1) * ratio, Math.floor(y * ratio) + 1); sy++) {
                for (let sx = Math.floor(x * ratio); sx < Math.max((x + 1) * ratio, Math.floor(x * ratio) + 1); sx++) {
                    sum += glyph.get(sx, sy);
                    count++;
                }
            }

            canvas.add(Math.round(left) + x, Math.round(top) + y, sum / count * strength);
        }
    }
}

const existing = (source, character) => new Glyph(source, Math.ceil(source.advance(character)) + 4)
    .part(character, [-2, 0, Math.ceil(source.advance(character)) + 4, source.height]).canvas;

function sheet([output, characters]) {
    const { source } = selectFont();
    const [scale, columns] = [Number(options.scale ?? 5), Number(options.columns)];
    const found = [...characters].filter(character => source.has(character));
    const missing = [...characters].filter(character => !source.has(character));
    const [cell, gap] = [Math.ceil(Math.max(...found.map(character => source.advance(character)), 50)), 8];
    const digit = Math.max(1, Math.round(scale / 4));
    const canvas = new Canvas(columns * (cell + gap) * scale, Math.ceil(found.length / columns) * (source.height + gap) * scale);

    found.forEach((character, i) => {
        const left = ((i % columns) * (cell + gap) * scale) + ((gap - 1) * scale);
        const top = (Math.floor(i / columns) * (source.height + gap) * scale) + ((gap - 1) * scale);
        draw(canvas, existing(source, character), left, top, scale, 0.8);

        // Numbered lines at every 10 px. Those at 0 and 50 are darker.
        const line = (x, y, k) => {
            const index = (Math.round(y) * canvas.width) + Math.round(x);
            canvas.data[index] = canvas.data[index] > 0.4 ? 0.35 : k % 50 ? 0.27 : 0.59;
        };
        for (let k = 0; k <= Math.max(cell, source.height); k += 10) {
            const labelWidth = ((String(k).length * 4) - 1) * digit;
            if (k <= cell) {
                drawNumber(canvas, k, left + (k * scale) - (labelWidth / 2), top - (6 * digit) - 1, digit);
            }

            if (k <= source.height) {
                drawNumber(canvas, k, left - labelWidth - digit - 1, top + (k * scale) - (2.5 * digit), digit);
            }

            for (let t = 0; t <= source.height * scale && k <= cell; t++) {
                line(left + (k * scale), top + t, k);
            }

            for (let t = 0; t <= cell * scale && k <= source.height; t++) {
                line(left + t, top + (k * scale), k);
            }
        }
    });

    writePng(output, canvas);
    console.log(`${output}: ${canvas.width}x${canvas.height}`);
    console.log(`order: ${found.join('')}`);
    console.log(`not in the font: ${missing.join('') || 'none'}`);
}

function preview([output, text]) {
    const { source, images, compose, hasRecipe } = selectFont();
    const forced = new Set(options.recipe);
    const [cache, origins] = [new Map(), {}];
    const glyphOf = character => {
        if (!cache.has(character)) {
            const [origin, canvas] = hasRecipe(character) && (forced.has(character) || !images.has(character)) ? ['recipe', compose(character)]
                : images.has(character) ? ['image', readPng(images.get(character))]
                    : source.has(character) ? ['font', existing(source, character)] : ['missing', null];
            origins[origin] = (origins[origin] ?? '') + (/\s/.test(character) ? '' : character);
            const advance = origin === 'font' || !canvas ? source.advance(character) || 20 : canvas.width / SCALE;
            cache.set(character, { canvas, advance });
        }

        return cache.get(character);
    };

    const lines = text.split('|').map(line => [...line].map(glyphOf));
    const lineHeight = source.height + 4;
    const typeset = scale => {
        const width = Math.max(...lines.map(line => line.reduce((sum, { advance }) => sum + advance, 0))) + 4;
        const canvas = new Canvas(Math.ceil(width * scale), Math.ceil(lines.length * lineHeight * scale));
        lines.forEach((line, row) => {
            let pen = 0;
            for (const { canvas: glyph, advance } of line) {
                if (glyph) {
                    draw(canvas, glyph, pen * scale, row * lineHeight * scale, scale);
                }

                pen += advance;
            }
        });
        return canvas;
    };

    // The large one is for checking the shapes, and the small ones are about as large as in the game.
    const [large, ...small] = [Number(options.scale ?? 4), 0.5, 0.35].map(typeset);
    const canvas = new Canvas(Math.max(large.width, small[0].width + small[1].width + 20), large.height + small[0].height + 10);
    [[large, 0, 0], [small[0], 0, large.height + 10], [small[1], small[0].width + 20, large.height + 10]].forEach(([image, left, top]) => {
        image.data.forEach((value, i) => canvas.add(left + (i % image.width), top + Math.floor(i / image.width), value));
    });
    writePng(output, canvas);
    console.log(`${output}: ${canvas.width}x${canvas.height}`);
    Object.entries(origins).forEach(([origin, characters]) => console.log(`from ${origin}: ${characters}`));
}

function exportImages([characters]) {
    const { directory, compose, hasRecipe } = selectFont();
    fs.mkdirSync(directory, { recursive: true });
    for (const character of new Set(characters)) {
        if (!hasRecipe(character)) {
            throw new Error(`There is no recipe for "${character}".`);
        }

        const hex = character.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
        const output = path.join(directory, `${hex}_${character}.png`);
        if (options.check) {
            const image = fs.existsSync(output) ? readPng(output) : null;
            const composed = compose(character);
            const isSame = image?.width === composed.width && image.data.every((value, i) => (value >= 0.5) === (composed.data[i] >= 0.5));
            console.log(`${character}: ${!image ? 'no image' : isSame ? 'same' : 'DIFFERENT (edited by hand, or the recipe was changed)'}`);
            continue;
        }

        writePng(output, compose(character));
        console.log(path.relative(ROOT, output));
    }
}

const commands = { check, sheet, preview, export: exportImages };
const required = { check: options.po ? 0 : 1, sheet: 2, preview: 2, export: 1 };
if (!commands[command] || args.length < required[command]) {
    console.error(USAGE);
    process.exit(1);
}

try {
    fonts = loadFonts(BUNDLE);
    commands[command](args);
} catch (error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
}
