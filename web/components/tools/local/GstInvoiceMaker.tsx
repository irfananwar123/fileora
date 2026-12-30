"use client";

import { useMemo, useState } from "react";
import LocalToolLayout from "./LocalToolLayout";
import { downloadBlob, formatBytes, pdfSafeText, wrapText } from "./utils";
import type { Tool } from "@/lib/tools";

type Item = { id: string; description: string; hsn: string; qty: string; rate: string; gst: string };

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const GST_RATES = ["0", "5", "12", "18", "28"];

const initialItem = (): Item => ({
  id: uid(),
  description: "",
  hsn: "",
  qty: "1",
  rate: "",
  gst: "18",
});

function money(value: number): string {
  return `Rs. ${value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function numberToIndianWords(value: number): string {
  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
  ];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const two = (n: number): string => (n < 20 ? ones[n] : `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`);
  const three = (n: number): string => {
    const h = Math.floor(n / 100);
    const rest = n % 100;
    return `${h ? `${ones[h]} Hundred${rest ? " " : ""}` : ""}${rest ? two(rest) : ""}`;
  };
  const integer = Math.floor(value);
  const paise = Math.round((value - integer) * 100);
  if (integer === 0 && paise === 0) return "Rupees Zero Only";
  const crore = Math.floor(integer / 10000000);
  const lakh = Math.floor((integer % 10000000) / 100000);
  const thousand = Math.floor((integer % 100000) / 1000);
  const rest = integer % 1000;
  const parts: string[] = [];
  if (crore) parts.push(`${numberToIndianWords(crore).replace(/^Rupees | Only$/g, "")} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (rest) parts.push(three(rest));
  let words = parts.join(" ").trim();
  words = words ? `Rupees ${words}` : "";
  if (paise) words += `${words ? " and " : "Rupees "}${two(paise)} Paise`;
  return `${words} Only`;
}

