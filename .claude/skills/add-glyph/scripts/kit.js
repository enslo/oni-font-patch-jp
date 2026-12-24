// Composes a glyph from the parts of the existing glyphs of a font, and from simple shapes.
//
// All coordinates are in pixels of the atlas: X from the pen position, and Y downward from the top edge of the image,
// which is 2 px above the ascender. They are the ones that the grid of the "sheet" command shows.
const { Canvas } = require('./png.js');

/** The size of an image relative to the atlas. The same as GlyphImage.PixelsPerUnit in FontAtlasPatcher. */
const SCALE = 16;

/** The same as GlyphImage.TopAboveAscender in FontAtlasPatcher. */
const TOP_ABOVE_ASCENDER = 2;

/** How far around a glyph the distance field is read. */
const MARGIN = 6;

class GlyphSource {
    constructor(font, height) {
        this.font = font;
        this.height = height;
        this.top = font.ascender + TOP_ABOVE_ASCENDER;
        this.fields = new Map();
    }

    has(character) {
        return this.font.glyphs.get(character.codePointAt(0))?.width > 0;
    }

    advance(character) {
        return this.font.glyphs.get(character.codePointAt(0))?.xAdvance ?? 0;
    }

    /** Returns a function that gives the distance from the outline of the character. It is positive inside. */
    field(character) {
        if (!this.has(character)) {
            throw new Error(`The font does not have "${character}".`);
        }

        if (!this.fields.has(character)) {
            const glyph = this.font.glyphs.get(character.codePointAt(0));
            const [left, top] = [Math.round(glyph.x) - MARGIN, Math.round(glyph.y) - MARGIN];
            const [width, height] = [Math.round(glyph.width) + (MARGIN * 2), Math.round(glyph.height) + (MARGIN * 2)];
            const unit = 127.5 / (this.font.padding + 1);
            const distances = new Float32Array(width * height);
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    distances[(y * width) + x] = (this.font.pixel(left + x, top + y) - 127.5) / unit;
                }
            }

            const at = (x, y) => (x < 0 || y < 0 || x >= width || y >= height ? -MARGIN : distances[(y * width) + x]);
            const [originX, originY] = [glyph.xOffset - MARGIN + 0.5, this.top - glyph.yOffset - MARGIN + 0.5];
            this.fields.set(character, (cellX, cellY) => {
                const [x, y] = [cellX - originX, cellY - originY];
                const [x0, y0] = [Math.floor(x), Math.floor(y)];
                const [tx, ty] = [x - x0, y - y0];
                return (((at(x0, y0) * (1 - tx)) + (at(x0 + 1, y0) * tx)) * (1 - ty)) + (((at(x0, y0 + 1) * (1 - tx)) + (at(x0 + 1, y0 + 1) * tx)) * ty);
            });
        }

        return this.fields.get(character);
    }
}

class Glyph {
    /** @param advance The advance, which is also the width of the image. It must be a multiple of 1/16. */
    constructor(source, advance) {
        this.source = source;
        this.canvas = new Canvas(Math.round(advance * SCALE), source.height * SCALE);
        this.isFinished = false;
    }

    /**
     * Pastes a part of an existing character.
     *
     * @param from The rectangle to take, [left, top, right, bottom].
     * @param to Where to paste it. A rectangle, or [dx, dy] to only move it. The same place if omitted.
     * @param options
     *   xMap, yMap: Used instead of "to". Pairs of [from, to] in ascending order, interpolated linearly.
     *     Squeezes only the counters while keeping the stems thick.
     *   keep: A polygon. Only the inside of it is taken. In the coordinates of "from".
     *   drop: Rectangles to leave out. In the coordinates of "from".
     *   widenX, widenY: How much to thicken the strokes on each side, to make up for squeezing.
     */
    part(character, from, to, options = {}) {
        const field = this.source.field(character);
        const [left, top, right, bottom] = from;
        const [dx, dy] = to ?? [0, 0];
        const target = to?.length === 4 ? to : [left + dx, top + dy, right + dx, bottom + dy];
        const xMap = options.xMap ?? [[left, target[0]], [right, target[2]]];
        const yMap = options.yMap ?? [[top, target[1]], [bottom, target[3]]];
        const [toX, toY] = [inverse(xMap), inverse(yMap)];
        const { width, height } = this.canvas;
        let layer = new Canvas(width, height);

        forEachPixel(this.canvas, [xMap[0][1], yMap[0][1], xMap.at(-1)[1], yMap.at(-1)[1]], (px, py, x, y) => {
            if (x < xMap[0][1] || x > xMap.at(-1)[1] || y < yMap[0][1] || y > yMap.at(-1)[1]) {
                return;
            }

            const [fromX, fromY] = [toX(x), toY(y)];
            if ((options.keep && !isInside(options.keep, fromX, fromY))
                || options.drop?.some(([x0, y0, x1, y1]) => fromX > x0 && fromX < x1 && fromY > y0 && fromY < y1)) {
                return;
            }

            layer.data[(py * width) + px] = clamp((field(fromX, fromY) * SCALE * 0.7) + 0.5);
        });

        layer = widen(layer, options.widenX, 1, 0);
        layer = widen(layer, options.widenY, 0, 1);
        layer.data.forEach((value, i) => { this.canvas.data[i] = Math.max(this.canvas.data[i], value); });
        return this;
    }

