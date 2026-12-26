import { strToU8, zipSync } from "fflate";
import type { Cell, Sheet } from "./reporting";

function amount(value: bigint) {
  const a = value < 0n ? -value : value;
  return (
    (value < 0n ? "-" : "") +
    String(a / 100n) +
    "." +
    String(a % 100n).padStart(2, "0")
  );
}
function csvValue(cell: Cell) {
  if (typeof cell === "bigint") return amount(cell);
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(cell) ? "'" + cell : cell;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export const csv = (s: Sheet) =>
  "\ufeff" +
  [s.columns, ...s.rows].map((row) => row.map(csvValue).join(",")).join("\r\n");
const xml = (s: string) =>
  s
    .replace(/[\p{Cc}]/gu, " ")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
export function workbook(sheet: Sheet) {
  const ns = "http://schemas.openxmlformats.org";
  const main = ns + "/spreadsheetml/2006/main";
  const office = ns + "/officeDocument/2006/relationships";
  const rel = (type: string, target: string) =>
    '<Relationships xmlns="' +
    ns +
    '/package/2006/relationships"><Relationship Id="rId1" Type="' +
    office +
    "/" +
    type +
    '" Target="' +
    target +
    '"/></Relationships>';
  const rows = [sheet.columns, ...sheet.rows]
    .map(
      (row, i) =>
        '<row r="' +
        (i + 1) +
        '">' +
        row
          .map((c, j) => {
            const ref = String.fromCharCode(65 + j) + (i + 1);
            // Excel rounds large numbers after 15 significant digits. Keep those exact as text.
            if (
              typeof c === "bigint" &&
              c > -1000000000000000n &&
              c < 1000000000000000n
            )
              return '<c r="' + ref + '"><v>' + amount(c) + "</v></c>";
            return (
              '<c r="' +
              ref +
              '" t="inlineStr"><is><t xml:space="preserve">' +
              xml(typeof c === "bigint" ? amount(c) : c) +
              "</t></is></c>"
            );
          })
          .join("") +
        "</row>",
    )
    .join("");
  return zipSync({
    "[Content_Types].xml": strToU8(
      '<Types xmlns="' +
        ns +
        '/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    ),
    "_rels/.rels": strToU8(rel("officeDocument", "xl/workbook.xml")),
    "xl/workbook.xml": strToU8(
      '<workbook xmlns="' +
        main +
        '" xmlns:r="' +
        office +
        '"><sheets><sheet name="Report" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      rel("worksheet", "worksheets/sheet1.xml"),
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      '<worksheet xmlns="' +
        main +
        '"><cols><col min="1" max="' +
        sheet.columns.length +
        '" width="25" customWidth="1"/></cols><sheetData>' +
        rows +
        "</sheetData></worksheet>",
    ),
  });
}
export function download(sheet: Sheet, name: string, xlsx: boolean) {
  const content = xlsx ? new Uint8Array(workbook(sheet)) : csv(sheet);
  const type = xlsx
    ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : "text/csv;charset=utf-8";
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name + (xlsx ? ".xlsx" : ".csv");
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
