// Gün sonu Excel çıxarışı: Aldıqlarım | Verdiklərim (kontakt nömrəsi, maşın nömrəsi, maşının ili).
// Eyni sətir = eyni talon. Həm sayt, həm n8n (gün sonu hesabatı) bu faylı işlədir —
// n8n-də "export" sözləri silinib Code node-a köçürülür. Heç bir paketdən asılı deyil.

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr']

/** "2026-12-08" → "8 dekabr 2026" */
export function dayLong(day) {
  const p = String(day).slice(0, 10).split('-')
  return Number(p[2]) + ' ' + MONTHS[Number(p[1]) - 1] + ' ' + p[0]
}

/** WhatsApp profil adı: süslü hərflər adi hərfə çevrilir; içində hərf yoxdursa ("." , "🇦🇿") ad sayılmır */
export function cleanName(name) {
  const n = String(name || '').normalize('NFKC').replace(/\s+/g, ' ').trim()
  return n && !n.includes('@') && /\p{L}/u.test(n) ? n : ''
}

/** 994501111111@s.whatsapp.net + "Əli" → "Əli · 050 111 11 11"; adı yoxdursa yalnız nömrə; qrupda qrupun adı */
export function contactLabel(jid, name) {
  const j = String(jid || '')
  const n = cleanName(name)
  if (j.endsWith('@s.whatsapp.net')) {
    const d = j.split('@')[0]
    const num = /^994\d{9}$/.test(d) ? '0' + d.slice(3, 5) + ' ' + d.slice(5, 8) + ' ' + d.slice(8, 10) + ' ' + d.slice(10) : '+' + d
    return n ? n + ' · ' + num : num
  }
  if (j.endsWith('@g.us')) return n ? 'Qrup: ' + n : 'Qrup'
  return n || 'Naməlum'
}

/**
 * Bir günün hadisələrindən cədvəl sətirləri.
 * events: { direction:'in'|'out', happened_at, talon_id, chat_jid, chat_name, plate, talon_no, car_year }
 * Qayda: hər gələn talon bir sətir (eyni talon ikinci dəfə gəlibsə təkrar yazılmır), sağda onun
 * ilk verilişi; həmin talon başqasına da verilibsə altda sol tərəfi boş sətir; bu gün gəlməyib
 * verilən talonlar (köhnə qalıqlar) ən sonda, sol tərəf boş.
 */
export function ledger(events) {
  const ev = events.slice().sort((a, b) => Date.parse(a.happened_at) - Date.parse(b.happened_at))
  const side = (e) => ({
    contact: contactLabel(e.chat_jid, e.chat_name),
    plate: e.plate || e.talon_no || '',
    year: e.car_year || null,
  })
  const outs = ev.filter((e) => e.direction === 'out')
  const used = new Set()
  const seen = new Set()
  const rows = []
  for (const e of ev) {
    if (e.direction !== 'in' || seen.has(e.talon_id)) continue
    seen.add(e.talon_id)
    const mine = outs.filter((o) => o.talon_id === e.talon_id)
    mine.forEach((o) => used.add(o))
    rows.push([side(e), mine[0] ? side(mine[0]) : null])
    for (const o of mine.slice(1)) rows.push([null, side(o)])
  }
  for (const o of outs) if (!used.has(o)) rows.push([null, side(o)])
  return rows
}

// ---------------------------------------------------------------------------
// Minimal .xlsx yazıcı (OOXML + sıxılmamış zip)
// ---------------------------------------------------------------------------
const IN = 'FF1A7F5A', OUT = 'FF2457A6', LINE = 'FFBFC7CF'

const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="6">' +
  '<font><sz val="11"/><name val="Arial"/><family val="2"/></font>' +
  '<font><b/><sz val="11"/><name val="Arial"/><family val="2"/></font>' +
  '<font><b/><sz val="14"/><name val="Arial"/><family val="2"/></font>' +
  '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/></font>' +
  '<font><b/><sz val="10"/><name val="Arial"/><family val="2"/></font>' +
  '<font><i/><sz val="10"/><color rgb="FF6E7781"/><name val="Arial"/><family val="2"/></font>' +
  '</fonts>' +
  '<fills count="4">' +
  '<fill><patternFill patternType="none"/></fill>' +
  '<fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="' + IN + '"/><bgColor indexed="64"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="' + OUT + '"/><bgColor indexed="64"/></patternFill></fill>' +
  '</fills>' +
  '<borders count="4">' +
  '<border><left/><right/><top/><bottom/><diagonal/></border>' +
  '<border><left style="thin"><color rgb="' + LINE + '"/></left><right style="thin"><color rgb="' + LINE + '"/></right>' +
  '<top style="thin"><color rgb="' + LINE + '"/></top><bottom style="thin"><color rgb="' + LINE + '"/></bottom><diagonal/></border>' +
  '<border><left/><right/><top/><bottom style="medium"><color rgb="' + IN + '"/></bottom><diagonal/></border>' +
  '<border><left/><right/><top/><bottom style="medium"><color rgb="' + OUT + '"/></bottom><diagonal/></border>' +
  '</borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="12">' +
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' + // 0
  '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>' + // 1 başlıq
  '<xf numFmtId="0" fontId="3" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' + // 2 ALDIQLARIM
  '<xf numFmtId="0" fontId="3" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' + // 3 VERDİKLƏRİM
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' + // 4
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' + // 5
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' + // 6
  '<xf numFmtId="0" fontId="4" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' + // 7
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' + // 8 kontakt
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' + // 9 nömrə
  '<xf numFmtId="1" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>' + // 10 il
  '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>' + // 11 boş gün
  '</cellXfs>' +
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
  '</styleSheet>'

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  // XML-də icazəsiz idarəetmə simvollarını at
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')

