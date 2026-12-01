/**
 * Minimal IPP/2.0 message codec (RFC 8010). Enough for Get-Printer-Attributes,
 * Get-Jobs, Cancel-Job, Identify-Printer and Print-Job, including collections
 * (media-col) and the integer/enum/boolean/range/resolution/dateTime types.
 */

export const Op = {
  PrintJob: 0x0002,
  ValidateJob: 0x0004,
  CreateJob: 0x0005,
  SendDocument: 0x0006,
  CancelJob: 0x0008,
  GetJobAttributes: 0x0009,
  GetJobs: 0x000a,
  GetPrinterAttributes: 0x000b,
  CancelMyJobs: 0x003b,
  IdentifyPrinter: 0x003c
} as const

export const Group = {
  operation: 0x01,
  job: 0x02,
  end: 0x03,
  printer: 0x04,
  unsupported: 0x05
} as const

export const Tag = {
  unsupported: 0x10,
  unknown: 0x12,
  noValue: 0x13,
  integer: 0x21,
  boolean: 0x22,
  enum: 0x23,
  octetString: 0x30,
  dateTime: 0x31,
  resolution: 0x32,
  rangeOfInteger: 0x33,
  begCollection: 0x34,
  textWithLanguage: 0x35,
  nameWithLanguage: 0x36,
  endCollection: 0x37,
  text: 0x41,
  name: 0x42,
  keyword: 0x44,
  uri: 0x45,
  uriScheme: 0x46,
  charset: 0x47,
  naturalLanguage: 0x48,
  mimeMediaType: 0x49,
  memberAttrName: 0x4a
} as const

export interface Resolution { x: number; y: number; units: number }
export interface Range { lower: number; upper: number }
export type IppValue = string | number | boolean | Resolution | Range | Date | IppCollection | null
export interface IppCollection { [member: string]: IppValue | IppValue[] }

/** A value plus the IPP tag it should be written with. */
export interface Typed { tag: number; value: IppValue | IppValue[] }

export interface IppAttributes { [name: string]: IppValue[] }

export interface IppResponse {
  version: string
  statusCode: number
  requestId: number
  operation: IppAttributes
  printer: IppAttributes
  jobs: IppAttributes[]
  unsupported: IppAttributes
}

/* ------------------------------------------------------------------ encode */

class Writer {
  private chunks: number[] = []
  u8(n: number): void { this.chunks.push(n & 0xff) }
  u16(n: number): void { this.u8(n >> 8); this.u8(n) }
  i32(n: number): void { this.u8(n >>> 24); this.u8(n >>> 16); this.u8(n >>> 8); this.u8(n) }
  bytes(b: Uint8Array): void { for (const x of b) this.chunks.push(x) }
  out(): Uint8Array { return Uint8Array.from(this.chunks) }
}

const utf8 = new TextEncoder()

function encodeValueBytes(tag: number, v: IppValue): Uint8Array {
  const w = new Writer()
  switch (tag) {
    case Tag.integer:
    case Tag.enum:
      w.i32(Number(v))
      break
    case Tag.boolean:
      w.u8(v ? 1 : 0)
      break
    case Tag.rangeOfInteger: {
      const r = v as Range
      w.i32(r.lower); w.i32(r.upper)
      break
    }
    case Tag.resolution: {
      const r = v as Resolution
      w.i32(r.x); w.i32(r.y); w.u8(r.units ?? 3)
      break
    }
    case Tag.noValue:
    case Tag.unknown:
    case Tag.unsupported:
      break
    default:
      w.bytes(utf8.encode(String(v ?? '')))
  }
  return w.out()
}

function writeAttr(w: Writer, tag: number, name: string, value: IppValue): void {
  if (tag === Tag.begCollection) {
    w.u8(Tag.begCollection)
    const n = utf8.encode(name)
    w.u16(n.length); w.bytes(n); w.u16(0)
    const coll = value as IppCollection
    for (const [member, raw] of Object.entries(coll)) {
      const typed = toTyped(member, raw)
      const values = Array.isArray(typed.value) ? typed.value : [typed.value]
      // One memberAttrName record, then every value with an empty name (RFC 8010 §3.1.7).
      const m = utf8.encode(member)
      w.u8(Tag.memberAttrName); w.u16(0); w.u16(m.length); w.bytes(m)
      for (const val of values) writeAttr(w, typed.tag, '', val)
    }
    w.u8(Tag.endCollection); w.u16(0); w.u16(0)
    return
  }
  const n = utf8.encode(name)
  const b = encodeValueBytes(tag, value)
  w.u8(tag); w.u16(n.length); w.bytes(n); w.u16(b.length); w.bytes(b)
}

