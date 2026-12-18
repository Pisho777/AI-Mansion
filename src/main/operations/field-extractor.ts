/**
 * Field extraction for independent validation — AI MANSION (OPS-AUTO)
 * Reads named fields out of a deliverable the way a human reviewer would: JSON keys, YAML/front
 * matter keys, `campo: valor` lines, `**campo**: valor`, table rows and `## campo` sections.
 * Pure functions, no I/O.
 */

/** `Gancho 0-10s` → `gancho_0_10s`; accents and punctuation are ignored. */
export function normalizeKey(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[*_`#>]/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Case/accent-insensitive text used for term searches. */
export function normalizeText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const PLACEHOLDER_VALUE =
  /^(?:todo|tbd|a definir|definir|preencher|\[?preencher\]?|\.{2,}|…|x{2,}|-+|n\/?a|none|null|undefined|lorem ipsum.*|<[^>]*>|\[[^\]]*\])$/i;

/** True when the value is a placeholder instead of real content. */
export function isPlaceholderValue(value: string): boolean {
  const v = value.trim();
  if (v.length === 0) return true;
  if (PLACEHOLDER_VALUE.test(v)) return true;
  return /lorem ipsum/i.test(v);
}

function flattenJson(value: unknown, prefix: string, out: Map<string, string>): void {
  if (value === null || value === undefined) return;
  if (Array.isArray(value)) {
    const scalars = value.filter(v => typeof v !== 'object' || v === null);
    if (prefix && scalars.length === value.length) {
      out.set(prefix, value.map(v => String(v)).join(', '));
      return;
    }
    value.forEach((item, idx) => flattenJson(item, prefix ? `${prefix}.${idx}` : String(idx), out));
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const key = normalizeKey(k);
      const full = prefix ? `${prefix}.${key}` : key;
      flattenJson(v, full, out);
      // Leaf keys are also reachable by their own name (first occurrence wins).
      if ((typeof v !== 'object' || v === null) && !out.has(key)) {
        out.set(key, String(v));
      }
    }
    return;
  }
  if (prefix) out.set(prefix, String(value));
}

function stripMarkdown(v: string): string {
  return v
    .replace(/^\s*[-*+]\s+/, '')
    .replace(/\*\*|__|`/g, '')
    .trim();
}

/**
 * Extract every recognisable `field -> value` pair from a document.
 * The first occurrence of a field wins (the top of a document is the canonical value).
 */
export function extractFields(content: string, format?: string): Map<string, string> {
  const out = new Map<string, string>();
  const trimmed = content.trim();

  if (format === 'json' || (!format && /^[[{]/.test(trimmed))) {
    try {
      flattenJson(JSON.parse(trimmed), '', out);
      return out;
    } catch {
      // fall through to the text parser
    }
  }

  const lines = content.replace(/\r\n?/g, '\n').split('\n');
  const set = (rawKey: string, rawValue: string): void => {
    const key = normalizeKey(rawKey);
    const value = stripMarkdown(rawValue);
    if (key.length === 0 || key.length > 80) return;
    if (!out.has(key) && value.length > 0) out.set(key, value);
  };

  // `## campo` sections: value = text until the next heading
  let sectionKey: string | null = null;
  let sectionBuffer: string[] = [];
  const flushSection = (): void => {
    if (sectionKey !== null) {
      const value = sectionBuffer.join('\n').trim();
      if (value.length > 0) set(sectionKey, value);
    }
    sectionKey = null;
    sectionBuffer = [];
  };

  for (const line of lines) {
    const heading = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading?.[1]) {
      flushSection();
      // `## Campo: valor` keeps the inline value too
      const inline = /^(.+?)\s*[:：]\s*(.+)$/.exec(heading[1]);
      if (inline?.[1] && inline[2]) {
        set(inline[1], inline[2]);
      }
      sectionKey = inline?.[1] ?? heading[1];
      continue;
    }
    if (sectionKey !== null) sectionBuffer.push(line);

    // table row: | campo | valor |
    const row = /^\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/.exec(line);
    if (row?.[1] && row[2] && !/^[-:\s]+$/.test(row[2])) {
      set(row[1], row[2]);
      continue;
    }

    // `campo: valor`, `- campo: valor`, `**campo**: valor`, `**campo:** valor`
    const kv =
      /^\s*(?:[-*+]\s+)?(?:\*\*|__)?([A-Za-zÀ-ÿ0-9][\wÀ-ÿ .()/-]{0,78}?)(?:\*\*|__)?\s*[:：=]\s*(?:\*\*|__)?\s*(.+)$/.exec(
        line
      );
    if (kv?.[1] && kv[2] && !/^https?$/i.test(kv[1].trim())) {
      set(kv[1], kv[2]);
    }
  }
  flushSection();
  return out;
}

/** Look a field up by its name or aliases. */
export function findField(
  fields: ReadonlyMap<string, string>,
  name: string,
  aliases: readonly string[] = []
): { key: string; value: string } | null {
  for (const candidate of [name, ...aliases]) {
    const key = normalizeKey(candidate);
    const value = fields.get(key);
    if (value !== undefined) return { key, value };
  }
  return null;
}