function cellStr(ref, s, text) {
  return '<c r="' + ref + '" s="' + s + '" t="inlineStr"><is><t xml:space="preserve">' + esc(text) + '</t></is></c>'
}
function cellNum(ref, s, n) {
  return '<c r="' + ref + '" s="' + s + '"><v>' + n + '</v></c>'
}
function cellEmpty(ref, s) {
  return '<c r="' + ref + '" s="' + s + '"/>'
}

function sheetXml(day, rows) {
  const L = ['A', 'B', 'C'], R = ['E', 'F', 'G']
  const x = []
  x.push('<row r="1" ht="24" customHeight="1">' + cellStr('A1', 1, 'Talon hesabatı · ' + dayLong(day)) + '</row>')
  x.push('<row r="2" ht="22" customHeight="1">' + cellStr('A2', 2, 'ALDIQLARIM') + cellEmpty('B2', 2) + cellEmpty('C2', 2) +
    cellStr('E2', 3, 'VERDİKLƏRİM') + cellEmpty('F2', 3) + cellEmpty('G2', 3) + '</row>')
  const H = ['Kontakt (ad · nömrə)', 'Maşın nömrəsi', 'Maşının ili']
  x.push('<row r="3" ht="18" customHeight="1">' +
    cellStr('A3', 4, H[0]) + cellStr('B3', 4, H[1]) + cellStr('C3', 5, H[2]) +
    cellStr('E3', 6, H[0]) + cellStr('F3', 6, H[1]) + cellStr('G3', 7, H[2]) + '</row>')
  const merges = ['A1:G1', 'A2:C2', 'E2:G2']
  if (!rows.length) {
    x.push('<row r="4" ht="20" customHeight="1">' + cellStr('A4', 11, 'Bu gün talon yoxdur') + '</row>')
    merges.push('A4:G4')
  }
  rows.forEach(([l, r], i) => {
    const n = 4 + i
    let c = ''
    ;[[l, L], [r, R]].forEach(([side, cols]) => {
      c += side && side.contact ? cellStr(cols[0] + n, 8, side.contact) : cellEmpty(cols[0] + n, 8)
      c += side && side.plate ? cellStr(cols[1] + n, 9, side.plate) : cellEmpty(cols[1] + n, 9)
      c += side && side.year ? cellNum(cols[2] + n, 10, side.year) : cellEmpty(cols[2] + n, 10)
    })
    x.push('<row r="' + n + '" ht="20" customHeight="1">' + c + '</row>')
  })
  const last = Math.max(4, 3 + rows.length)
  const widths = [30, 12, 8, 3, 30, 12, 8]
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
    '<dimension ref="A1:G' + last + '"/>' +
    '<sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane ySplit="3" topLeftCell="A4" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    '<sheetFormatPr defaultRowHeight="15"/>' +
    '<cols>' + widths.map((w, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols>' +
    '<sheetData>' + x.join('') + '</sheetData>' +
    '<mergeCells count="' + merges.length + '">' + merges.map((m) => '<mergeCell ref="' + m + '"/>').join('') + '</mergeCells>' +
    '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
    '<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>' +
    '</worksheet>'
}

// --- zip (store) ---
function utf8(s) {
  const out = []
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1)
      if (d >= 0xdc00 && d <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00); i++ }
    }
    if (c < 0x80) out.push(c)
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63))
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63))
  }
  return Uint8Array.from(out)
}
let CRC_T = null
function crc32(b) {
  if (!CRC_T) {
    CRC_T = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      CRC_T[n] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (let i = 0; i < b.length; i++) c = CRC_T[(c ^ b[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function zip(files) {
  const parts = [], central = []
  let off = 0
  const u16 = (v) => [v & 255, (v >>> 8) & 255]
  const u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255]
  const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1
  for (const f of files) {
    const name = utf8(f.name), data = utf8(f.text), crc = crc32(data)
    const head = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(DOS_TIME), u16(DOS_DATE),
      u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0))
    parts.push(Uint8Array.from(head), name, data)
    central.push(Uint8Array.from([].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(DOS_TIME), u16(DOS_DATE),
      u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(off))), name)
    off += head.length + name.length + data.length
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0)
  const end = Uint8Array.from([].concat(u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
    u32(cdSize), u32(off), u16(0)))
  const all = parts.concat(central, [end])
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0))
  let p = 0
  for (const a of all) { out.set(a, p); p += a.length }
  return out
}

/** Vərəq adı: "8 dekabr"; fərqli illərdən eyni gün varsa ili də yazılır */
function sheetNames(days) {
  const short = days.map((d) => { const p = d.split('-'); return Number(p[2]) + ' ' + MONTHS[Number(p[1]) - 1] })
  return short.map((s, i) => (short.indexOf(s) !== short.lastIndexOf(s) ? s + ' ' + days[i].slice(0, 4) : s))
}

/**
 * days: [{ day:'2026-12-08', events:[...] }] — hər gün ayrı vərəq.
 * Qaytarır: Uint8Array (.xlsx faylının baytları)
 */
export function buildXlsx(days) {
  const names = sheetNames(days.map((d) => d.day))
  const files = [
    { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      days.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') +
      '</Types>' },
    { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>' },
    { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<bookViews><workbookView activeTab="' + Math.max(0, days.length - 1) + '"/></bookViews><sheets>' +
      names.map((n, i) => '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') +
      '</sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      days.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') +
      '<Relationship Id="rId' + (days.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>' },
    { name: 'xl/styles.xml', text: STYLES },
  ]
  days.forEach((d, i) => files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', text: sheetXml(d.day, ledger(d.events)) }))
  return zip(files)
}
