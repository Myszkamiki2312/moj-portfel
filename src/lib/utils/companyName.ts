/** "Żabka" as "Zabka": market data providers write Polish names without accents. */
export function withoutAccents(text: string): string {
  return text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ł/g, 'l').replace(/Ł/g, 'L')
}

const LEGAL_WORDS = new Set([
  'sa', 'spolka', 'akcyjna', 'inc', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited', 'plc', 'ag', 'se', 'nv',
  'class', 'a', 'b', 'c', 'sponsored', 'adr', 'the', 'holding', 'holdings', 'group', 'grupa',
])

/** A company name without accents, punctuation and legal form: "Bank Millennium S.A." is "bank millennium". */
export function plainName(name: string): string {
  return withoutAccents(name).toLowerCase()
    .replace(/\b(\w)\.(?=\w\b)/g, '$1')
    .split(/[^a-z0-9]+/).filter(word => word && !LEGAL_WORDS.has(word)).join(' ')
}