    /** Draws a rectangle with rounded corners. */
    rect(left, top, right, bottom, radius = 0.8) {
        return this.#rect([left, top, right, bottom], radius, (old, value) => Math.max(old, value));
    }

    /** Cuts out a rectangle with rounded corners. */
    cutRect(left, top, right, bottom, radius = 0.8) {
        return this.#rect([left, top, right, bottom], radius, (old, value) => Math.min(old, 1 - value));
    }

    /** Draws a polygon with rounded corners. */
    poly(points, radius = 0.6) {
        return this.#poly(points, radius, (old, value) => Math.max(old, value));
    }

    /** Cuts out a polygon with rounded corners. */
    cutPoly(points, radius = 0.6) {
        return this.#poly(points, radius, (old, value) => Math.min(old, 1 - value));
    }

    #rect([left, top, right, bottom], radius, blend) {
        const [centerX, centerY] = [(left + right) / 2, (top + bottom) / 2];
        const [halfWidth, halfHeight] = [((right - left) / 2) - radius, ((bottom - top) / 2) - radius];
        forEachPixel(this.canvas, [left, top, right, bottom], (px, py, x, y) => {
            const [dx, dy] = [Math.abs(x - centerX) - halfWidth, Math.abs(y - centerY) - halfHeight];
            const distance = Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
            const i = (py * this.canvas.width) + px;
            this.canvas.data[i] = blend(this.canvas.data[i], clamp(0.5 - (distance * SCALE)));
        });
        return this;
    }

    #poly(points, radius, blend) {
        const [xs, ys] = [points.map(point => point[0]), points.map(point => point[1])];
        const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        const [left, top, right, bottom] = pixelBox(this.canvas, box);
        const [width, height] = [right - left, bottom - top];

        // Shrinks the polygon by the radius, and then grows it back.
        const core = new Uint8Array(width * height);
        forEachPixel(this.canvas, box, (px, py, x, y) => {
            core[((py - top) * width) + px - left] = isInside(points, x, y) && distanceToEdge(points, x, y) >= radius ? 1 : 0;
        });
        const distances = distanceTransform(core, width, height);
        forEachPixel(this.canvas, box, (px, py) => {
            const i = (py * this.canvas.width) + px;
            this.canvas.data[i] = blend(this.canvas.data[i], clamp((radius * SCALE) - distances[((py - top) * width) + px - left] + 0.5));
        });
        return this;
    }

    /**
     * Cleans up the glyph. A recipe needs to call this only to use other values than the default. Removes hairlines and slivers left at the cuts, rounds the corners, and drops tiny pieces.
     *
     * @param radius Anything thinner than twice this is removed.
     * @param minArea Any piece smaller than this is dropped.
     */
    finish(radius = 0.55, minArea = 7) {
        this.isFinished = true;
        const { width, height, data } = this.canvas;
        const border = 24;
        const [outerWidth, outerHeight] = [width + (border * 2), height + (border * 2)];
        const outerIndex = (x, y) => ((y + border) * outerWidth) + x + border;

        const outside = new Uint8Array(outerWidth * outerHeight).fill(1);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                outside[outerIndex(x, y)] = data[(y * width) + x] >= 0.5 ? 0 : 1;
            }
        }

        const core = Uint8Array.from(distanceTransform(outside, outerWidth, outerHeight), distance => (distance > radius * SCALE ? 1 : 0));
        const distances = distanceTransform(core, outerWidth, outerHeight);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                data[(y * width) + x] = distances[outerIndex(x, y)] <= radius * SCALE ? 1 : 0;
            }
        }

        const seen = new Uint8Array(data.length);
        for (let start = 0; start < data.length; start++) {
            if (!data[start] || seen[start]) {
                continue;
            }

            const piece = [start];
            seen[start] = 1;
            for (let i = 0; i < piece.length; i++) {
                const [x, y] = [piece[i] % width, Math.floor(piece[i] / width)];
                for (const [nextX, nextY] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
                    const next = (nextY * width) + nextX;
                    if (nextX >= 0 && nextX < width && nextY >= 0 && nextY < height && data[next] && !seen[next]) {
                        seen[next] = 1;
                        piece.push(next);
                    }
                }
            }

            if (piece.length < minArea * SCALE * SCALE) {
                piece.forEach(i => { data[i] = 0; });
            }
        }

        return this;
    }
}

