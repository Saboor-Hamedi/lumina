/**
 * Pure-TypeScript WebM EBML Duration patcher for in-memory preview Blobs.
 * Fixes Chromium/WebView2 MediaRecorder omitting the EBML Duration element,
 * which otherwise causes `<video controls>` to report `Infinity` and pin the
 * progress scrubber to the end on 10+ minute recordings.
 */

const WEBM_HEADER_SCAN_LIMIT = 65_536
const ID_EBML = 0x1a45dfa3
const ID_SEGMENT = 0x18538067
const ID_INFO = 0x1549a966
const ID_TIMECODE_SCALE = 0x2ad7b1
const ID_DURATION = 0x4489

function readEbmlId(buf: Uint8Array, pos: number): [number, number] | null {
  if (pos >= buf.length) return null
  const first = buf[pos]
  if (first === 0) return null
  let len = 1
  let mask = 0x80
  while (len <= 4 && (first & mask) === 0) {
    mask >>= 1
    len++
  }
  if (len > 4 || pos + len > buf.length) return null
  let id = 0
  for (let i = 0; i < len; i++) {
    id = id * 256 + buf[pos + i]
  }
  return [id, len]
}

function readEbmlVint(buf: Uint8Array, pos: number): [number, number, boolean] | null {
  if (pos >= buf.length) return null
  const first = buf[pos]
  if (first === 0) return null
  let len = 1
  let mask = 0x80
  while (len <= 8 && (first & mask) === 0) {
    mask >>= 1
    len++
  }
  if (len > 8 || pos + len > buf.length) return null
  let val = first & (mask - 1)
  let allOnes = val === mask - 1
  for (let i = 1; i < len; i++) {
    val = val * 256 + buf[pos + i]
    if (buf[pos + i] !== 0xff) allOnes = false
  }
  return [val, len, allOnes]
}

function encodeEbmlVint(value: number, preferredWidth: number): Uint8Array | null {
  const tryWidth = (width: number): Uint8Array | null => {
    if (width < 1 || width > 7) return null
    const maxVal = Math.pow(2, 7 * width) - 2
    if (value > maxVal) return null
    const out = new Uint8Array(width)
    let rem = Math.floor(value)
    for (let i = width - 1; i >= 0; i--) {
      out[i] = rem & 0xff
      rem = Math.floor(rem / 256)
    }
    out[0] |= 1 << (8 - width)
    return out
  }
  const fixed = tryWidth(preferredWidth)
  if (fixed) return fixed
  for (let w = 1; w <= 7; w++) {
    const fit = tryWidth(w)
    if (fit) return fit
  }
  return null
}

function readUintBE(buf: Uint8Array, start: number, end: number): number {
  let val = 0
  for (let i = start; i < end; i++) {
    val = val * 256 + buf[i]
  }
  return val
}

function writeFloat64BE(value: number): Uint8Array {
  const buf = new ArrayBuffer(8)
  new DataView(buf).setFloat64(0, value, false)
  return new Uint8Array(buf)
}

function writeFloat32BE(value: number): Uint8Array {
  const buf = new ArrayBuffer(4)
  new DataView(buf).setFloat32(0, value, false)
  return new Uint8Array(buf)
}

async function readBlobAsUint8Array(blob: Blob): Promise<Uint8Array> {
  if (typeof blob.arrayBuffer === 'function') {
    return new Uint8Array(await blob.arrayBuffer())
  }
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read Blob bytes'))
    reader.readAsArrayBuffer(blob)
  })
}

/**
 * Patch the first 64 KB of a WebM Blob with its exact EBML Duration.
 * Uses `Blob.slice` so large blobs are never copied into JS RAM.
 */
