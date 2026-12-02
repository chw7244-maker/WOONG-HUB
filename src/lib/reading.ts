export type ReadingCandidate = {
  title: string;
  author?: string;
  publisher?: string;
  platform?: string;
  isbn?: string;
  url?: string;
  thumbnail?: string;
};

export function normalizeIsbn(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  const isbn = value.trim().replace(/[\s-]/g, '').toUpperCase();
  if (/^(?:\d{9}[\dX]|97[89]\d{10})$/.test(isbn)) return isbn;
}
