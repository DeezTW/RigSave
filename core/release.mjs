// Helpers for update checks: version comparison and release notes as plain text.

// true when version a is newer than b ("1.2.0" vs "v1.1.9"); pre-release suffixes are ignored
export function isNewer(a, b) {
  const parse = v => String(v).trim().replace(/^v/i, '').split('-')[0].split('.').map(n => parseInt(n, 10) || 0);
  const pa = parse(a), pb = parse(b);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

// GitHub release notes arrive as HTML (installer) or markdown (API); shown as plain text
export function plainNotes(text) {
  return String(text || '')
    .replace(/\r/g, '')
    .replace(/<br\s*\/?>|<\/(p|li|h\d)>/gi, '\n').replace(/<li>/gi, '• ').replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/^#{1,6}\s*/gm, '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, 4000);
}