export async function patchWebmBlobDuration(blob: Blob, durationMs: number): Promise<Blob> {
  if (!blob || blob.size < 16 || !Number.isFinite(durationMs) || durationMs <= 0) {
    return blob
  }
  const typeLower = (blob.type || '').toLowerCase()
  if (typeLower && !typeLower.includes('webm')) {
    return blob
  }

  const scanLen = Math.min(blob.size, WEBM_HEADER_SCAN_LIMIT)
  const headerSlice = blob.slice(0, scanLen)
  const header = await readBlobAsUint8Array(headerSlice)

  const ebmlId = readEbmlId(header, 0)
  if (!ebmlId || ebmlId[0] !== ID_EBML) return blob
  const ebmlSize = readEbmlVint(header, ebmlId[1])
  if (!ebmlSize || ebmlSize[2]) return blob

  let pos = ebmlId[1] + ebmlSize[1] + ebmlSize[0]
  if (pos >= header.length) return blob

  const segId = readEbmlId(header, pos)
  if (!segId || segId[0] !== ID_SEGMENT) return blob
  const segSizePos = pos + segId[1]
  const segSize = readEbmlVint(header, segSizePos)
  if (!segSize) return blob
  const [segVal, segSizeLen, segUnknown] = segSize
  pos = segSizePos + segSizeLen

  let infoSizePos = -1
  let infoSizeVal = 0
  let infoSizeLen = 0
  let infoUnknown = false
  let infoPayloadStart = 0

  while (pos < header.length) {
    const childId = readEbmlId(header, pos)
    if (!childId) break
    const childSize = readEbmlVint(header, pos + childId[1])
    if (!childSize) break
    const payloadStart = pos + childId[1] + childSize[1]
    if (childId[0] === ID_INFO) {
      infoSizePos = pos + childId[1]
      infoSizeVal = childSize[0]
      infoSizeLen = childSize[1]
      infoUnknown = childSize[2]
      infoPayloadStart = payloadStart
      break
    }
    if (childSize[2]) return blob
    pos = payloadStart + childSize[0]
  }

  if (infoSizePos < 0) return blob
  const infoPayloadEnd = infoUnknown
    ? header.length
    : Math.min(header.length, infoPayloadStart + infoSizeVal)

  let timecodeScale = 1_000_000
  let existingDur: { offset: number; len: number } | null = null
  let cur = infoPayloadStart

  while (cur < infoPayloadEnd) {
    const id = readEbmlId(header, cur)
    if (!id) break
    const sz = readEbmlVint(header, cur + id[1])
    if (!sz || sz[2]) break
    const dataStart = cur + id[1] + sz[1]
    const dataEnd = dataStart + sz[0]
    if (dataEnd > infoPayloadEnd) break

    if (id[0] === ID_TIMECODE_SCALE && sz[0] >= 1 && sz[0] <= 8) {
      const parsed = readUintBE(header, dataStart, dataEnd)
      if (parsed > 0) timecodeScale = parsed
    } else if (id[0] === ID_DURATION && (sz[0] === 4 || sz[0] === 8)) {
      existingDur = { offset: dataStart, len: sz[0] }
    }
    cur = dataEnd
  }

  const durationTicks = (durationMs * 1_000_000) / timecodeScale

  if (existingDur) {
    const patchedHeader = header.slice(0, infoPayloadEnd)
    const durBytes = existingDur.len === 4 ? writeFloat32BE(durationTicks) : writeFloat64BE(durationTicks)
    patchedHeader.set(durBytes, existingDur.offset)
    return new Blob([patchedHeader, blob.slice(infoPayloadEnd)], { type: blob.type || 'video/webm' })
  }

  if (infoUnknown) return blob

  const durElem = new Uint8Array(11)
  durElem[0] = 0x44
  durElem[1] = 0x89
  durElem[2] = 0x88
  durElem.set(writeFloat64BE(durationTicks), 3)

  const newInfoSize = infoSizeVal + durElem.length
  const newInfoVint = encodeEbmlVint(newInfoSize, infoSizeLen)
  if (!newInfoVint) return blob

  const totalDelta = durElem.length + (newInfoVint.length - infoSizeLen)
  const parts: BlobPart[] = []

  if (segUnknown) {
    parts.push(header.slice(0, infoSizePos))
  } else {
    const newSegVint = encodeEbmlVint(Math.max(0, segVal + totalDelta), segSizeLen)
    if (!newSegVint) return blob
    parts.push(header.slice(0, segSizePos))
    parts.push(newSegVint as BlobPart)
    parts.push(header.slice(segSizePos + segSizeLen, infoSizePos))
  }

  parts.push(newInfoVint as BlobPart)
  parts.push(header.slice(infoPayloadStart, infoPayloadEnd))
  parts.push(durElem as BlobPart)
  parts.push(blob.slice(infoPayloadEnd))

  return new Blob(parts, { type: blob.type || 'video/webm' })
}