/** Picks a sensible tag for a plain JS value; pass a Typed to override. */
export function toTyped(name: string, v: IppValue | IppValue[] | Typed): Typed {
  if (v && typeof v === 'object' && 'tag' in (v as Typed) && 'value' in (v as Typed)) return v as Typed
  const sample = Array.isArray(v) ? v[0] : v
  let tag: number = Tag.keyword
  if (typeof sample === 'number') tag = ENUM_ATTRS.has(name) ? Tag.enum : Tag.integer
  else if (typeof sample === 'boolean') tag = Tag.boolean
  else if (sample && typeof sample === 'object' && !(sample instanceof Date)) {
    if ('x' in sample && 'units' in sample) tag = Tag.resolution
    else if ('lower' in sample) tag = Tag.rangeOfInteger
    else tag = Tag.begCollection
  } else if (typeof sample === 'string') {
    if (URI_ATTRS.has(name)) tag = Tag.uri
    else if (NAME_ATTRS.has(name)) tag = Tag.name
    else if (TEXT_ATTRS.has(name)) tag = Tag.text
    else if (name === 'attributes-charset') tag = Tag.charset
    else if (name === 'attributes-natural-language') tag = Tag.naturalLanguage
    else if (name === 'document-format') tag = Tag.mimeMediaType
  }
  return { tag, value: v as IppValue | IppValue[] }
}

const ENUM_ATTRS = new Set(['print-quality', 'orientation-requested', 'finishings', 'printer-state', 'job-state', 'operations-supported'])
const URI_ATTRS = new Set(['printer-uri', 'job-uri'])
const NAME_ATTRS = new Set(['requesting-user-name', 'job-name', 'document-name'])
const TEXT_ATTRS = new Set(['message'])

export interface IppRequest {
  operation: number
  requestId?: number
  operationAttrs: Record<string, IppValue | IppValue[] | Typed>
  jobAttrs?: Record<string, IppValue | IppValue[] | Typed>
}

export function encodeRequest(req: IppRequest): Uint8Array {
  const w = new Writer()
  w.u8(2); w.u8(0)
  w.u16(req.operation)
  w.i32(req.requestId ?? 1)
  const groups: [number, Record<string, IppValue | IppValue[] | Typed> | undefined][] = [
    [Group.operation, {
      'attributes-charset': 'utf-8',
      'attributes-natural-language': 'en-us',
      ...req.operationAttrs
    }],
    [Group.job, req.jobAttrs]
  ]
  for (const [g, attrs] of groups) {
    if (!attrs || Object.keys(attrs).length === 0) continue
    w.u8(g)
    for (const [name, raw] of Object.entries(attrs)) {
      const typed = toTyped(name, raw)
      const values = Array.isArray(typed.value) ? typed.value : [typed.value]
      values.forEach((v, i) => writeAttr(w, typed.tag, i === 0 ? name : '', v))
    }
  }
  w.u8(Group.end)
  return w.out()
}

/* ------------------------------------------------------------------ decode */

const utf8d = new TextDecoder()

class Reader {
  pos = 0
  constructor(private b: Uint8Array) {}
  get done(): boolean { return this.pos >= this.b.length }
  u8(): number { return this.b[this.pos++] }
  u16(): number { const v = (this.b[this.pos] << 8) | this.b[this.pos + 1]; this.pos += 2; return v }
  i32At(o: number): number { return ((this.b[o] << 24) | (this.b[o + 1] << 16) | (this.b[o + 2] << 8) | this.b[o + 3]) | 0 }
  slice(n: number): Uint8Array { const s = this.b.subarray(this.pos, this.pos + n); this.pos += n; return s }
}

