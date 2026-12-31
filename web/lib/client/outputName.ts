/**
 * Normalise a user-edited output file name before it is handed to the browser
 * download / share APIs. Keeps the original extension unless the user typed one
 * explicitly, and strips characters that are invalid in file names.
 */
export function cleanOutputName(value: string, fallback: string): string {
  const cleaned = value
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  if (/\.[A-Za-z0-9]{1,8}$/.test(cleaned)) return cleaned.slice(0, 120);
  const extMatch = fallback.match(/(\.[A-Za-z0-9]{1,8})$/);
  return `${cleaned.slice(0, 112)}${extMatch ? extMatch[1] : ""}`;
}
