/**
 * Lightweight, zero-dependency ISO/IEC 18004 QR Code encoder (Byte mode).
 * Supports Version 3-M (29×29, up to 42 UTF-8 bytes) and Version 4-L (33×33, up to 78 UTF-8 bytes),
 * both single-block Reed-Solomon so encoding is compact, fast, and 100% offline.
 */

export interface QrMatrix {
  size: number
  modules: boolean[][]
}

interface QrSpec {
  version: number
  size: number
  ecLevel: 'M' | 'L'
  dataCodewords: number
  ecCodewords: number
  alignmentCenter: number
}

const SPEC_V3_M: QrSpec = {
  version: 3,
  size: 29,
  ecLevel: 'M',
  dataCodewords: 44,
  ecCodewords: 26,
  alignmentCenter: 22
}

const SPEC_V4_L: QrSpec = {
  version: 4,
  size: 33,
  ecLevel: 'L',
  dataCodewords: 80,
  ecCodewords: 20,
  alignmentCenter: 26
}

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512)
const GF_LOG = new Uint8Array(256)
{
  let x = 1
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x
    GF_LOG[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255]
  }
}

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return GF_EXP[GF_LOG[a] + GF_LOG[b]]
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1])
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1)
    const factor = GF_EXP[i]
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j]
      next[j + 1] ^= gfMul(poly[j], factor)
    }
    poly = next
  }
  return poly
}

function rsComputeEcc(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount)
  const ecc = new Uint8Array(ecCount)
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ ecc[0]
    ecc.copyWithin(0, 1)
    ecc[ecCount - 1] = 0
    if (factor !== 0) {
      for (let j = 0; j < ecCount; j++) {
        ecc[j] ^= gfMul(gen[j + 1], factor)
      }
    }
  }
  return ecc
}

function encodeDataCodewords(bytes: Uint8Array, totalDataCodewords: number): Uint8Array {
  const bits: number[] = []
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1)
    }
  }

  // Mode indicator: Byte mode (0100)
  pushBits(0b0100, 4)
  // Character count indicator (8 bits for versions 1–9)
  pushBits(bytes.length, 8)
  // Data bytes
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8)
  }

  const maxBits = totalDataCodewords * 8
  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, maxBits - bits.length)
  for (let i = 0; i < termLen; i++) bits.push(0)

  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0)

  const codewords = new Uint8Array(totalDataCodewords)
  const byteCount = bits.length / 8
  for (let i = 0; i < byteCount; i++) {
    let b = 0
    for (let j = 0; j < 8; j++) {
      b = (b << 1) | bits[i * 8 + j]
    }
    codewords[i] = b
  }

  // Pad remaining codewords alternately with 0xEC and 0x11
  const padBytes = [0xec, 0x11]
  for (let i = byteCount; i < totalDataCodewords; i++) {
    codewords[i] = padBytes[(i - byteCount) % 2]
  }

  return codewords
}

function computeFormatBits(ecLevel: 'M' | 'L', mask: number): number {
  // EC level indicator: L = 01, M = 00
  const ecBits = ecLevel === 'L' ? 0b01 : 0b00
  const data = (ecBits << 3) | (mask & 0b111)
  let rem = data
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  }
  return ((data << 10) | rem) ^ 0x5412
}

function shouldMask(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0
    case 1:
      return r % 2 === 0
    case 2:
      return c % 3 === 0
    case 3:
      return (r + c) % 3 === 0
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
    default:
      return false
  }
}

function placeFormatBits(modules: boolean[][], size: number, formatBits: number): void {
  // Copy 1: around top-left finder
  const bit = (i: number) => ((formatBits >>> i) & 1) === 1
  for (let i = 0; i <= 5; i++) modules[8][i] = bit(14 - i)
  modules[8][7] = bit(8)
  modules[8][8] = bit(7)
  modules[7][8] = bit(6)
  for (let i = 0; i <= 5; i++) modules[5 - i][8] = bit(5 - i)

  // Copy 2: bottom-left & top-right
  for (let i = 0; i <= 6; i++) modules[size - 1 - i][8] = bit(14 - i)
  for (let i = 0; i <= 7; i++) modules[8][size - 8 + i] = bit(7 - i)
}

