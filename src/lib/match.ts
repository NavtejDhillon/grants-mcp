// Free-text matching for search_funders, done in memory over the filtered
// funder rows (a few hundred). A database substring match needed the exact
// phrase and the exact spelling: "Tairawhiti" did not find "Trust Tairāwhiti"
// and "youth sport equipment" found nothing unless those three words sat
// together in a description. Here text is folded (macrons and case removed),
// each query word is looked for on its own, and funders are ranked by how
// many words they contain.

/** Lowercase, diacritics removed, anything but letters and digits to a space. */
export function fold(text: string | null | undefined): string {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// Words that appear in almost every funder, or carry no meaning in a query.
const STOP = new Set([
  "a", "an", "and", "the", "of", "for", "in", "on", "to", "with", "or", "by", "our", "my",
  "nz", "new", "zealand", "aotearoa",
  "fund", "funds", "funding", "funder", "funders", "grant", "grants",
]);

const MAX_WORDS = 12;

/** A trailing "s" is dropped so "sports" finds "sport" and "grants" finds "grant". */
function stem(word: string): string {
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
}

/**
 * The words of a query to look for. Stop words are dropped unless the query
 * has nothing else ("funding" alone still searches for "funding").
 */
export function queryWords(query: string | null | undefined, keepStopWords = false): string[] {
  const all = fold(query).split(" ").filter(Boolean);
  const kept = keepStopWords ? all : all.filter((w) => !STOP.has(w));
  const words = (kept.length ? kept : all).map(stem);
  return [...new Set(words)].slice(0, MAX_WORDS);
}

/** True when some word of the folded text starts with `word` ("art" finds "arts", not "partnership"). */
function hasWord(foldedText: string, word: string): boolean {
  return foldedText.startsWith(word) || foldedText.includes(` ${word}`);
}

export interface Searchable {
  name: string;
  parent_org?: string | null;
  description?: string | null;
}

export interface RankResult<T> {
  /** Best matches first. */
  rows: T[];
  /** The most query words any row contains. */
  matchedWords: number;
  /** How many words the query had. */
  totalWords: number;
}

/**
 * Rows that contain every query word, best first. When no row has every
 * word, the closest rows are returned instead (most words first), so a long
 * question still gets funders.
 */
export function rankByQuery<T extends Searchable>(rows: T[], query: string): RankResult<T> {
  const words = queryWords(query);
  if (words.length === 0) return { rows, matchedWords: 0, totalWords: 0 };
  const phrase = fold(query);

  const scored = rows.map((row) => {
    const title = fold(`${row.name} ${row.parent_org ?? ""}`);
    const body = fold(row.description);
    let matched = 0;
    let score = 0;
    for (const w of words) {
      const inTitle = hasWord(title, w);
      const inBody = hasWord(body, w);
      if (inTitle || inBody) matched++;
      score += (inTitle ? 3 : 0) + (inBody ? 1 : 0);
    }
    if (phrase && fold(row.name).includes(phrase)) score += 5;
    return { row, matched, score };
  });

  const best = scored.reduce((m, s) => Math.max(m, s.matched), 0);
  if (best === 0) return { rows: [], matchedWords: 0, totalWords: words.length };
  // Every word found somewhere: keep only those rows. Otherwise keep the best
  // rows and the tier below them, but never rows with under half the words
  // (unless that is the best there is).
  const floor = best === words.length ? best : Math.min(best, Math.max(best - 1, Math.ceil(words.length / 2)));
  const kept = scored
    .filter((s) => s.matched >= floor)
    .sort((a, b) => b.matched - a.matched || b.score - a.score || a.row.name.localeCompare(b.row.name));
  return { rows: kept.map((s) => s.row), matchedWords: best, totalWords: words.length };
}

export interface PurposeFields {
  description?: string | null;
  funder_priorities?: string | null;
  eligible_purposes?: string[] | null;
}

/** Every word of the purpose appears in the funder's priorities, purposes or description. */
export function matchesPurpose(row: PurposeFields, purpose: string): boolean {
  const words = queryWords(purpose, true);
  if (words.length === 0) return true;
  const text = fold(`${row.funder_priorities ?? ""} ${(row.eligible_purposes ?? []).join(" ")} ${row.description ?? ""}`);
  return words.every((w) => hasWord(text, w));
}