const clamp = value => Math.max(0, Math.min(1, value));

/** The box in pixels of the image, with 1 px around it. */
function pixelBox(canvas, [left, top, right, bottom]) {
    return [
        Math.max(0, Math.floor(left * SCALE) - 1), Math.max(0, Math.floor(top * SCALE) - 1),
        Math.min(canvas.width, Math.ceil(right * SCALE) + 1), Math.min(canvas.height, Math.ceil(bottom * SCALE) + 1),
    ];
}

function forEachPixel(canvas, box, action) {
    const [left, top, right, bottom] = pixelBox(canvas, box);
    for (let py = top; py < bottom; py++) {
        for (let px = left; px < right; px++) {
            action(px, py, (px + 0.5) / SCALE, (py + 0.5) / SCALE);
        }
    }
}

/** Inverts a piecewise linear map. */
function inverse(map) {
    return value => {
        let i = 0;
        while (i < map.length - 2 && value > map[i + 1][1]) {
            i++;
        }

        const [[from0, to0], [from1, to1]] = [map[i], map[i + 1]];
        return from0 + ((value - to0) * (from1 - from0) / (to1 - to0));
    };
}

function widen(layer, amount = 0, stepX, stepY) {
    const radius = Math.round(amount * SCALE);
    if (radius <= 0) {
        return layer;
    }

    const widened = new Canvas(layer.width, layer.height);
    for (let y = 0; y < layer.height; y++) {
        for (let x = 0; x < layer.width; x++) {
            for (let k = -radius; k <= radius; k++) {
                widened.add(x, y, layer.get(x + (k * stepX), y + (k * stepY)));
            }
        }
    }

    return widened;
}

function isInside(points, x, y) {
    let inside = false;
    points.forEach(([x1, y1], i) => {
        const [x0, y0] = points.at(i - 1);
        if ((y1 > y) !== (y0 > y) && x < ((x0 - x1) * (y - y1) / (y0 - y1)) + x1) {
            inside = !inside;
        }
    });
    return inside;
}

function distanceToEdge(points, x, y) {
    return Math.min(...points.map(([x1, y1], i) => {
        const [x0, y0] = points.at(i - 1);
        const [dx, dy] = [x1 - x0, y1 - y0];
        const t = clamp((((x - x0) * dx) + ((y - y0) * dy)) / ((dx * dx) + (dy * dy)));
        return Math.hypot(x - x0 - (t * dx), y - y0 - (t * dy));
    }));
}

/** The distance from each pixel to the nearest one that is set (Felzenszwalb and Huttenlocher). */
function distanceTransform(mask, width, height) {
    const infinity = 1e12;
    const values = Float64Array.from(mask, value => (value ? 0 : infinity));
    const transformLine = (start, step, count) => {
        const line = Float64Array.from({ length: count }, (_, i) => values[start + (i * step)]);
        const [vertices, bounds] = [new Int32Array(count), new Float64Array(count + 1)];
        [bounds[0], bounds[1]] = [-infinity, infinity];
        let last = 0;
        for (let q = 1; q < count; q++) {
            let crossing;
            do {
                const p = vertices[last];
                crossing = ((line[q] + (q * q)) - (line[p] + (p * p))) / ((2 * q) - (2 * p));
            } while (crossing <= bounds[last] && --last >= 0);
            last++;
            vertices[last] = q;
            [bounds[last], bounds[last + 1]] = [crossing, infinity];
        }

        last = 0;
        for (let q = 0; q < count; q++) {
            while (bounds[last + 1] < q) {
                last++;
            }

            const p = vertices[last];
            values[start + (q * step)] = ((q - p) * (q - p)) + line[p];
        }
    };

    for (let x = 0; x < width; x++) {
        transformLine(x, width, height);
    }

    for (let y = 0; y < height; y++) {
        transformLine(y * width, 1, width);
    }

    return values.map(Math.sqrt);
}

module.exports = { Glyph, GlyphSource, SCALE };
