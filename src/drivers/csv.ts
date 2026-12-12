// CSV (RFC 4180): quoted fields, "" for a quote, commas and line breaks inside quotes, CRLF or LF, BOM.

export interface CsvLimits { maxRows?: number; maxColumns?: number; maxCell?: number }

/** Rows of cells, each with the line it starts on. Blank lines are dropped. Throws on a file that's too big. */
export function parseCsv(text: string, { maxRows = 5000, maxColumns = 200, maxCell = 500 }: CsvLimits = {}) {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let start = 1;
  const endCell = () => {
    cells.push(cell);
    cell = '';
    if (cells.length > maxColumns) throw new Error('That file has too many columns to be a driver list.');
  };
  const endRow = () => {
    endCell();
    if (cells.length > 1 || cells[0].trim()) rows.push({ line: start, cells });
    cells = [];
    if (rows.length > maxRows + 1) throw new Error(`That file has more than ${maxRows} rows.`);
  };
  for (let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\n') line++;
    if (quoted) {
      if (c !== '"') { if (cell.length < maxCell) cell += c; }
      else if (text[i + 1] === '"') { if (cell.length < maxCell) cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') endCell();
    else if (c === '\n') { endRow(); start = line; }
    else if (c !== '\r' && cell.length < maxCell) cell += c;
  }
  if (quoted) throw new Error(`A quote opened on line ${start} is never closed.`);
  if (cell !== '' || cells.length) endRow();
  return rows;
}
