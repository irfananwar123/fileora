"use client";

import { useState } from "react";
import LocalToolLayout from "./LocalToolLayout";
import { baseName, downloadBlob, formatBytes, pdfSafeText, wrapText } from "./utils";
import type { Tool } from "@/lib/tools";

type Experience = { id: string; role: string; company: string; period: string; bullets: string };
type Education = { id: string; degree: string; institute: string; period: string };

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

const initialExperience: Experience[] = [{ id: uid(), role: "", company: "", period: "", bullets: "" }];
const initialEducation: Education[] = [{ id: uid(), degree: "", institute: "", period: "" }];

export default function ResumeBuilder({ tool }: { tool: Tool }) {
  const [name, setName] = useState("");
  const [headline, setHeadline] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [location, setLocation] = useState("");
  const [links, setLinks] = useState("");
  const [summary, setSummary] = useState("");
  const [skills, setSkills] = useState("");
  const [experience, setExperience] = useState<Experience[]>(initialExperience);
  const [education, setEducation] = useState<Education[]>(initialEducation);
  const [accent, setAccent] = useState<"blue" | "black">("blue");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ blob: Blob; name: string } | null>(null);

  const updateExperience = (id: string, patch: Partial<Experience>) =>
    setExperience((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  const updateEducation = (id: string, patch: Partial<Education>) =>
    setEducation((list) => list.map((item) => (item.id === id ? { ...item, ...patch } : item)));

  const build = async () => {
    if (!name.trim()) {
      setError("Enter your full name first.");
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
      const italic = await pdf.embedFont(StandardFonts.HelveticaOblique);
      const pageSize: [number, number] = [595.28, 841.89];
      const margin = 48;
      const maxWidth = pageSize[0] - margin * 2;
      const accentColor = accent === "blue" ? rgb(0.118, 0.227, 0.541) : rgb(0.07, 0.09, 0.15);
      const ink = rgb(0.07, 0.09, 0.15);
      const muted = rgb(0.36, 0.4, 0.47);
      const lineColor = rgb(0.85, 0.88, 0.92);

      let page = pdf.addPage(pageSize);
      let y = pageSize[1] - margin;

      const newPage = () => {
        page = pdf.addPage(pageSize);
        y = pageSize[1] - margin;
      };
      const ensure = (needed: number) => {
        if (y - needed < margin) newPage();
      };
      const drawLines = (
        text: string,
        options: { size: number; font: typeof regular; color: typeof ink; indent?: number; gap?: number; after?: number },
      ) => {
        const safe = pdfSafeText(text);
        const lines = wrapText(safe, options.font, options.size, maxWidth - (options.indent ?? 0));
        const lineHeight = options.size * 1.36;
        for (const line of lines) {
          ensure(lineHeight);
          page.drawText(line || " ", {
            x: margin + (options.indent ?? 0),
            y: y - options.size,
            size: options.size,
            font: options.font,
            color: options.color,
          });
          y -= lineHeight;
        }
        y -= options.after ?? 0;
      };
      const sectionTitle = (title: string) => {
        ensure(30);
        y -= 8;
        page.drawText(title.toUpperCase(), { x: margin, y: y - 10, size: 10, font: bold, color: accentColor });
        y -= 16;
        page.drawLine({ start: { x: margin, y }, end: { x: margin + maxWidth, y }, thickness: 0.8, color: lineColor });
        y -= 10;
      };

      // Header
      drawLines(name.trim(), { size: 24, font: bold, color: ink, after: 2 });
      if (headline.trim()) drawLines(headline.trim(), { size: 11.5, font: regular, color: accentColor, after: 4 });
      const contact = [email, phone, location, links].map((item) => item.trim()).filter(Boolean).join("  |  ");
      if (contact) drawLines(contact, { size: 9.5, font: regular, color: muted, after: 4 });

      if (summary.trim()) {
        sectionTitle("Summary");
        drawLines(summary.trim(), { size: 10.5, font: regular, color: ink, after: 2 });
      }

      const filledExperience = experience.filter((item) => item.role.trim() || item.company.trim() || item.bullets.trim());
      if (filledExperience.length) {
        sectionTitle("Experience");
        for (const item of filledExperience) {
          ensure(34);
          const roleText = item.role.trim() || "Role";
          const companyText = item.company.trim();
          const periodText = item.period.trim();
          page.drawText(pdfSafeText(roleText), { x: margin, y: y - 11, size: 11.5, font: bold, color: ink });
          if (periodText) {
            const safePeriod = pdfSafeText(periodText);
            const width = regular.widthOfTextAtSize(safePeriod, 9.5);
            page.drawText(safePeriod, { x: margin + maxWidth - width, y: y - 11, size: 9.5, font: regular, color: muted });
          }
          y -= 15;
          if (companyText) {
            drawLines(companyText, { size: 10.5, font: italic, color: muted, after: 1 });
          }
          const bullets = item.bullets
            .split(/\r?\n/)
            .map((line) => line.replace(/^\s*[-•*]\s*/, "").trim())
            .filter(Boolean);
          for (const bullet of bullets) {
            const safe = pdfSafeText(bullet);
            const lines = wrapText(safe, regular, 10, maxWidth - 16);
            lines.forEach((line, index) => {
              ensure(14);
              if (index === 0) page.drawText("-", { x: margin + 2, y: y - 10, size: 10, font: regular, color: ink });
              page.drawText(line, { x: margin + 14, y: y - 10, size: 10, font: regular, color: ink });
              y -= 13.6;
            });
          }
          y -= 5;
        }
      }

      const filledEducation = education.filter((item) => item.degree.trim() || item.institute.trim());
      if (filledEducation.length) {
        sectionTitle("Education");
        for (const item of filledEducation) {
          ensure(30);
          page.drawText(pdfSafeText(item.degree.trim() || "Qualification"), { x: margin, y: y - 11, size: 11, font: bold, color: ink });
          if (item.period.trim()) {
            const safePeriod = pdfSafeText(item.period.trim());
            const width = regular.widthOfTextAtSize(safePeriod, 9.5);
            page.drawText(safePeriod, { x: margin + maxWidth - width, y: y - 11, size: 9.5, font: regular, color: muted });
          }
          y -= 15;
          if (item.institute.trim()) drawLines(item.institute.trim(), { size: 10.5, font: italic, color: muted, after: 3 });
          else y -= 3;
        }
      }

      const skillList = skills
        .split(/[,\n]/)
        .map((item) => item.trim())
        .filter(Boolean);
      if (skillList.length) {
        sectionTitle("Skills");
        drawLines(skillList.join("  |  "), { size: 10.5, font: regular, color: ink, after: 2 });
      }

      pdf.setTitle(`${name.trim()} - Resume`);
      pdf.setAuthor(pdfSafeText(name.trim()));
      pdf.setCreator("File to PDF");
      pdf.setProducer("File to PDF (pdf-lib)");
      const bytes = await pdf.save();
      const blob = new Blob([bytes.buffer as ArrayBuffer], { type: "application/pdf" });
      setResult({ blob, name: `${baseName(name.trim().replace(/\s+/g, "-")) || "resume"}-resume.pdf` });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The resume could not be created.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <LocalToolLayout tool={tool} wide>
      <div className="ft-local__card">
        <h2>1. Your details</h2>
        <p className="ft-note">Fill in what you want on the resume. Everything is typed here and stays in this browser tab.</p>
        <div className="ft-form-grid">
          <div className="ft-row">
            <label className="ft-field">
              Full name *
              <input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Ananya Sharma" autoComplete="name" />
            </label>
            <label className="ft-field">
              Headline / target role
              <input value={headline} onChange={(event) => setHeadline(event.target.value)} placeholder="e.g. Accounts Executive" />
            </label>
          </div>
          <div className="ft-row ft-row--3">
            <label className="ft-field">
              Email
              <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" autoComplete="email" />
            </label>
            <label className="ft-field">
              Phone
              <input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+91 98765 43210" autoComplete="tel" />
            </label>
            <label className="ft-field">
              City
              <input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="e.g. Lucknow" />
            </label>
          </div>
          <label className="ft-field">
            LinkedIn / portfolio (optional)
            <input value={links} onChange={(event) => setLinks(event.target.value)} placeholder="linkedin.com/in/yourname" />
          </label>
          <label className="ft-field">
            Professional summary
            <textarea value={summary} onChange={(event) => setSummary(event.target.value)} placeholder="Two or three lines about your experience and strengths." />
          </label>
          <label className="ft-field">
            Skills (comma separated)
            <input value={skills} onChange={(event) => setSkills(event.target.value)} placeholder="Tally, GST filing, Excel, MS Word" />
          </label>
        </div>
      </div>

      <div className="ft-local__card">
        <h2>2. Experience</h2>
        <p className="ft-note">Put one job per block. Write each achievement on its own line in the bullets box.</p>
        {experience.map((item, index) => (
          <div key={item.id} style={{ paddingTop: index ? 18 : 0, marginTop: index ? 18 : 0, borderTop: index ? "1px solid var(--ft-line)" : undefined }}>
            <div className="ft-row">
              <label className="ft-field">
                Job title
                <input value={item.role} onChange={(event) => updateExperience(item.id, { role: event.target.value })} placeholder="e.g. Junior Accountant" />
              </label>
              <label className="ft-field">
                Company
                <input value={item.company} onChange={(event) => updateExperience(item.id, { company: event.target.value })} placeholder="e.g. Sharma & Co." />
              </label>
            </div>
            <div className="ft-form-grid" style={{ marginTop: 12 }}>
              <label className="ft-field">
                Period
                <input value={item.period} onChange={(event) => updateExperience(item.id, { period: event.target.value })} placeholder="e.g. Apr 2023 – Present" />
              </label>
              <label className="ft-field">
                Achievements / duties (one per line)
                <textarea
                  value={item.bullets}
                  onChange={(event) => updateExperience(item.id, { bullets: event.target.value })}
                  placeholder={"Filed monthly GST returns for 12 clients.\nReconciled bank statements and reduced errors."}
                />
              </label>
            </div>
            {experience.length > 1 ? (
              <button
                type="button"
                className="ft-btn ft-btn--ghost"
                style={{ marginTop: 8 }}
                onClick={() => setExperience((list) => list.filter((entry) => entry.id !== item.id))}
              >
                Remove this job
              </button>
            ) : null}
          </div>
        ))}
        <div className="ft-actions" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="ft-btn ft-btn--secondary"
            onClick={() => setExperience((list) => [...list, { id: uid(), role: "", company: "", period: "", bullets: "" }])}
          >
            Add another job
          </button>
        </div>
      </div>

      <div className="ft-local__card">
        <h2>3. Education</h2>
        <div className="ft-form-grid">
          {education.map((item, index) => (
            <div key={item.id} style={{ paddingTop: index ? 14 : 0, marginTop: index ? 14 : 0, borderTop: index ? "1px solid var(--ft-line)" : undefined }}>
              <div className="ft-row ft-row--3">
                <label className="ft-field">
                  Degree / course
                  <input value={item.degree} onChange={(event) => updateEducation(item.id, { degree: event.target.value })} placeholder="e.g. B.Com" />
                </label>
                <label className="ft-field">
                  Institute
                  <input value={item.institute} onChange={(event) => updateEducation(item.id, { institute: event.target.value })} placeholder="e.g. Lucknow University" />
                </label>
                <label className="ft-field">
                  Year
                  <input value={item.period} onChange={(event) => updateEducation(item.id, { period: event.target.value })} placeholder="e.g. 2019 – 2022" />
                </label>
              </div>
              {education.length > 1 ? (
                <button
                  type="button"
                  className="ft-btn ft-btn--ghost"
                  style={{ marginTop: 8 }}
                  onClick={() => setEducation((list) => list.filter((entry) => entry.id !== item.id))}
                >
                  Remove this qualification
                </button>
              ) : null}
            </div>
          ))}
        </div>
        <div className="ft-actions" style={{ marginTop: 14 }}>
          <button
            type="button"
            className="ft-btn ft-btn--secondary"
            onClick={() => setEducation((list) => [...list, { id: uid(), degree: "", institute: "", period: "" }])}
          >
            Add education
          </button>
        </div>
      </div>

      <div className="ft-local__card">
        <h2>4. Create your PDF</h2>
        <div className="ft-form-grid">
          <label className="ft-field">
            Accent colour
            <select value={accent} onChange={(event) => setAccent(event.target.value as "blue" | "black")}>
              <option value="blue">Deep blue</option>
              <option value="black">Black &amp; grey</option>
            </select>
          </label>
          <p className="ft-note">
            The resume uses the standard Helvetica font, so keep text in English (Indian Rupees “₹” is written as “Rs.”).
            Accented letters and symbols outside English may be skipped.
          </p>
        </div>
        <div className="ft-actions" style={{ marginTop: 16 }}>
          <button type="button" className="ft-btn ft-btn--primary" onClick={() => void build()} disabled={busy}>
            {busy ? "Building resume…" : "Create resume PDF"}
          </button>
        </div>
        {error ? <p className="ft-error" role="alert" style={{ marginTop: 14 }}>{error}</p> : null}
        {result ? (
          <div className="ft-result-box" aria-live="polite">
            <h3>Your resume is ready</h3>
            <div className="ft-stat-grid">
              <div className="ft-stat"><span>File</span><strong style={{ fontSize: 14 }}>{result.name}</strong></div>
              <div className="ft-stat"><span>Size</span><strong>{formatBytes(result.blob.size)}</strong></div>
              <div className="ft-stat"><span>Format</span><strong>PDF</strong></div>
            </div>
            <div className="ft-actions">
              <button type="button" className="ft-btn ft-btn--primary" onClick={() => downloadBlob(result.blob, result.name)}>
                Download resume
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </LocalToolLayout>
  );
}
