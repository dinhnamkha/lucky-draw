/*
 * xlsx-lite.js
 * A dependency-free, offline .xlsx reader/writer.
 * Written from scratch (no SheetJS / no CDN) so the app never needs network access.
 *
 * Implements just enough of the OOXML spreadsheet + ZIP formats to:
 *   - read the first sheet of a real Excel-generated .xlsx (DEFLATE-compressed) file
 *   - write a minimal valid .xlsx (uncompressed / STORE) that Excel can open
 *
 * Exposed as global `XLSXLite` in the browser, and via module.exports under Node
 * (Node export only exists so this file can be unit-tested with `node`, the
 * shipped app never requires Node).
 */
(function (root) {
  'use strict';

  // ---------------------------------------------------------------------
  // CRC32 (needed for every ZIP entry header, even uncompressed ones)
  // ---------------------------------------------------------------------
  var CRC_TABLE = null;
  function makeCrcTable() {
    var table = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[n] = c >>> 0;
    }
    return table;
  }
  function crc32(bytes) {
    if (!CRC_TABLE) CRC_TABLE = makeCrcTable();
    var crc = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
    }
    return (crc ^ 0xFFFFFFFF) >>> 0;
  }

  // ---------------------------------------------------------------------
  // Raw DEFLATE decoder (RFC 1951) — real Excel files compress their XML,
  // so reading arbitrary .xlsx files requires inflating them ourselves.
  // ---------------------------------------------------------------------
  function BitReader(data) {
    this.data = data;
    this.pos = 0;
    this.bitBuf = 0;
    this.bitCnt = 0;
  }
  BitReader.prototype.getBit = function () {
    if (this.bitCnt === 0) {
      this.bitBuf = this.data[this.pos++];
      this.bitCnt = 8;
    }
    var bit = this.bitBuf & 1;
    this.bitBuf >>>= 1;
    this.bitCnt--;
    return bit;
  };
  BitReader.prototype.getBits = function (n) {
    var val = 0;
    for (var i = 0; i < n; i++) val |= this.getBit() << i;
    return val >>> 0;
  };
  BitReader.prototype.align = function () {
    this.bitBuf = 0;
    this.bitCnt = 0;
  };

  // Canonical Huffman tree as nested 2-child arrays; a leaf is stored as a
  // plain number (the symbol), an internal node is a [child0, child1] array.
  function buildHuffmanTree(codeLengths) {
    var maxBits = 0;
    for (var i = 0; i < codeLengths.length; i++) if (codeLengths[i] > maxBits) maxBits = codeLengths[i];
    var blCount = new Array(maxBits + 1).fill(0);
    for (i = 0; i < codeLengths.length; i++) if (codeLengths[i] > 0) blCount[codeLengths[i]]++;
    blCount[0] = 0;
    var nextCode = new Array(maxBits + 1).fill(0);
    var code = 0;
    for (var bits = 1; bits <= maxBits; bits++) {
      code = (code + blCount[bits - 1]) << 1;
      nextCode[bits] = code;
    }
    var root = [null, null];
    for (var sym = 0; sym < codeLengths.length; sym++) {
      var len = codeLengths[sym];
      if (!len) continue;
      var c = nextCode[len]++;
      var node = root;
      for (var b = len - 1; b >= 1; b--) {
        var bit = (c >> b) & 1;
        if (node[bit] === null) node[bit] = [null, null];
        node = node[bit];
      }
      node[c & 1] = sym;
    }
    return root;
  }
  function decodeSymbol(br, tree) {
    var node = tree;
    for (;;) {
      var bit = br.getBit();
      var next = node[bit];
      if (next === null) throw new Error('Invalid Huffman code while inflating xlsx data');
      if (typeof next === 'number') return next;
      node = next;
    }
  }

  var LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  var FIXED_LIT_TREE = null, FIXED_DIST_TREE = null;
  function getFixedTrees() {
    if (!FIXED_LIT_TREE) {
      var lens = new Array(288);
      for (var i = 0; i <= 143; i++) lens[i] = 8;
      for (i = 144; i <= 255; i++) lens[i] = 9;
      for (i = 256; i <= 279; i++) lens[i] = 7;
      for (i = 280; i <= 287; i++) lens[i] = 8;
      FIXED_LIT_TREE = buildHuffmanTree(lens);
      FIXED_DIST_TREE = buildHuffmanTree(new Array(30).fill(5));
    }
    return { lit: FIXED_LIT_TREE, dist: FIXED_DIST_TREE };
  }

  function inflateRaw(data) {
    var br = new BitReader(data);
    var outBuf = new Uint8Array(Math.max(1024, data.length * 3));
    var outLen = 0;
    function ensure(n) {
      if (outLen + n > outBuf.length) {
        var newLen = outBuf.length * 2;
        while (newLen < outLen + n) newLen *= 2;
        var nb = new Uint8Array(newLen);
        nb.set(outBuf.subarray(0, outLen));
        outBuf = nb;
      }
    }
    var final = 0;
    do {
      final = br.getBit();
      var type = br.getBits(2);
      if (type === 0) {
        br.align();
        var len = data[br.pos] | (data[br.pos + 1] << 8);
        br.pos += 4; // skip LEN + NLEN
        ensure(len);
        for (var i = 0; i < len; i++) outBuf[outLen++] = data[br.pos++];
      } else if (type === 1 || type === 2) {
        var litTree, distTree;
        if (type === 1) {
          var fixed = getFixedTrees();
          litTree = fixed.lit;
          distTree = fixed.dist;
        } else {
          var hlit = br.getBits(5) + 257;
          var hdist = br.getBits(5) + 1;
          var hclen = br.getBits(4) + 4;
          var clLens = new Array(19).fill(0);
          for (i = 0; i < hclen; i++) clLens[CL_ORDER[i]] = br.getBits(3);
          var clTree = buildHuffmanTree(clLens);
          var allLens = [];
          while (allLens.length < hlit + hdist) {
            var sym = decodeSymbol(br, clTree);
            if (sym < 16) {
              allLens.push(sym);
            } else if (sym === 16) {
              var rep = br.getBits(2) + 3;
              var prev = allLens[allLens.length - 1];
              for (var r1 = 0; r1 < rep; r1++) allLens.push(prev);
            } else if (sym === 17) {
              var rep2 = br.getBits(3) + 3;
              for (var r2 = 0; r2 < rep2; r2++) allLens.push(0);
            } else {
              var rep3 = br.getBits(7) + 11;
              for (var r3 = 0; r3 < rep3; r3++) allLens.push(0);
            }
          }
          litTree = buildHuffmanTree(allLens.slice(0, hlit));
          distTree = buildHuffmanTree(allLens.slice(hlit, hlit + hdist));
        }
        for (;;) {
          var s = decodeSymbol(br, litTree);
          if (s < 256) {
            ensure(1);
            outBuf[outLen++] = s;
          } else if (s === 256) {
            break;
          } else {
            var idx = s - 257;
            var length = LENGTH_BASE[idx] + br.getBits(LENGTH_EXTRA[idx]);
            var distSym = decodeSymbol(br, distTree);
            var distance = DIST_BASE[distSym] + br.getBits(DIST_EXTRA[distSym]);
            ensure(length);
            var srcPos = outLen - distance;
            for (var j = 0; j < length; j++) {
              outBuf[outLen] = outBuf[srcPos];
              outLen++; srcPos++;
            }
          }
        }
      } else {
        throw new Error('Unsupported DEFLATE block type');
      }
    } while (final === 0);
    return outBuf.subarray(0, outLen);
  }

  // ---------------------------------------------------------------------
  // Minimal ZIP reader/writer
  // ---------------------------------------------------------------------
  function readZipEntries(buffer) {
    var data = new Uint8Array(buffer);
    var dv = new DataView(buffer);
    if (data.length < 22) throw new Error('File quá nhỏ, không phải file .xlsx hợp lệ');
    var lowerBound = Math.max(0, data.length - 22 - 65557);
    var eocdPos = -1;
    for (var i = data.length - 22; i >= lowerBound; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocdPos = i; break; }
    }
    if (eocdPos === -1) throw new Error('Không tìm thấy cấu trúc ZIP hợp lệ trong file .xlsx');
    var entryCount = dv.getUint16(eocdPos + 10, true);
    var cdOffset = dv.getUint32(eocdPos + 16, true);
    var entries = {};
    var pos = cdOffset;
    var decoder = new TextDecoder('utf-8');
    for (var e = 0; e < entryCount; e++) {
      if (dv.getUint32(pos, true) !== 0x02014b50) throw new Error('Central directory bị hỏng trong file .xlsx');
      var method = dv.getUint16(pos + 10, true);
      var crc = dv.getUint32(pos + 16, true);
      var compSize = dv.getUint32(pos + 20, true);
      var uncompSize = dv.getUint32(pos + 24, true);
      var nameLen = dv.getUint16(pos + 28, true);
      var extraLen = dv.getUint16(pos + 30, true);
      var commentLen = dv.getUint16(pos + 32, true);
      var localHeaderOffset = dv.getUint32(pos + 42, true);
      var nameBytes = data.subarray(pos + 46, pos + 46 + nameLen);
      var name = decoder.decode(nameBytes);
      entries[name] = { method: method, crc: crc, compSize: compSize, uncompSize: uncompSize, localHeaderOffset: localHeaderOffset };
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return { data: data, dv: dv, entries: entries };
  }

  function extractEntry(zip, name) {
    var e = zip.entries[name];
    if (!e) return null;
    var data = zip.data, dv = zip.dv;
    var lpos = e.localHeaderOffset;
    if (dv.getUint32(lpos, true) !== 0x04034b50) throw new Error('Local file header bị hỏng: ' + name);
    var nameLen = dv.getUint16(lpos + 26, true);
    var extraLen = dv.getUint16(lpos + 28, true);
    var dataStart = lpos + 30 + nameLen + extraLen;
    var compData = data.subarray(dataStart, dataStart + e.compSize);
    if (e.method !== 0 && e.method !== 8) throw new Error('Phương thức nén không được hỗ trợ (' + e.method + ') trong file: ' + name);
    var content = e.method === 8 ? inflateRaw(compData) : compData;
    if (crc32(content) !== e.crc) throw new Error('nội dung file không còn nguyên vẹn. Hãy tải hoặc chép lại file, hoặc mở bằng Excel rồi lưu thành file mới.');
    return content;
  }

  function writeZip(files) {
    var parts = [];
    var centralParts = [];
    var offset = 0;
    var encoder = new TextEncoder();
    var now = new Date();
    var dosTime = ((now.getHours() & 0x1F) << 11) | ((now.getMinutes() & 0x3F) << 5) | (Math.floor(now.getSeconds() / 2) & 0x1F);
    var dosDate = (((now.getFullYear() - 1980) & 0x7F) << 9) | (((now.getMonth() + 1) & 0xF) << 5) | (now.getDate() & 0x1F);

    files.forEach(function (file) {
      var nameBytes = encoder.encode(file.name);
      var data = file.data;
      var crc = crc32(data);

      var localHeader = new Uint8Array(30);
      var ldv = new DataView(localHeader.buffer);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true);
      ldv.setUint16(6, 0, true);
      ldv.setUint16(8, 0, true); // method 0 = store (no compression)
      ldv.setUint16(10, dosTime, true);
      ldv.setUint16(12, dosDate, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, data.length, true);
      ldv.setUint32(22, data.length, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      parts.push(localHeader, nameBytes, data);

      var central = new Uint8Array(46);
      var cdv = new DataView(central.buffer);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, dosTime, true);
      cdv.setUint16(14, dosDate, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, data.length, true);
      cdv.setUint32(24, data.length, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      centralParts.push(central, nameBytes);

      offset += localHeader.length + nameBytes.length + data.length;
    });

    var centralStart = offset;
    var centralSize = 0;
    centralParts.forEach(function (p) { centralSize += p.length; });

    var eocd = new Uint8Array(22);
    var edv = new DataView(eocd.buffer);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(8, files.length, true);
    edv.setUint16(10, files.length, true);
    edv.setUint32(12, centralSize, true);
    edv.setUint32(16, centralStart, true);

    var allParts = parts.concat(centralParts, [eocd]);
    var totalLen = 0;
    allParts.forEach(function (p) { totalLen += p.length; });
    var out = new Uint8Array(totalLen);
    var o = 0;
    allParts.forEach(function (p) { out.set(p, o); o += p.length; });
    return out;
  }

  // ---------------------------------------------------------------------
  // Tiny regex-based XML reader (avoids depending on DOMParser so the
  // same code can run for Node-side unit tests and in the browser).
  // ---------------------------------------------------------------------
  function xmlEscape(str) {
    return String(str)
      .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, ' ') // Excel refuses a file that holds these
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }
  function xmlUnescape(str) {
    return String(str)
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
      .replace(/&#x([0-9a-fA-F]+);/g, function (_, h) { return String.fromCodePoint(parseInt(h, 16)); })
      .replace(/&#(\d+);/g, function (_, d) { return String.fromCodePoint(parseInt(d, 10)); })
      .replace(/&amp;/g, '&');
  }
  function parseAttrs(attrStr) {
    var attrs = {};
    var re = /([a-zA-Z_:][\w:.-]*)\s*=\s*"([^"]*)"/g;
    var m;
    while ((m = re.exec(attrStr))) attrs[m[1]] = xmlUnescape(m[2]);
    return attrs;
  }
  // Flat (non-hierarchical) scan for `<tag ...>...</tag>` or `<tag .../>`.
  // Good enough here because none of the OOXML tags we read nest themselves.
  function extractElements(xml, tag) {
    var re = new RegExp('<' + tag + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</' + tag + '>)', 'g');
    var out = [];
    var m;
    while ((m = re.exec(xml))) out.push({ attrs: parseAttrs(m[1]), inner: m[2] || '' });
    return out;
  }

  function colIndexToLetters(idx) {
    var n = idx + 1, s = '';
    while (n > 0) {
      var rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }
  function lettersToColIndex(letters) {
    var n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n - 1;
  }

  // The words of one text cell: without the Japanese reading aid Excel keeps beside them (rPh), and with
  // Excel's own _x000D_ notation for control characters turned into a space.
  function cellText(inner) {
    var text = extractElements(inner.replace(/<rPh\b[\s\S]*?<\/rPh>/g, ''), 't').map(function (t) { return xmlUnescape(t.inner); }).join('');
    return text.replace(/_x([0-9A-Fa-f]{4})_/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); })
      .replace(/[\x00-\x08\x0b-\x1f]/g, ' ');
  }
  function parseSharedStrings(xml) {
    return xml ? extractElements(xml, 'si').map(function (si) { return cellText(si.inner); }) : [];
  }

  // How each cell style shows a whole number: { prefix, digits } for formats such as 0000 or "NV"0000, otherwise null.
  function parseCodeFormats(xml) {
    var codes = {}, block = extractElements(xml || '', 'cellXfs')[0];
    extractElements(xml || '', 'numFmt').forEach(function (f) { codes[f.attrs.numFmtId] = f.attrs.formatCode || ''; });
    return (block ? extractElements(block.inner, 'xf') : []).map(function (xf) {
      var m = /^((?:"[^"]*"|\\.)*)(0+)(?:;|$)/.exec(codes[xf.attrs.numFmtId] || '');
      return m ? { prefix: m[1].replace(/"([^"]*)"|\\(.)/g, function (_, quoted, single) { return quoted === undefined ? single : quoted; }), digits: m[2].length } : null;
    });
  }

  // codeFormats: pass it to get numbers as Excel shows them (7 formatted 0000 is 0007); leave it out for the plain value.
  function parseWorksheetRows(xml, sharedStrings, codeFormats) {
    var rows = extractElements(xml, 'row');
    var rowData = [];
    var maxCol = 0;
    rows.forEach(function (row) {
      var rNum = parseInt(row.attrs.r, 10) || (rowData.length + 1);
      var cells = extractElements(row.inner, 'c');
      var rowArr = [];
      cells.forEach(function (cell) {
        var ref = cell.attrs.r || '';
        var m = ref.match(/^[A-Za-z]+/);
        var colIdx = m ? lettersToColIndex(m[0]) : rowArr.length;
        var type = cell.attrs.t;
        var value = '';
        if (type === 's') {
          var vEl = extractElements(cell.inner, 'v')[0];
          var idx = vEl ? parseInt(xmlUnescape(vEl.inner), 10) : NaN;
          if (idx >= 0 && (!sharedStrings || sharedStrings[idx] === undefined)) throw new Error('phần chữ trong file bị thiếu. Hãy tải hoặc chép lại file.');
          value = idx >= 0 ? sharedStrings[idx] : '';
        } else if (type === 'inlineStr') {
          var isEl = extractElements(cell.inner, 'is')[0];
          if (isEl) value = cellText(isEl.inner);
        } else {
          var v2 = extractElements(cell.inner, 'v')[0];
          value = v2 ? xmlUnescape(v2.inner) : '';
          if ((!type || type === 'n') && /[.eE]/.test(value) && Number.isInteger(Number(value))) value = String(Number(value)); // some programs write 7 as 7.0
          var shown = codeFormats && (!type || type === 'n') && /^\d+$/.test(value) && codeFormats[cell.attrs.s];
          if (shown) value = shown.prefix + value.padStart(shown.digits, '0');
        }
        if (colIdx > maxCol) maxCol = colIdx;
        rowArr[colIdx] = value;
      });
      rowData[rNum - 1] = rowArr;
    });
    var result = [];
    for (var i = 0; i < rowData.length; i++) {
      var r = rowData[i] || [];
      var dense = [];
      for (var c = 0; c <= maxCol; c++) dense.push(r[c] !== undefined ? r[c] : '');
      result.push(dense);
    }
    return result;
  }

  function read(arrayBuffer) {
    var zip = readZipEntries(arrayBuffer);
    var decoder = new TextDecoder('utf-8');
    var wbBytes = extractEntry(zip, 'xl/workbook.xml');
    if (!wbBytes) throw new Error('File .xlsx thiếu xl/workbook.xml, có thể file bị hỏng');
    var workbookXml = decoder.decode(wbBytes);
    var relsBytes = extractEntry(zip, 'xl/_rels/workbook.xml.rels');
    var relsXml = relsBytes ? decoder.decode(relsBytes) : '';
    var relMap = {};
    extractElements(relsXml, 'Relationship').forEach(function (r) { relMap[r.attrs.Id] = r.attrs.Target; });

    var sharedStrings = [];
    var sstBytes = extractEntry(zip, 'xl/sharedStrings.xml');
    if (sstBytes) sharedStrings = parseSharedStrings(decoder.decode(sstBytes));

    var stylesBytes = extractEntry(zip, 'xl/styles.xml');
    var codeFormats = parseCodeFormats(stylesBytes && decoder.decode(stylesBytes));

    var sheetNames = [];
    var visible = []; // sheets a person sees when opening the file
    var sheets = {};
    var shown = {}; // same rows, whole numbers written the way Excel shows them
    extractElements(workbookXml, 'sheet').forEach(function (s, i) {
      var name = s.attrs.name || ('Sheet' + (i + 1));
      var rId = s.attrs['r:id'] || s.attrs.id;
      var target = relMap[rId] || ('worksheets/sheet' + (i + 1) + '.xml');
      target = target.replace(/^\/xl\//, ''); // some programs write the full path (/xl/worksheets/...)
      if (!/^xl\//.test(target)) target = 'xl/' + target.replace(/^\.?\//, '');
      var shBytes = extractEntry(zip, target);
      if (!shBytes) return;
      sheetNames.push(name);
      if (!s.attrs.state || s.attrs.state === 'visible') visible.push(name);
      var sheetXml = decoder.decode(shBytes);
      sheets[name] = parseWorksheetRows(sheetXml, sharedStrings);
      shown[name] = parseWorksheetRows(sheetXml, sharedStrings, codeFormats);
    });
    return { sheetNames: sheetNames, visible: visible.length ? visible : sheetNames, sheets: sheets, shown: shown };
  }

  function buildSheetXml(rows2D) {
    var rowsXml = '';
    for (var r = 0; r < rows2D.length; r++) {
      var row = rows2D[r] || [];
      var cellsXml = '';
      for (var c = 0; c < row.length; c++) {
        var val = row[c];
        if (val === undefined || val === null || val === '') continue;
        var ref = colIndexToLetters(c) + (r + 1);
        cellsXml += '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlEscape(val) + '</t></is></c>';
      }
      rowsXml += '<row r="' + (r + 1) + '">' + cellsXml + '</row>';
    }
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + rowsXml + '</sheetData></worksheet>';
  }

  function write(rows2D, sheetName) {
    sheetName = sheetName || 'Sheet1';
    var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '</Types>';
    var rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>';
    var workbookXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="' + xmlEscape(sheetName) + '" sheetId="1" r:id="rId1"/></sheets></workbook>';
    var workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '</Relationships>';
    var sheetXml = buildSheetXml(rows2D);

    var encoder = new TextEncoder();
    var files = [
      { name: '[Content_Types].xml', data: encoder.encode(contentTypes) },
      { name: '_rels/.rels', data: encoder.encode(rootRels) },
      { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
      { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRels) },
      { name: 'xl/worksheets/sheet1.xml', data: encoder.encode(sheetXml) }
    ];
    return writeZip(files);
  }

  function downloadWorkbook(rows2D, filename, sheetName) {
    var bytes = write(rows2D, sheetName);
    var blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  var XLSXLite = {
    read: read,
    write: write,
    downloadWorkbook: downloadWorkbook,
    _internal: { crc32: crc32, inflateRaw: inflateRaw, writeZip: writeZip, readZipEntries: readZipEntries }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = XLSXLite;
  if (typeof window !== 'undefined') window.XLSXLite = XLSXLite;
})(typeof window !== 'undefined' ? window : globalThis);
