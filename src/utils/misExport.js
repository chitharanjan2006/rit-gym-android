import { exportFile } from './fileDownload.js';

const escapeCsv = (val) => {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
};

/**
 * Exports one or more report sections to an Excel-compatible UTF-8 BOM CSV file.
 */
export function exportMisExcel(filename, sections = []) {
  const lines = [];
  for (const sec of sections) {
    lines.push(escapeCsv(sec.title));
    if (sec.headers?.length) {
      lines.push(sec.headers.map(escapeCsv).join(','));
    }
    for (const row of sec.rows || []) {
      lines.push(row.map(escapeCsv).join(','));
    }
    lines.push('');
  }
  const bom = '\uFEFF';
  const finalName = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  return exportFile({
    filename: finalName,
    mimeType: 'text/csv;charset=utf-8',
    data: bom + lines.join('\r\n'),
  });
}

const sanitizePdfText = (text) =>
  String(text ?? '')
    .replace(/₹/g, 'Rs.')
    .replace(/→/g, '->')
    .replace(/–|—/g, '-')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');

const wrapCellText = (text, maxChars = 18) => {
  const raw = sanitizePdfText(text).trim();
  if (!raw) return [''];
  const words = raw.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= maxChars) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
        current = lines.pop() || '';
      }
      continue;
    }

    if (`${current} ${word}`.length <= maxChars) {
      current = `${current} ${word}`;
    } else {
      lines.push(current);
      if (word.length <= maxChars) {
        current = word;
      } else {
        const chunks = [];
        for (let i = 0; i < word.length; i += maxChars) {
          chunks.push(word.slice(i, i + maxChars));
        }
        lines.push(...chunks.slice(0, -1));
        current = chunks[chunks.length - 1] || '';
      }
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
};

const computeColumnWidths = (headers = [], rows = [], totalWidth = 786) => {
  const colCount = Math.max(headers.length, ...rows.map((r) => r.length), 1);
  const weights = Array.from({ length: colCount }, (_, colIdx) => {
    const headerLen = String(headers[colIdx] ?? '').length;
    let maxRowLen = 0;
    for (const row of rows) {
      maxRowLen = Math.max(maxRowLen, String(row[colIdx] ?? '').length);
    }
    return Math.max(6, Math.min(Math.max(headerLen + 2, maxRowLen), 28)) + 3;
  });

  const weightSum = weights.reduce((sum, w) => sum + w, 0) || 1;
  const widths = weights.map((w) => (w / weightSum) * totalWidth);

  // Guarantee minimum readable column width when space allows
  const minWidth = Math.min(54, totalWidth / colCount);
  let deficit = 0;
  let surplus = 0;
  for (let i = 0; i < widths.length; i++) {
    if (widths[i] < minWidth) {
      deficit += minWidth - widths[i];
      widths[i] = minWidth;
    } else {
      surplus += widths[i] - minWidth;
    }
  }
  if (deficit > 0 && surplus > 0) {
    for (let i = 0; i < widths.length; i++) {
      if (widths[i] > minWidth) {
        widths[i] -= deficit * ((widths[i] - minWidth) / surplus);
      }
    }
  }
  return widths;
};

const fmtNum = (n) => Number(n).toFixed(2);

/**
 * Generates and downloads a valid multi-page binary PDF formatted with crisp vector tables.
 */
