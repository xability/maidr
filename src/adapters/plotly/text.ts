/**
 * Read Plotly's inline formatting as text, without parsing user data as HTML.
 * Keep comparisons such as "p < 0.05" intact. Entity decoding can restore
 * literal angle brackets. Use the result only as display text, never as HTML.
 *
 * @param value - A point label or hover value
 * @returns Plain text, empty when the value gives no label
 */
export function plainPlotlyText(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number')
    return '';
  return String(value)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:[bi]|em|sup|sub|[sua]|span)(?:\s[^<>]*)?>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, '\'')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}