function penaltyScore(modules: boolean[][], size: number): number {
  let score = 0
  // Horizontal & vertical runs >= 5
  for (let r = 0; r < size; r++) {
    let runH = 1
    let runV = 1
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === modules[r][c - 1]) {
        runH++
        if (runH === 5) score += 3
        else if (runH > 5) score += 1
      } else {
        runH = 1
      }
      if (modules[c][r] === modules[c - 1][r]) {
        runV++
        if (runV === 5) score += 3
        else if (runV > 5) score += 1
      } else {
        runV = 1
      }
    }
  }
  // 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c]
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3
      }
    }
  }
  return score
}

/**
 * Generate a scannable QR code matrix for a URL or short string (up to 78 bytes).
 */
export function generateQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text)
  const spec = bytes.length <= 42 ? SPEC_V3_M : SPEC_V4_L
  if (bytes.length > 78) {
    throw new Error(`QR payload exceeds 78-byte limit (${bytes.length} bytes)`)
  }

  const { size, alignmentCenter } = spec
  const dataCw = encodeDataCodewords(bytes, spec.dataCodewords)
  const ecCw = rsComputeEcc(dataCw, spec.ecCodewords)
  const allCodewords = new Uint8Array(dataCw.length + ecCw.length)
  allCodewords.set(dataCw, 0)
  allCodewords.set(ecCw, dataCw.length)

  const baseModules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))
  const isFunction: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false))

  const setFn = (r: number, c: number, dark: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      baseModules[r][c] = dark
      isFunction[r][c] = true
    }
  }

  // 1. Finder patterns + separators (top-left, top-right, bottom-left)
  const drawFinder = (top: number, left: number) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = top + dr
        const c = left + dc
        if (r < 0 || r >= size || c < 0 || c >= size) continue
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6
        const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4
        setFn(r, c, inOuter && (onBorder || inInner))
      }
    }
  }
  drawFinder(0, 0)
  drawFinder(0, size - 7)
  drawFinder(size - 7, 0)

  // 2. Alignment pattern (5x5 centered at alignmentCenter, alignmentCenter)
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const dist = Math.max(Math.abs(dr), Math.abs(dc))
      setFn(alignmentCenter + dr, alignmentCenter + dc, dist !== 1)
    }
  }

  // 3. Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, i % 2 === 0)
    setFn(i, 6, i % 2 === 0)
  }

  // 4. Reserve format information strips + dark module
  for (let i = 0; i <= 8; i++) {
    if (!isFunction[8][i]) setFn(8, i, false)
    if (!isFunction[i][8]) setFn(i, 8, false)
  }
  for (let i = size - 8; i < size; i++) {
    if (!isFunction[8][i]) setFn(8, i, false)
    if (!isFunction[i][8]) setFn(i, 8, false)
  }
  setFn(size - 8, 8, true) // Dark module

  // 5. Place data + EC bits in zigzag column pairs from right to left
  let bitIndex = 0
  const totalBits = allCodewords.length * 8
  let upward = true

  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5 // Skip vertical timing column
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step
      for (let offset = 0; offset < 2; offset++) {
        const c = rightCol - offset
        if (isFunction[r][c]) continue
        let dark = false
        if (bitIndex < totalBits) {
          const cw = allCodewords[bitIndex >>> 3]
          dark = ((cw >>> (7 - (bitIndex & 7))) & 1) === 1
          bitIndex++
        }
        baseModules[r][c] = dark
      }
    }
    upward = !upward
  }

  // 6. Pick best mask (0..7) by lowest penalty
  let bestModules = baseModules
  let bestPenalty = Number.POSITIVE_INFINITY

  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseModules.map((row, r) =>
      row.map((val, c) => (isFunction[r][c] ? val : shouldMask(mask, r, c) ? !val : val))
    )
    placeFormatBits(candidate, size, computeFormatBits(spec.ecLevel, mask))
    const p = penaltyScore(candidate, size)
    if (p < bestPenalty) {
      bestPenalty = p
      bestModules = candidate
    }
  }

  return { size, modules: bestModules }
}
