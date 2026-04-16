import zlib from "node:zlib";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

function crc32(buffer) {
  let c = -1;
  for (const byte of buffer) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, tail]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function unfilter(raw, height, stride, bpp) {
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const type = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[row + x - bpp] : 0;
      const b = y > 0 ? out[row - stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[row - stride + x - bpp] : 0;
      const predictor = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : type === 4 ? paeth(a, b, c) : NaN;
      if (Number.isNaN(predictor)) throw new Error(`unknown PNG filter ${type}`);
      out[row + x] = (line[x] + predictor) & 0xff;
    }
  }
  return out;
}

export function decode(buffer) {
  if (!buffer.subarray(0, 8).equals(SIGNATURE)) throw new Error("not a PNG");
  let offset = 8;
  let header;
  let palette;
  let alpha;
  const data = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString("latin1", offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], color: body[9], interlace: body[12] };
    else if (type === "PLTE") palette = body;
    else if (type === "tRNS") alpha = body;
    else if (type === "IDAT") data.push(body);
    else if (type === "IEND") break;
    offset += length + 12;
  }
  const { width, height, depth, color, interlace } = header;
  if (interlace !== 0) throw new Error("interlaced PNG is not supported");
  const channels = CHANNELS[color];
  if (!channels || (color !== 3 && color !== 0 && depth !== 8) || ![1, 2, 4, 8].includes(depth)) throw new Error(`unsupported PNG colour ${color} depth ${depth}`);
  const stride = Math.ceil((width * channels * depth) / 8);
  const pixels = unfilter(zlib.inflateSync(Buffer.concat(data)), height, stride, Math.max(1, (channels * depth) >> 3));
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4;
      if (color === 2 || color === 6) {
        const from = y * stride + x * channels;
        rgba[at] = pixels[from];
        rgba[at + 1] = pixels[from + 1];
        rgba[at + 2] = pixels[from + 2];
        rgba[at + 3] = color === 6 ? pixels[from + 3] : 255;
      } else if (color === 4) {
        const from = y * stride + x * 2;
        rgba.fill(pixels[from], at, at + 3);
        rgba[at + 3] = pixels[from + 1];
      } else {
        const bit = x * depth;
        const value = (pixels[y * stride + (bit >> 3)] >> (8 - depth - (bit & 7))) & ((1 << depth) - 1);
        if (color === 3) {
          rgba[at] = palette[value * 3];
          rgba[at + 1] = palette[value * 3 + 1];
          rgba[at + 2] = palette[value * 3 + 2];
          rgba[at + 3] = alpha && value < alpha.length ? alpha[value] : 255;
        } else {
          rgba.fill(Math.round((value * 255) / ((1 << depth) - 1)), at, at + 3);
          rgba[at + 3] = 255;
        }
      }
    }
  }
  return { width, height, data: rgba };
}

function layouts({ width, height, data }) {
  const opaque = data.every((value, i) => i % 4 !== 3 || value === 255);
  const colors = new Map();
  for (let i = 0; i < data.length && colors.size <= 256; i += 4) {
    const key = data.readUInt32BE(i);
    if (!colors.has(key)) colors.set(key, colors.size);
  }
  const results = [];
  if (colors.size <= 256) {
    const sorted = [...colors.keys()].sort((p, q) => (p & 0xff) - (q & 0xff) || p - q);
    const index = new Map(sorted.map((key, i) => [key, i]));
    const depth = sorted.length <= 2 ? 1 : sorted.length <= 4 ? 2 : sorted.length <= 16 ? 4 : 8;
    const stride = Math.ceil((width * depth) / 8);
    const pixels = Buffer.alloc(stride * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const value = index.get(data.readUInt32BE((y * width + x) * 4));
        const bit = x * depth;
        pixels[y * stride + (bit >> 3)] |= value << (8 - depth - (bit & 7));
      }
    }
    const palette = Buffer.alloc(sorted.length * 3);
    sorted.forEach((key, i) => palette.writeUIntBE(key >>> 8, i * 3, 3));
    const transparent = sorted.filter((key) => (key & 0xff) !== 255).length;
    const extra = [chunk("PLTE", palette)];
    if (transparent > 0) extra.push(chunk("tRNS", Buffer.from(sorted.slice(0, transparent).map((key) => key & 0xff))));
    results.push({ color: 3, depth, stride, bpp: 1, pixels, extra });
  }
  const channels = opaque ? 3 : 4;
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let i = 0, o = 0; i < data.length; i += 4) {
    for (let c = 0; c < channels; c++) pixels[o++] = data[i + c];
  }
  results.push({ color: opaque ? 2 : 6, depth: 8, stride, bpp: channels, pixels, extra: [] });
  return results;
}

function filterRows(pixels, height, stride, bpp, choose) {
  const out = Buffer.alloc(height * (stride + 1));
  const line = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const row = y * stride;
    let best;
    let bestType = 0;
    let bestScore = Infinity;
    for (const type of choose) {
      let score = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= bpp ? pixels[row + x - bpp] : 0;
        const b = y > 0 ? pixels[row - stride + x] : 0;
        const c = x >= bpp && y > 0 ? pixels[row - stride + x - bpp] : 0;
        const predictor = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : type === 3 ? (a + b) >> 1 : paeth(a, b, c);
        const value = (pixels[row + x] - predictor) & 0xff;
        line[x] = value;
        score += value < 128 ? value : 256 - value;
      }
      if (choose.length === 1 || score < bestScore) {
        bestScore = score;
        bestType = type;
        best = Buffer.from(line);
      }
    }
    out[y * (stride + 1)] = bestType;
    best.copy(out, y * (stride + 1) + 1);
  }
  return out;
}

export function encode(image) {
  let smallest;
  for (const layout of layouts(image)) {
    const filters = layout.color === 3 ? [[0], [0, 1, 2, 3, 4]] : [[0, 1, 2, 3, 4], [1], [2], [4]];
    for (const choose of filters) {
      const raw = filterRows(layout.pixels, image.height, layout.stride, layout.bpp, choose);
      for (const strategy of [zlib.constants.Z_DEFAULT_STRATEGY, zlib.constants.Z_FILTERED]) {
        const idat = zlib.deflateSync(raw, { level: 9, memLevel: 9, windowBits: 15, strategy });
        if (smallest && idat.length >= smallest.idat.length) continue;
        smallest = { layout, idat };
      }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(image.width, 0);
  header.writeUInt32BE(image.height, 4);
  header[8] = smallest.layout.depth;
  header[9] = smallest.layout.color;
  return Buffer.concat([SIGNATURE, chunk("IHDR", header), ...smallest.layout.extra, chunk("IDAT", smallest.idat), chunk("IEND", Buffer.alloc(0))]);
}

export function samePixels(left, right) {
  return left.width === right.width && left.height === right.height && left.data.equals(right.data);
}
