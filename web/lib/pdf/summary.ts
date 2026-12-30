import type { PageText } from "@/lib/types";

const STOPWORDS = new Set(
  `a about above after again against all am an and any are aren't as at be because been before being below between both but by can can't cannot could couldn't did didn't do does doesn't doing don't down during each few for from further had hadn't has hasn't have haven't having he he'd he'll he's her here here's hers herself him himself his how how's i i'd i'll i'm i've if in into is isn't it it's its itself let's me more most mustn't my myself no nor not of off on once only or other ought our ours ourselves out over own same shan't she she'd she'll she's should shouldn't so some such than that that's the their theirs them themselves then there there's these they they'd they'll they're they've this those through to too under until up very was wasn't we we'd we'll we're we've were weren't what what's when when's where where's which while who who's whom why why's with won't would wouldn't you you'd you'll you're you've your yours yourself yourselves`.split(
    /\s+/,
  ),
);

function words(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) ?? []).filter((word) => word.length > 2 && !STOPWORDS.has(word));
}

export type Sentence = { text: string; page: number; order: number };

export function splitSentences(pages: PageText[]): Sentence[] {
  const sentences: Sentence[] = [];
  let order = 0;
  for (const page of pages) {
    const cleaned = page.text
      .replace(/\n{2,}/g, " \n ")
      .replace(/\s+/g, " ")
      .replace(/([.!?])\s+(?=[A-Z0-9“"'(])/g, "$1\u0001")
      .split("\u0001")
      .map((sentence) => sentence.trim())
      .filter((sentence) => sentence.length > 24 && /[a-zA-Z]/.test(sentence));
    for (const text of cleaned) {
      sentences.push({ text, page: page.page, order: order++ });
    }
  }
  return sentences;
}

function tokenFrequency(sentences: Sentence[]): Map<string, number> {
  const freq = new Map<string, number>();
  for (const sentence of sentences) {
    for (const word of words(sentence.text)) freq.set(word, (freq.get(word) ?? 0) + 1);
  }
  return freq;
}

export function rankSentences(pages: PageText[]): Sentence[] {
  const sentences = splitSentences(pages);
  if (!sentences.length) return [];
  const freq = tokenFrequency(sentences);
  const maxFreq = Math.max(1, ...freq.values());
  return sentences
    .map((sentence) => {
      const tokens = words(sentence.text);
      const unique = Array.from(new Set(tokens));
      const keywordScore = unique.reduce((sum, word) => sum + (freq.get(word) ?? 0) / maxFreq, 0);
      const density = tokens.length ? keywordScore / Math.sqrt(tokens.length) : 0;
      const positionBonus = sentence.order < 3 ? 0.22 : sentence.order < 7 ? 0.1 : 0;
      const numberBonus = /\d/.test(sentence.text) ? 0.08 : 0;
      return { sentence, score: density + positionBonus + numberBonus };
    })
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.sentence);
}

export function summarizePages(pages: PageText[], count = 5, fileName = "document"): { text: string; citations: { page: number; snippet: string }[] } {
  const sentences = splitSentences(pages);
  if (!sentences.length) {
    return {
      text: `No readable text layer was found in ${fileName}. This PDF may be a scanned image — try the OCR PDF workspace first.`,
      citations: [],
    };
  }
  const ranked = rankSentences(pages);
  const chosen = ranked
    .slice(0, Math.max(1, Math.min(12, count)))
    .sort((a, b) => a.order - b.order);
  const totalWords = pages.reduce((sum, page) => sum + words(page.text).length, 0);
  const readingMinutes = Math.max(1, Math.round(totalWords / 220));
  const topWords = Array.from(tokenFrequency(sentences).entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([word]) => word);
  const bullets = chosen.map((sentence) => `• ${sentence.text}`).join("\n");
  const text = [
    `FILE TO PDF LOCAL SUMMARY — ${fileName}`,
    `Generated on-device • ${pages.length} page${pages.length === 1 ? "" : "s"} • ~${readingMinutes} min read • ${totalWords} words`,
    "",
    bullets,
    "",
    topWords.length ? `Key themes: ${topWords.join(", ")}` : "",
    "",
    "Source pages: " + Array.from(new Set(chosen.map((sentence) => sentence.page))).map((page) => `p.${page}`).join(", "),
  ]
    .filter((line, index, array) => !(line === "" && array[index - 1] === ""))
    .join("\n");
  return {
    text,
    citations: chosen.map((sentence) => ({ page: sentence.page, snippet: sentence.text.slice(0, 150) })),
  };
}

export function answerQuestion(pages: PageText[], question: string): { text: string; citations: { page: number; snippet: string }[] } {
  const query = question.trim();
  if (!query) return { text: "Ask a question about this document — for example: what are the action items?", citations: [] };
  const sentences = splitSentences(pages);
  if (!sentences.length) {
    return { text: "This PDF has no selectable text. Run it through the OCR workspace first, then ask again.", citations: [] };
  }
  const queryTokens = Array.from(new Set(words(query)));
  if (!queryTokens.length) {
    return { text: "Try a more specific question containing a noun or topic from the document.", citations: [] };
  }
  const freq = tokenFrequency(sentences);
  const scored = sentences
    .map((sentence) => {
      const lower = sentence.text.toLowerCase();
      let score = 0;
      for (const token of queryTokens) {
        if (lower.includes(token)) score += 3;
        const stem = token.length > 4 ? token.slice(0, -1) : token;
        if (stem !== token && lower.includes(stem)) score += 1.4;
        if (words(sentence.text).includes(token)) score += 1.4;
      }
      if (/\b(owner|action|must|should|need to|deadline|by |before|plan|next step)\b/i.test(sentence.text) && /action|next|todo|do|who|owner|deadline/i.test(query)) {
        score += 2;
      }
      score += Math.min(0.5, (freq.get(queryTokens[0]) ?? 0) / 40);
      return { sentence, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) {
    return {
      text: `I could not find a direct match for “${query}” in the extracted text. Try a different keyword, or skim the page previews on the left.`,
      citations: [],
    };
  }
  const top = scored.slice(0, 3).sort((a, b) => a.sentence.order - b.sentence.order);
  const answer = top.map((entry) => `• ${entry.sentence.text} [p.${entry.sentence.page}]`).join("\n");
  return {
    text: `${answer}\n\nAnswered locally from ${top.length} matching passage${top.length === 1 ? "" : "s"} — no text left your browser.`,
    citations: top.map((entry) => ({ page: entry.sentence.page, snippet: entry.sentence.text.slice(0, 180) })),
  };
}

export function extractActionItems(pages: PageText[]): { lines: string[]; citations: { page: number; snippet: string }[] } {
  const sentences = splitSentences(pages);
  const pattern = /\b(action item|owner|must|should|need to|needs to|todo|to-do|deadline|due|follow up|prepare|review|submit|confirm|complete before|next week|by friday|before april|before may)\b/i;
  const matches = sentences.filter((sentence) => pattern.test(sentence.text));
  return {
    lines: matches.map((sentence) => `• [p.${sentence.page}] ${sentence.text}`),
    citations: matches.map((sentence) => ({ page: sentence.page, snippet: sentence.text.slice(0, 170) })),
  };
}

export function extractTableRows(pages: PageText[]): string[][] {
  const rows: string[][] = [];
  for (const page of pages) {
    for (const rawLine of page.text.split("\n")) {
      const line = rawLine.trim();
      if (!line) continue;
      const cells = line.includes("\t") ? line.split("\t") : line.split(/\s{2,}|\s\|\s/);
      const visible = cells.map((cell) => cell.trim()).filter(Boolean);
      const numericCells = visible.filter((cell) => /^[$€£]?\d[\d,.]*(%|h|hrs|hours|mb|kb|gb)?$/i.test(cell));
      if (visible.length >= 2 && numericCells.length >= 1 && line.length < 160) rows.push(visible);
    }
  }
  return rows;
}

export function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function rowsToCsv(rows: string[][]): string {
  return rows.map((row) => row.map(csvEscape).join(",")).join("\r\n");
}