export function buildMisPdfBytes(title, subtitle, sections = []) {
  const PAGE_W = 842; // A4 Landscape width
  const PAGE_H = 595; // A4 Landscape height
  const MARGIN_X = 28;
  const MARGIN_TOP = 32;
  const MARGIN_BOTTOM = 36;
  const TABLE_W = PAGE_W - MARGIN_X * 2;

  const pages = [];
  let cmds = [];
  let cursorY = PAGE_H - MARGIN_TOP;

  const startNewPage = () => {
    if (cmds.length) pages.push(cmds);
    cmds = [];
    cursorY = PAGE_H - MARGIN_TOP;
  };

  const ensureSpace = (neededHeight) => {
    if (cursorY - neededHeight < MARGIN_BOTTOM) {
      startNewPage();
      return true;
    }
    return false;
  };

  const drawTextLine = (x, y, text, { font = 'F1', size = 8.5, rgb = '0.10 0.12 0.16' } = {}) => {
    const clean = sanitizePdfText(text);
    if (!clean) return;
    cmds.push('BT');
    cmds.push(`${rgb} rg`);
    cmds.push(`/${font} ${size} Tf`);
    cmds.push(`1 0 0 1 ${fmtNum(x)} ${fmtNum(y)} Tm`);
    cmds.push(`(${clean}) Tj`);
    cmds.push('ET');
  };

  const drawTableRow = (cells, colWidths, { isHeader = false, zebra = false } = {}) => {
    const font = isHeader ? 'F2' : 'F1';
    const fontSize = isHeader ? 8.2 : 8;
    const lineHeight = 10.5;
    const padTop = 6;
    const padBottom = 5;
    const padX = 5;

    const wrappedCells = colWidths.map((w, idx) => {
      const charCap = Math.max(4, Math.floor((w - padX * 2) / (isHeader ? 4.7 : 4.3)));
      return wrapCellText(cells[idx] ?? '', charCap);
    });

    const maxLines = Math.max(1, ...wrappedCells.map((l) => l.length));
    const rowH = padTop + maxLines * lineHeight + padBottom;
    const yBottom = cursorY - rowH;

    // Row fill
    if (isHeader) {
      cmds.push('0.11 0.14 0.19 rg');
    } else if (zebra) {
      cmds.push('0.96 0.97 0.98 rg');
    } else {
      cmds.push('1.00 1.00 1.00 rg');
    }
    cmds.push(`${fmtNum(MARGIN_X)} ${fmtNum(yBottom)} ${fmtNum(TABLE_W)} ${fmtNum(rowH)} re f`);

    // Red top accent line for table header
    if (isHeader) {
      cmds.push('0.86 0.15 0.15 rg');
      cmds.push(`${fmtNum(MARGIN_X)} ${fmtNum(cursorY - 2)} ${fmtNum(TABLE_W)} 2 re f`);
    }

    // Cell border gridlines (outer rect + column dividers)
    cmds.push(isHeader ? '0.20 0.24 0.31 RG' : '0.82 0.85 0.89 RG');
    cmds.push('0.55 w');
    cmds.push(`${fmtNum(MARGIN_X)} ${fmtNum(yBottom)} ${fmtNum(TABLE_W)} ${fmtNum(rowH)} re S`);

    let colX = MARGIN_X;
    for (let i = 0; i < colWidths.length; i++) {
      if (i > 0) {
        cmds.push(`${fmtNum(colX)} ${fmtNum(cursorY)} m ${fmtNum(colX)} ${fmtNum(yBottom)} l S`);
      }
      const lines = wrappedCells[i];
      for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const textY = cursorY - padTop - fontSize + 1 - lineIdx * lineHeight;
        drawTextLine(colX + padX, textY, lines[lineIdx], {
          font,
          size: fontSize,
          rgb: isHeader ? '1.00 1.00 1.00' : '0.12 0.15 0.20',
        });
      }
      colX += colWidths[i];
    }

    cursorY = yBottom;
  };

  // Document header banner on page 1
  const bannerH = 42;
  cmds.push('0.09 0.11 0.15 rg');
  cmds.push(`${fmtNum(MARGIN_X)} ${fmtNum(cursorY - bannerH)} ${fmtNum(TABLE_W)} ${fmtNum(bannerH)} re f`);
  cmds.push('0.86 0.15 0.15 rg');
  cmds.push(`${fmtNum(MARGIN_X)} ${fmtNum(cursorY - bannerH)} 4 ${fmtNum(bannerH)} re f`);
  drawTextLine(MARGIN_X + 14, cursorY - 17, title || 'GYM MIS Reports', {
    font: 'F2',
    size: 13.5,
    rgb: '1.00 1.00 1.00',
  });
  drawTextLine(MARGIN_X + 14, cursorY - 32, subtitle || `Generated ${new Date().toLocaleDateString()}`, {
    font: 'F1',
    size: 8.5,
    rgb: '0.80 0.84 0.90',
  });
  cursorY -= bannerH + 14;

  for (const sec of sections) {
    const headers = sec.headers || [];
    const rows = sec.rows || [];
    const colWidths = computeColumnWidths(headers, rows, TABLE_W);

    // Ensure section title + header + at least first row fit cleanly together
    ensureSpace(58);
    drawTextLine(MARGIN_X, cursorY - 11, `${sec.title} (${rows.length} record${rows.length === 1 ? '' : 's'})`, {
      font: 'F2',
      size: 10.5,
      rgb: '0.11 0.14 0.19',
    });
    cursorY -= 17;

    if (headers.length) {
      drawTableRow(headers, colWidths, { isHeader: true });
    }

    if (!rows.length) {
      ensureSpace(24);
      const emptyH = 22;
      cmds.push('0.98 0.98 0.99 rg');
      cmds.push(`${fmtNum(MARGIN_X)} ${fmtNum(cursorY - emptyH)} ${fmtNum(TABLE_W)} ${fmtNum(emptyH)} re f`);
      cmds.push('0.82 0.85 0.89 RG 0.55 w');
      cmds.push(`${fmtNum(MARGIN_X)} ${fmtNum(cursorY - emptyH)} ${fmtNum(TABLE_W)} ${fmtNum(emptyH)} re S`);
      drawTextLine(MARGIN_X + 8, cursorY - 14, 'No records matching current filters.', {
        font: 'F1',
        size: 8.5,
        rgb: '0.45 0.49 0.56',
      });
      cursorY -= emptyH;
    } else {
      for (let rIdx = 0; rIdx < rows.length; rIdx++) {
        const row = rows[rIdx];
        const estLines = Math.max(
          1,
          ...colWidths.map((w, cIdx) => {
            const cap = Math.max(4, Math.floor((w - 10) / 4.3));
            return wrapCellText(row[cIdx] ?? '', cap).length;
          })
        );
        const estHeight = 11 + estLines * 10.5;
        if (ensureSpace(estHeight)) {
          drawTextLine(MARGIN_X, cursorY - 11, `${sec.title} (cont.)`, {
            font: 'F2',
            size: 9.5,
            rgb: '0.35 0.39 0.45',
          });
          cursorY -= 16;
          if (headers.length) {
            drawTableRow(headers, colWidths, { isHeader: true });
          }
        }
        drawTableRow(row, colWidths, { zebra: rIdx % 2 === 1 });
      }
    }

    cursorY -= 14;
  }

  if (cmds.length || !pages.length) pages.push(cmds);

  // Add subtle footer with page numbering on every page
  const totalPages = pages.length;
  const finalizedStreams = pages.map((pageCmds, pIdx) => {
    const out = [...pageCmds];
    out.push('0.88 0.90 0.93 RG 0.5 w');
    out.push(`${fmtNum(MARGIN_X)} 24 m ${fmtNum(PAGE_W - MARGIN_X)} 24 l S`);
    out.push(`BT 0.45 0.49 0.55 rg /F1 7.5 Tf 1 0 0 1 ${fmtNum(MARGIN_X)} 13 Tm (RIT Gym MIS Report) Tj ET`);
    const pageLabel = `Page ${pIdx + 1} of ${totalPages}`;
    out.push(`BT 0.45 0.49 0.55 rg /F1 7.5 Tf 1 0 0 1 ${fmtNum(PAGE_W - MARGIN_X - 54)} 13 Tm (${pageLabel}) Tj ET`);
    return out.join('\n');
  });

  // Build PDF objects: 1=Catalog, 2=Pages, 3=Font F1, 4=Font F2, then 2 objects per page (Page + Content)
  const objects = [];
  const pageObjectIds = [];
  let nextObjId = 5;

  const pageEntries = finalizedStreams.map((streamStr) => {
    const pageId = nextObjId++;
    const contentId = nextObjId++;
    pageObjectIds.push(pageId);
    return { pageId, contentId, streamStr };
  });

  objects[1] = '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n';
  objects[2] = `2 0 obj\n<< /Type /Pages /Kids [${pageObjectIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageObjectIds.length} >>\nendobj\n`;
  objects[3] = '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n';
  objects[4] = '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n';

  for (const entry of pageEntries) {
    objects[entry.pageId] = `${entry.pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${entry.contentId} 0 R >>\nendobj\n`;
    objects[entry.contentId] = `${entry.contentId} 0 obj\n<< /Length ${entry.streamStr.length} >>\nstream\n${entry.streamStr}\nendstream\nendobj\n`;
  }

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = pdf.length;
    pdf += objects[id];
  }
  const xrefPos = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
  return pdf;
}

export function exportMisPdf(filename, title, subtitle, sections = []) {
  const pdf = buildMisPdfBytes(title, subtitle, sections);
  const finalName = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;
  return exportFile({
    filename: finalName,
    mimeType: 'application/pdf',
    data: pdf,
  });
}
