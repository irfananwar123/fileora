import JSZip from "jszip";

export type LinkRow = {
  page: number;
  kind: "external" | "internal";
  target: string;
  status: string;
  finalUrl: string;
  note: string;
};

export type LinkReport = {
  rows: LinkRow[];
  summary: Record<string, string>;
  fixedPdfName?: string;
  fixedPdf?: Blob;
  error?: string;
};

function byLocal(root: Element | Document, name: string): Element[] {
  return Array.from(root.querySelectorAll("*")).filter(
    (element) => element.localName === name,
  );
}

function parseXml(xml: string): Document {
  return new DOMParser().parseFromString(xml, "application/xml");
}

async function sharedStrings(zip: JSZip): Promise<string[]> {
  const file = zip.file("xl/sharedStrings.xml");
  if (!file) return [];
  const doc = parseXml(await file.async("string"));
  return byLocal(doc, "si").map((item) =>
    byLocal(item, "t")
      .map((node) => node.textContent || "")
      .join(""),
  );
}

function cellText(cell: Element, shared: string[]): string {
  const type = cell.getAttribute("t");
  if (type === "inlineStr") {
    return byLocal(cell, "t")
      .map((node) => node.textContent || "")
      .join("");
  }
  const value = byLocal(cell, "v")[0]?.textContent || "";
  if (!value) return "";
  if (type === "s") return shared[Number(value)] ?? "";
  if (type === "str") return value;
  return value;
}

function parseSheet(xml: string, shared: string[]): string[][] {
  const doc = parseXml(xml);
  const matrix: string[][] = [];
  for (const row of byLocal(doc, "row")) {
    const index = Math.max(
      0,
      (Number(row.getAttribute("r")) || matrix.length + 1) - 1,
    );
    const values = matrix[index] || (matrix[index] = []);
    for (const cell of byLocal(row, "c")) {
      const ref = cell.getAttribute("r") || "";
      const match = ref.match(/^([A-Z]+)(\d+)$/);
      if (!match) continue;
      let column = 0;
      for (const char of match[1])
        column = column * 26 + (char.charCodeAt(0) - 64);
      while (values.length < column) values.push("");
      values[column - 1] = cellText(cell, shared);
    }
  }
  return matrix;
}

async function parseWorkbook(
  zip: JSZip,
): Promise<{
  sheets: Record<string, string[][]>;
  summary: Record<string, string>;
}> {
  const shared = await sharedStrings(zip);
  const workbookFile = zip.file("xl/workbook.xml");
  if (!workbookFile) throw new Error("Workbook.xml not found in this file.");
  const workbook = parseXml(await workbookFile.async("string"));
  const relsFile = zip.file("xl/_rels/workbook.xml.rels");
  const rels = relsFile ? parseXml(await relsFile.async("string")) : null;
  const relMap = new Map<string, string>();
  if (rels) {
    for (const rel of byLocal(rels, "Relationship")) {
      relMap.set(
        rel.getAttribute("Id") || "",
        rel.getAttribute("Target") || "",
      );
    }
  }

  const sheets: Record<string, string[][]> = {};
  for (const sheet of byLocal(workbook, "sheet")) {
    const name = sheet.getAttribute("name") || "Sheet";
    const rid =
      sheet.getAttributeNS(
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        "id",
      ) ||
      sheet.getAttribute("r:id") ||
      "";
    const target = relMap.get(rid) || "";
    if (!target) continue;
    const path = `xl/${target.replace(/^\//, "").replace(/^xl\//, "")}`;
    const file = zip.file(path);
    if (!file) continue;
    sheets[name] = parseSheet(await file.async("string"), shared);
  }

  const summaryKeys = Object.keys(sheets).find((name) => /summary/i.test(name));
  const summarySheet = summaryKeys
    ? sheets[summaryKeys]
    : Object.values(sheets)[1];
  const summary: Record<string, string> = {};
  if (summarySheet) {
    for (const row of summarySheet) {
      if (row.length >= 2 && row[0].trim())
        summary[row[0].trim()] = row.slice(1).join(" · ");
    }
  }
  return { sheets, summary };
}

function linkRowsFromSheets(sheets: Record<string, string[][]>): LinkRow[] {
  const names = Object.keys(sheets);
  const linksSheet = names.find((name) => /links/i.test(name)) || names[0];
  if (!linksSheet) return [];
  const rows = sheets[linksSheet] || [];
  if (rows.length < 2) return [];
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const col = (name: string, fallback: number) => {
    const index = header.findIndex((cell) => cell.includes(name));
    return index >= 0 ? index : fallback;
  };
  const pageCol = col("page", 0);
  const kindCol = col("kind", 1);
  const targetCol = col("target", 2);
  const statusCol = col("status", 3);
  const finalCol = col("final", 4);
  const noteCol = col("note", 5);
  const rowsOut: LinkRow[] = [];
  for (const row of rows.slice(1)) {
    const page = Number(row[pageCol]) || 1;
    const target = (row[targetCol] || "").trim();
    if (!target) continue;
    rowsOut.push({
      page,
      kind: (row[kindCol] || "external").toLowerCase().includes("internal")
        ? "internal"
        : "external",
      target,
      status: (row[statusCol] || "n/a").trim() || "n/a",
      finalUrl: (row[finalCol] || "").trim(),
      note: (row[noteCol] || "").trim(),
    });
  }
  return rowsOut;
}

export async function parseLinkReport(blob: Blob): Promise<LinkReport> {
  try {
    const outer = await JSZip.loadAsync(blob);
    const entries = Object.values(outer.files).filter(
      (file) => !file.dir && /\.xlsx$/i.test(file.name),
    );
    const workbookZip = entries.length
      ? await JSZip.loadAsync(await entries[0].async("blob"))
      : outer;
    const workbook = await parseWorkbook(workbookZip);
    const rows = linkRowsFromSheets(workbook.sheets);
    const fixedEntry = Object.values(outer.files).find(
      (file) =>
        !file.dir && /\.pdf$/i.test(file.name) && /fixed|link/i.test(file.name),
    );
    const fixedPdf = fixedEntry ? await fixedEntry.async("blob") : undefined;
    return {
      rows,
      summary: workbook.summary,
      fixedPdfName: fixedEntry ? fixedEntry.name : undefined,
      fixedPdf,
    };
  } catch (error) {
    return {
      rows: [],
      summary: {},
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