export default function GstInvoiceMaker({ tool }: { tool: Tool }) {
  const today = new Date().toISOString().slice(0, 10);
  const [sellerName, setSellerName] = useState("");
  const [sellerGstin, setSellerGstin] = useState("");
  const [sellerAddress, setSellerAddress] = useState("");
  const [sellerState, setSellerState] = useState("");
  const [sellerContact, setSellerContact] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [buyerGstin, setBuyerGstin] = useState("");
  const [buyerAddress, setBuyerAddress] = useState("");
  const [buyerState, setBuyerState] = useState("");
  const [invoiceNo, setInvoiceNo] = useState("INV-001");
  const [invoiceDate, setInvoiceDate] = useState(today);
  const [taxMode, setTaxMode] = useState<"intra" | "inter">("intra");
  const [items, setItems] = useState<Item[]>([initialItem()]);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ blob: Blob; name: string } | null>(null);

  const computed = useMemo(() => {
    const rows = items.map((item) => {
      const qty = Math.max(0, Number(item.qty) || 0);
      const rate = Math.max(0, Number(item.rate) || 0);
      const gst = Math.max(0, Math.min(100, Number(item.gst) || 0));
      const taxable = qty * rate;
      const tax = (taxable * gst) / 100;
      return { ...item, qtyValue: qty, rateValue: rate, gstValue: gst, taxable, tax, total: taxable + tax };
    });
    const taxableTotal = rows.reduce((sum, row) => sum + row.taxable, 0);
    const taxTotal = rows.reduce((sum, row) => sum + row.tax, 0);
    const grandRaw = taxableTotal + taxTotal;
    const grand = Math.round(grandRaw * 100) / 100;
    const roundOff = Math.round((grand - grandRaw) * 100) / 100;
    return {
      rows,
      taxableTotal,
      taxTotal,
      grand,
      roundOff: Math.abs(roundOff) < 0.005 ? 0 : roundOff,
      cgst: taxMode === "intra" ? taxTotal / 2 : 0,
      sgst: taxMode === "intra" ? taxTotal / 2 : 0,
      igst: taxMode === "inter" ? taxTotal : 0,
    };
  }, [items, taxMode]);

  const updateItem = (id: string, patch: Partial<Item>) =>
    setItems((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  const build = async () => {
    if (!sellerName.trim()) {
      setError("Enter the seller / business name.");
      return;
    }
    if (!buyerName.trim()) {
      setError("Enter the buyer name.");
      return;
    }
    if (!invoiceNo.trim()) {
      setError("Enter an invoice number.");
      return;
    }
    if (!computed.rows.some((row) => row.description.trim() && row.rateValue > 0)) {
      setError("Add at least one item with a description and rate.");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
      const pdf = await PDFDocument.create();
      const regular = await pdf.embedFont(StandardFonts.Helvetica);
      const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
      const pageW = 595.28;
      const pageH = 841.89;
      const margin = 40;
      const contentW = pageW - margin * 2;
      const ink = rgb(0.07, 0.09, 0.15);
      const muted = rgb(0.36, 0.4, 0.47);
      const accent = rgb(0.118, 0.227, 0.541);
      const line = rgb(0.82, 0.85, 0.9);
      const soft = rgb(0.96, 0.97, 0.99);

      let page = pdf.addPage([pageW, pageH]);
      let y = pageH - margin;

      const text = (value: string, x: number, yPos: number, size: number, font = regular, color = ink) => {
        page.drawText(pdfSafeText(value), { x, y: yPos, size, font, color });
      };
      const textRight = (value: string, rightX: number, yPos: number, size: number, font = regular, color = ink) => {
        const safe = pdfSafeText(value);
        page.drawText(safe, { x: rightX - font.widthOfTextAtSize(safe, size), y: yPos, size, font, color });
      };
      const paragraph = (value: string, x: number, startY: number, width: number, size: number, font = regular, color = ink, lineGap = 1.35) => {
        const lines = wrapText(pdfSafeText(value), font, size, width);
        lines.forEach((ln, index) => text(ln, x, startY - index * size * lineGap, size, font, color));
        return startY - lines.length * size * lineGap;
      };

      // Header
      text("TAX INVOICE", margin, y - 16, 20, bold, accent);
      text("GST Invoice", pageW - margin - 80, y - 15, 11, bold, muted);
      y -= 30;
      page.drawLine({ start: { x: margin, y }, end: { x: pageW - margin, y }, thickness: 1.2, color: accent });
      y -= 16;

      // Seller and invoice meta columns
      const colW = contentW / 2 - 10;
      const leftTop = y;
      let sy = paragraph(sellerName.trim(), margin, y, colW, 11.5, bold, ink);
      if (sellerAddress.trim()) sy = paragraph(sellerAddress.trim(), margin, sy - 2, colW, 9, regular, muted) - 2;
      if (sellerGstin.trim()) { text(`GSTIN: ${sellerGstin.trim().toUpperCase()}`, margin, sy, 9, bold, ink); sy -= 12; }
      if (sellerState.trim()) { text(`State: ${sellerState.trim()}`, margin, sy, 9, regular, muted); sy -= 12; }
      if (sellerContact.trim()) { text(sellerContact.trim(), margin, sy, 9, regular, muted); sy -= 12; }

      const rightX = margin + colW + 20;
      let my = paragraph("Invoice No: " + invoiceNo.trim(), rightX, leftTop, colW, 9.5, regular, ink);
      my = paragraph("Invoice Date: " + invoiceDate, rightX, my - 1, colW, 9.5, regular, ink);
      my = paragraph(`Supply Type: ${taxMode === "intra" ? "Intra-State (CGST + SGST)" : "Inter-State (IGST)"}`, rightX, my - 1, colW, 9.5, regular, ink);
      y = Math.min(sy, my) - 10;

      // Buyer box
      page.drawRectangle({ x: margin, y: y - 72, width: contentW, height: 78, color: soft, borderColor: line, borderWidth: 0.7 });
      text("BILL TO", margin + 10, y - 13, 8.5, bold, accent);
      let by = paragraph(buyerName.trim(), margin + 10, y - 25, contentW - 20, 10.5, bold, ink);
      if (buyerAddress.trim()) by = paragraph(buyerAddress.trim(), margin + 10, by - 1, contentW - 20, 9, regular, muted) - 1;
      const buyerMeta = [buyerGstin.trim() ? `GSTIN: ${buyerGstin.trim().toUpperCase()}` : "", buyerState.trim() ? `State: ${buyerState.trim()}` : ""].filter(Boolean).join("   |   ");
      if (buyerMeta) text(buyerMeta, margin + 10, Math.min(by, y - 68), 9, bold, ink);
      y -= 92;

      // Table
      const cols = [
        { key: "no", label: "#", width: 22, align: "left" as const },
        { key: "desc", label: "Description", width: 190, align: "left" as const },
        { key: "hsn", label: "HSN/SAC", width: 56, align: "left" as const },
        { key: "qty", label: "Qty", width: 40, align: "right" as const },
        { key: "rate", label: "Rate", width: 62, align: "right" as const },
        { key: "taxable", label: "Taxable", width: 62, align: "right" as const },
        { key: "gst", label: "GST", width: 36, align: "right" as const },
        { key: "tax", label: "Tax", width: 47, align: "right" as const },
      ];
      const tableW = cols.reduce((sum, col) => sum + col.width, 0);

      const drawTableHead = () => {
        page.drawRectangle({ x: margin, y: y - 20, width: tableW, height: 20, color: accent });
        let x = margin;
        for (const col of cols) {
          if (col.align === "right") textRight(col.label, x + col.width - 5, y - 13.5, 8.5, bold, rgb(1, 1, 1));
          else text(col.label, x + 5, y - 13.5, 8.5, bold, rgb(1, 1, 1));
          x += col.width;
        }
        y -= 26;
      };

      const ensureSpace = (needed: number) => {
        if (y - needed < margin + 30) {
          page = pdf.addPage([pageW, pageH]);
          y = pageH - margin;
          text("TAX INVOICE (continued)", margin, y - 10, 10, bold, accent);
          y -= 22;
          drawTableHead();
        }
      };

      text("ITEMS", margin, y, 9, bold, accent);
      y -= 10;
      drawTableHead();

      computed.rows.forEach((row, index) => {
        if (!row.description.trim() && row.rateValue <= 0) return;
        const descLines = wrapText(pdfSafeText(row.description.trim() || "Item"), regular, 8.3, cols[1].width - 10);
        const rowH = Math.max(20, descLines.length * 11 + 8);
        ensureSpace(rowH);
        if (index % 2 === 1) {
          page.drawRectangle({ x: margin, y: y - rowH + 5, width: tableW, height: rowH, color: rgb(0.975, 0.98, 0.99) });
        }
        let x = margin;
        const baseY = y - 8;
        // no
        text(String(index + 1), x + 5, baseY, 8.3, regular, ink);
        x += cols[0].width;
        descLines.forEach((ln, lineIndex) => text(ln, x + 5, baseY - lineIndex * 11, 8.3, regular, ink));
        x += cols[1].width;
        text(row.hsn.trim().toUpperCase(), x + 5, baseY, 8.3, regular, ink);
        x += cols[2].width;
        textRight(String(row.qtyValue), x + cols[3].width - 5, baseY, 8.3, regular, ink);
        x += cols[3].width;
        textRight(row.rateValue.toFixed(2), x + cols[4].width - 5, baseY, 8.3, regular, ink);
        x += cols[4].width;
        textRight(row.taxable.toFixed(2), x + cols[5].width - 5, baseY, 8.3, regular, ink);
        x += cols[5].width;
        textRight(`${row.gstValue}%`, x + cols[6].width - 5, baseY, 8.3, regular, ink);
        x += cols[6].width;
        textRight(row.tax.toFixed(2), x + cols[7].width - 5, baseY, 8.3, regular, ink);
        y -= rowH;
      });
      page.drawLine({ start: { x: margin, y: y + 5 }, end: { x: margin + tableW, y: y + 5 }, thickness: 0.6, color: line });
      y -= 10;

      // Totals
      ensureSpace(140);
      const totalsX = margin + tableW - 230;
      const labelX = totalsX + 6;
      const valueRight = margin + tableW - 6;
      const totalRow = (label: string, value: string, strong = false) => {
        if (strong) {
          page.drawRectangle({ x: totalsX, y: y - 4, width: 230, height: 18, color: accent });
          text(label, labelX, y, 9.5, bold, rgb(1, 1, 1));
          textRight(value, valueRight, y, 9.5, bold, rgb(1, 1, 1));
        } else {
          text(label, labelX, y, 8.8, regular, muted);
          textRight(value, valueRight, y, 8.8, regular, ink);
        }
        y -= strong ? 20 : 14;
      };
      totalRow("Taxable Value", computed.taxableTotal.toFixed(2));
      if (taxMode === "intra") {
        totalRow("CGST", computed.cgst.toFixed(2));
        totalRow("SGST", computed.sgst.toFixed(2));
      } else {
        totalRow("IGST", computed.igst.toFixed(2));
      }
      if (computed.roundOff !== 0) totalRow("Round Off", computed.roundOff.toFixed(2));
      totalRow("Grand Total", money(computed.grand), true);

      text("Amount in words:", margin, y + 2, 8.8, bold, muted);
      const wordsEnd = paragraph(numberToIndianWords(computed.grand), margin, y - 10, tableW - 240, 8.8, regular, ink);
      if (notes.trim()) {
        paragraph(`Notes: ${notes.trim()}`, margin, wordsEnd - 6, tableW - 240, 8.5, regular, muted);
      }

      // Footer
      const footerY = margin + 34;
      if (footerY < 80) {
        // Still fits on the last page; keep it simple.
      }
      page.drawLine({ start: { x: margin, y: footerY + 16 }, end: { x: pageW - margin, y: footerY + 16 }, thickness: 0.6, color: line });
      text("Declaration: We declare that this invoice shows the actual price of the goods/services described and that all particulars are true and correct.", margin, footerY + 4, 7.2, regular, muted);
      text("Made on-device with File to PDF", margin, footerY - 8, 7.2, regular, muted);
      textRight("Authorised Signatory", pageW - margin, footerY - 8, 8, bold, ink);

      pdf.setTitle(`${invoiceNo.trim()} - GST Invoice`);
      pdf.setAuthor(pdfSafeText(sellerName.trim()));
      pdf.setCreator("File to PDF");
      pdf.setProducer("File to PDF (pdf-lib)");
      const bytes = await pdf.save();
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
      setResult({ blob, name: `${(invoiceNo.trim() || "invoice").replace(/[^\w.-]+/g, "-")}-gst-invoice.pdf` });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The invoice could not be created.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <LocalToolLayout tool={tool} wide>
      <div className="ft-local__card">
        <h2>1. Seller and buyer</h2>
        <p className="ft-note">Enter business details. Nothing is sent to a server; the invoice PDF is built in this browser.</p>
        <div className="ft-row">
          <div className="ft-form-grid">
            <h3 style={{ margin: 0, fontSize: 15 }}>Seller (you)</h3>
            <label className="ft-field">
              Business / your name *
              <input value={sellerName} onChange={(event) => setSellerName(event.target.value)} placeholder="e.g. Sharma Traders" />
            </label>
            <label className="ft-field">
              GSTIN
              <input value={sellerGstin} onChange={(event) => setSellerGstin(event.target.value)} placeholder="15-character GSTIN" />
            </label>
            <label className="ft-field">
              Address
              <textarea value={sellerAddress} onChange={(event) => setSellerAddress(event.target.value)} placeholder="Street, city, PIN" />
            </label>
            <div className="ft-row">
              <label className="ft-field">
                State
                <input value={sellerState} onChange={(event) => setSellerState(event.target.value)} placeholder="e.g. Uttar Pradesh" />
              </label>
              <label className="ft-field">
                Phone / email
                <input value={sellerContact} onChange={(event) => setSellerContact(event.target.value)} placeholder="Optional" />
              </label>
            </div>
          </div>
          <div className="ft-form-grid">
            <h3 style={{ margin: 0, fontSize: 15 }}>Buyer</h3>
            <label className="ft-field">
              Buyer name *
              <input value={buyerName} onChange={(event) => setBuyerName(event.target.value)} placeholder="e.g. Verma Enterprises" />
            </label>
            <label className="ft-field">
              GSTIN (optional)
              <input value={buyerGstin} onChange={(event) => setBuyerGstin(event.target.value)} placeholder="Buyer GSTIN if registered" />
            </label>
            <label className="ft-field">
              Address
              <textarea value={buyerAddress} onChange={(event) => setBuyerAddress(event.target.value)} placeholder="Billing address" />
            </label>
            <label className="ft-field">
              State
              <input value={buyerState} onChange={(event) => setBuyerState(event.target.value)} placeholder="e.g. Maharashtra" />
            </label>
          </div>
        </div>
      </div>

      <div className="ft-local__card">
        <h2>2. Invoice details</h2>
        <div className="ft-row ft-row--3">
          <label className="ft-field">
            Invoice number *
            <input value={invoiceNo} onChange={(event) => setInvoiceNo(event.target.value)} />
          </label>
          <label className="ft-field">
            Invoice date
            <input type="date" value={invoiceDate} onChange={(event) => setInvoiceDate(event.target.value)} />
          </label>
          <label className="ft-field">
            GST type
            <select value={taxMode} onChange={(event) => setTaxMode(event.target.value as "intra" | "inter")}>
              <option value="intra">Intra-state — CGST + SGST</option>
              <option value="inter">Inter-state — IGST</option>
            </select>
          </label>
        </div>
      </div>

      <div className="ft-local__card">
        <h2>3. Items</h2>
        <p className="ft-note">Add goods or services with quantity, rate and GST rate. Totals update as you type.</p>
        {items.map((item, index) => (
          <div key={item.id} style={{ paddingTop: index ? 16 : 0, marginTop: index ? 16 : 0, borderTop: index ? "1px solid var(--ft-line)" : undefined }}>
            <div className="ft-row">
              <label className="ft-field">
                Description *
                <input value={item.description} onChange={(event) => updateItem(item.id, { description: event.target.value })} placeholder="e.g. Consulting services" />
              </label>
              <label className="ft-field">
                HSN / SAC
                <input value={item.hsn} onChange={(event) => updateItem(item.id, { hsn: event.target.value })} placeholder="e.g. 9983" />
              </label>
            </div>
            <div className="ft-row ft-row--3" style={{ marginTop: 12 }}>
              <label className="ft-field">
                Quantity
                <input type="number" min={0} step="0.01" value={item.qty} onChange={(event) => updateItem(item.id, { qty: event.target.value })} />
              </label>
              <label className="ft-field">
                Rate (INR, before GST)
                <input type="number" min={0} step="0.01" value={item.rate} onChange={(event) => updateItem(item.id, { rate: event.target.value })} placeholder="0.00" />
              </label>
              <label className="ft-field">
                GST rate
                <select value={item.gst} onChange={(event) => updateItem(item.id, { gst: event.target.value })}>
                  {GST_RATES.map((rate) => (
                    <option key={rate} value={rate}>{rate}%</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="ft-note" style={{ marginTop: 8 }}>
              Taxable: {money((Number(item.qty) || 0) * (Number(item.rate) || 0))}
              {" · "}
              GST: {money(((Number(item.qty) || 0) * (Number(item.rate) || 0) * (Number(item.gst) || 0)) / 100)}
              {" · "}
              Total: {money((Number(item.qty) || 0) * (Number(item.rate) || 0) * (1 + (Number(item.gst) || 0) / 100))}
            </div>
            {items.length > 1 ? (
              <button
                type="button"
                className="ft-btn ft-btn--ghost"
                style={{ marginTop: 8 }}
                onClick={() => setItems((list) => list.filter((entry) => entry.id !== item.id))}
              >
                Remove item
              </button>
            ) : null}
          </div>
        ))}
        <div className="ft-actions" style={{ marginTop: 14 }}>
          <button type="button" className="ft-btn ft-btn--secondary" onClick={() => setItems((list) => [...list, initialItem()])}>
            Add item
          </button>
        </div>
        <label className="ft-field" style={{ marginTop: 14 }}>
          Notes (optional)
          <textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Payment terms, bank details or thank-you note" style={{ minHeight: 76 }} />
        </label>
      </div>

      <div className="ft-local__card">
        <h2>4. Summary and download</h2>
        <div className="ft-stat-grid">
          <div className="ft-stat"><span>Taxable value</span><strong>{money(computed.taxableTotal)}</strong></div>
          <div className="ft-stat"><span>{taxMode === "intra" ? "CGST + SGST" : "IGST"}</span><strong>{money(computed.taxTotal)}</strong></div>
          <div className="ft-stat"><span>Grand total</span><strong>{money(computed.grand)}</strong></div>
        </div>
        <div className="ft-actions" style={{ marginTop: 16 }}>
          <button type="button" className="ft-btn ft-btn--primary" onClick={() => void build()} disabled={busy}>
            {busy ? "Creating invoice…" : "Create GST invoice PDF"}
          </button>
        </div>
        {error ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}
        {result ? (
          <div className="ft-result-box" aria-live="polite">
            <h3>Your invoice is ready</h3>
            <div className="ft-stat-grid">
              <div className="ft-stat"><span>File</span><strong style={{ fontSize: 14 }}>{result.name}</strong></div>
              <div className="ft-stat"><span>Size</span><strong>{formatBytes(result.blob.size)}</strong></div>
              <div className="ft-stat"><span>Grand total</span><strong>{money(computed.grand)}</strong></div>
            </div>
            <div className="ft-actions">
              <button type="button" className="ft-btn ft-btn--primary" onClick={() => downloadBlob(result.blob, result.name)}>
                Download invoice
              </button>
            </div>
          </div>
        ) : null}
        <p className="ft-note" style={{ marginTop: 12 }}>
          This tool prepares the invoice from the details you enter. Check GSTIN, HSN/SAC codes and tax rates against
          current GST rules before issuing it.
        </p>
      </div>
    </LocalToolLayout>
  );
}