function decodeValue(tag: number, raw: Uint8Array): IppValue {
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
  switch (tag) {
    case Tag.integer:
    case Tag.enum:
      return raw.length >= 4 ? dv.getInt32(0) : 0
    case Tag.boolean:
      return raw[0] === 1
    case Tag.rangeOfInteger:
      return { lower: dv.getInt32(0), upper: dv.getInt32(4) }
    case Tag.resolution:
      return { x: dv.getInt32(0), y: dv.getInt32(4), units: raw[8] }
    case Tag.dateTime: {
      if (raw.length < 11) return null
      const year = dv.getUint16(0)
      const d = new Date(Date.UTC(year, raw[2] - 1, raw[3], raw[4], raw[5], raw[6], raw[7] * 100))
      const sign = raw[8] === 0x2d ? 1 : -1 // '-' means local is behind UTC, so add the offset back
      d.setUTCMinutes(d.getUTCMinutes() + sign * (raw[9] * 60 + raw[10]))
      return d
    }
    case Tag.noValue:
    case Tag.unknown:
    case Tag.unsupported:
      return null
    case Tag.textWithLanguage:
    case Tag.nameWithLanguage: {
      const langLen = dv.getUint16(0)
      const textLen = dv.getUint16(2 + langLen)
      return utf8d.decode(raw.subarray(4 + langLen, 4 + langLen + textLen))
    }
    default:
      return utf8d.decode(raw)
  }
}

/** Reads one attribute value; recurses into collections. */
function readCollection(r: Reader): IppCollection {
  const coll: IppCollection = {}
  let member = ''
  while (!r.done) {
    const tag = r.u8()
    const nameLen = r.u16(); r.slice(nameLen)
    const valLen = r.u16()
    if (tag === Tag.endCollection) { r.slice(valLen); break }
    if (tag === Tag.memberAttrName) { member = utf8d.decode(r.slice(valLen)); continue }
    let value: IppValue
    if (tag === Tag.begCollection) { r.slice(valLen); value = readCollection(r) }
    else value = decodeValue(tag, r.slice(valLen))
    const existing = coll[member]
    if (existing === undefined) coll[member] = value
    else if (Array.isArray(existing)) existing.push(value)
    else coll[member] = [existing, value]
  }
  return coll
}

export function decodeResponse(bytes: Uint8Array): IppResponse {
  const r = new Reader(bytes)
  const res: IppResponse = {
    version: `${r.u8()}.${r.u8()}`,
    statusCode: r.u16(),
    requestId: 0,
    operation: {}, printer: {}, jobs: [], unsupported: {}
  }
  res.requestId = r.i32At(r.pos); r.pos += 4
  let current: IppAttributes = res.operation
  let lastName = ''
  while (!r.done) {
    const tag = r.u8()
    if (tag === Group.end) break
    if (tag < 0x10) {
      if (tag === Group.operation) current = res.operation
      else if (tag === Group.printer) current = res.printer
      else if (tag === Group.job) { current = {}; res.jobs.push(current) }
      else if (tag === Group.unsupported) current = res.unsupported
      else current = {}
      continue
    }
    const nameLen = r.u16()
    const name = nameLen ? utf8d.decode(r.slice(nameLen)) : lastName
    lastName = name
    const valLen = r.u16()
    let value: IppValue
    if (tag === Tag.begCollection) { r.slice(valLen); value = readCollection(r) }
    else value = decodeValue(tag, r.slice(valLen))
    ;(current[name] ??= []).push(value)
  }
  return res
}

export const isSuccess = (code: number): boolean => code < 0x0100

export function first<T = IppValue>(attrs: IppAttributes, name: string, fallback?: T): T {
  const v = attrs[name]?.[0]
  return (v === undefined || v === null ? fallback : v) as T
}

export const STATUS_TEXT: Record<number, string> = {
  0x0000: 'successful-ok',
  0x0001: 'successful-ok-ignored-or-substituted-attributes',
  0x0400: 'client-error-bad-request',
  0x0401: 'client-error-forbidden',
  0x0402: 'client-error-not-authenticated',
  0x0404: 'client-error-not-found',
  0x0406: 'client-error-not-possible',
  0x040a: 'client-error-document-format-not-supported',
  0x040b: 'client-error-attributes-or-values-not-supported',
  0x0500: 'server-error-internal-error',
  0x0507: 'server-error-busy',
  0x0509: 'server-error-not-accepting-jobs'
}
