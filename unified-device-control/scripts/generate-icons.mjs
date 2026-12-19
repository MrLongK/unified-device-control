#!/usr/bin/env node
/**
 * KM Hub 自绘图标生成脚本（无第三方依赖；纯 Node + zlib）。
 * 设计：橙色圆角底（#ff7a3d → #e8430c）+ 白色闪电（与标题栏 Zap 标记一致的 KM Hub 自有图形，不复用任何厂商 Logo）。
 * 产物：
 *   resources/tray-icon.png   32×32 RGBA（托盘图标）
 *   build/icon.ico            16/24/32/48/64/128（BMP 帧）+ 256（PNG 帧）（应用/安装器图标）
 * 用法：node scripts/generate-icons.mjs
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')

// 图形定义（归一化坐标 0..1）
const TILE = { x0: 0.03, y0: 0.03, x1: 0.97, y1: 0.97, radius: 0.21 }
const TOP = [255, 122, 61]
const BOTTOM = [232, 67, 12]
const WHITE = [255, 255, 255]
// lucide Zap 多边形（24 网格）映射进圆角底
const ZAP_24 = [
  [13, 2],
  [3, 14],
  [12, 14],
  [11, 22],
  [21, 10],
  [12, 10],
]
const BOLT = ZAP_24.map(([x, y]) => [0.06 + (x / 24) * 0.88, 0.06 + (y / 24) * 0.88])

const SS = 4 // 每像素 4×4 超采样

function insideRoundedRect(x, y) {
  const cx = Math.max(TILE.x0 + TILE.radius, Math.min(x, TILE.x1 - TILE.radius))
  const cy = Math.max(TILE.y0 + TILE.radius, Math.min(y, TILE.y1 - TILE.radius))
  return Math.hypot(x - cx, y - cy) <= TILE.radius
}

function insidePolygon(x, y, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0]
    const yi = poly[i][1]
    const xj = poly[j][0]
    const yj = poly[j][1]
    const intersects = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

function gradientAt(y) {
  const t = Math.min(1, Math.max(0, (y - TILE.y0) / (TILE.y1 - TILE.y0)))
  return [0, 1, 2].map((i) => TOP[i] * (1 - t) + BOTTOM[i] * t)
}

/** 渲染 size×size RGBA（Uint8Array，行优先）。 */
function render(size) {
  const out = new Uint8Array(size * size * 4)
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      let cov = 0
      let r = 0
      let g = 0
      let b = 0
      for (let sy = 0; sy < SS; sy += 1) {
        for (let sx = 0; sx < SS; sx += 1) {
          const x = (px + (sx + 0.5) / SS) / size
          const y = (py + (sy + 0.5) / SS) / size
          if (!insideRoundedRect(x, y)) continue
          cov += 1
          if (insidePolygon(x, y, BOLT)) {
            r += WHITE[0]
            g += WHITE[1]
            b += WHITE[2]
          } else {
            const c = gradientAt(y)
            r += c[0]
            g += c[1]
            b += c[2]
          }
        }
      }
      const idx = (py * size + px) * 4
      if (cov > 0) {
        out[idx] = Math.round(r / cov)
        out[idx + 1] = Math.round(g / cov)
        out[idx + 2] = Math.round(b / cov)
        out[idx + 3] = Math.round((255 * cov) / (SS * SS))
      }
    }
  }
  return out
}

// ---------- PNG ----------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}

function encodePng(size, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const stride = size * 4
  const raw = Buffer.alloc((stride + 1) * size)
  for (let y = 0; y < size; y += 1) {
    raw[y * (stride + 1)] = 0
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1)
  }
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ])
}

// ---------- ICO ----------
function bmpFrame(size, rgba) {
  const pixelBytes = size * size * 4
  const maskRow = Math.ceil(size / 32) * 4
  const maskBytes = maskRow * size
  const info = Buffer.alloc(40)
  info.writeUInt32LE(40, 0)
  info.writeInt32LE(size, 4)
  info.writeInt32LE(size * 2, 8)
  info.writeUInt16LE(1, 12)
  info.writeUInt16LE(32, 14)
  info.writeUInt32LE(0, 16)
  info.writeUInt32LE(pixelBytes + maskBytes, 20)
  const pixels = Buffer.alloc(pixelBytes)
  let p = 0
  for (let y = size - 1; y >= 0; y -= 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4
      pixels[p] = rgba[i + 2] // B
      pixels[p + 1] = rgba[i + 1] // G
      pixels[p + 2] = rgba[i] // R
      pixels[p + 3] = rgba[i + 3] // A
      p += 4
    }
  }
  const mask = Buffer.alloc(maskBytes)
  for (let y = size - 1; y >= 0; y -= 1) {
    const rowBase = (size - 1 - y) * maskRow
    for (let x = 0; x < size; x += 1) {
      const a = rgba[(y * size + x) * 4 + 3]
      if (a < 128) mask[rowBase + (x >> 3)] |= 0x80 >> (x & 7)
    }
  }
  return Buffer.concat([info, pixels, mask])
}

function encodeIco(frames) {
  // frames: [{ size, data }]
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(frames.length, 4)
  const dir = Buffer.alloc(frames.length * 16)
  let offset = 6 + frames.length * 16
  frames.forEach((frame, index) => {
    const base = index * 16
    dir[base] = frame.size >= 256 ? 0 : frame.size
    dir[base + 1] = frame.size >= 256 ? 0 : frame.size
    dir[base + 2] = 0
    dir[base + 3] = 0
    dir.writeUInt16LE(1, base + 4)
    dir.writeUInt16LE(32, base + 6)
    dir.writeUInt32LE(frame.data.length, base + 8)
    dir.writeUInt32LE(offset, base + 12)
    offset += frame.data.length
  })
  return Buffer.concat([header, dir, ...frames.map((frame) => frame.data)])
}

// ---------- main ----------
const pngSizes = [16, 24, 32, 48, 64, 128, 256]
const rendered = new Map()
function rgbaFor(size) {
  if (!rendered.has(size)) rendered.set(size, render(size))
  return rendered.get(size)
}

const trayPng = encodePng(32, rgbaFor(32))
const resourcesDir = join(ROOT, 'resources')
const buildDir = join(ROOT, 'build')
mkdirSync(resourcesDir, { recursive: true })
mkdirSync(buildDir, { recursive: true })
const trayPath = join(resourcesDir, 'tray-icon.png')
writeFileSync(trayPath, trayPng)

const frames = pngSizes.map((size) => ({
  size,
  data: size >= 256 ? encodePng(size, rgbaFor(size)) : bmpFrame(size, rgbaFor(size)),
}))
const ico = encodeIco(frames)
const icoPath = join(buildDir, 'icon.ico')
writeFileSync(icoPath, ico)

const sha = (buf) => createHash('sha256').update(buf).digest('hex')
console.log(
  JSON.stringify(
    {
      trayIcon: { path: 'resources/tray-icon.png', size: 32, bytes: trayPng.length, sha256: sha(trayPng) },
      appIcon: { path: 'build/icon.ico', frames: pngSizes, bytes: ico.length, sha256: sha(ico) },
    },
    null,
    2,
  ),
)
