/**
 * Masks fenced code blocks, inline code, and URLs before on-device translation
 * and restores them verbatim afterwards so code snippets, links, and technical
 * identifiers are never corrupted by translation models.
 */
export interface MaskedMarkdown {
  masked: string;
  tokens: Map<string, string>;
}

const TOKEN_PREFIX = '__CGKEEP_';
const TOKEN_SUFFIX = '__';

export function maskProtectedSegments(input: string): MaskedMarkdown {
  const tokens = new Map<string, string>();
  let counter = 0;

  const stash = (value: string): string => {
    const key = `${TOKEN_PREFIX}${counter++}${TOKEN_SUFFIX}`;
    tokens.set(key, value);
    return key;
  };

  let text = input.replace(/```[\s\S]*?```/g, (match) => stash(match));
  text = text.replace(/`[^`\n]+`/g, (match) => stash(match));
  text = text.replace(/https?:\/\/[^\s)>\]]+|mailto:[^\s)>\]]+/gi, (match) => stash(match));

  return { masked: text, tokens };
}

export function restoreProtectedSegments(translated: string, tokens: Map<string, string>): string {
  let result = translated;
  for (const [key, original] of tokens.entries()) {
    const idx = key.replace(TOKEN_PREFIX, '').replace(TOKEN_SUFFIX, '');
    const fuzzy = new RegExp(`__\\s*CGKEEP_\\s*${idx}\\s*__`, 'gi');
    result = result.replace(fuzzy, original);
  }
  return result;
}

/**
 * Parses markdown into a structural template plus an array of unique prose segments,
 * translates ALL unique segments via one batched call (dramatically faster than
 * translating line-by-line sequentially!), and reassembles headings, bullets,
 * numbered lists, tables, code blocks, and URLs intact.
 */
export async function translateMarkdownBatchPreservingStructure(
  input: string,
  translateBatch: (segments: string[]) => Promise<string[]>,
): Promise<string> {
  const { masked, tokens } = maskProtectedSegments(input);
  const lines = masked.split('\n');

  const uniqueTexts: string[] = [];
  const uniqueIndex = new Map<string, number>();

  const intern = (raw: string): string => {
    const existing = uniqueIndex.get(raw);
    if (existing !== undefined) {
      return `\uE000${existing}\uE001`;
    }
    const idx = uniqueTexts.length;
    uniqueTexts.push(raw);
    uniqueIndex.set(raw, idx);
    return `\uE000${idx}\uE001`;
  };

  const templateLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();

    if (
      !trimmed ||
      /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed) ||
      /^\|[\s:|-]+\|$/.test(trimmed) ||
      /^__CGKEEP_\d+__$/.test(trimmed)
    ) {
      templateLines.push(line);
      continue;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
      const cells = line.split('|');
      const rebuilt = cells.map((cell) => {
        const cTrim = cell.trim();
        if (!cTrim || /^__CGKEEP_\d+__$/.test(cTrim)) {
          return cell;
        }
        return ` ${intern(cTrim)} `;
      });
      templateLines.push(rebuilt.join('|'));
      continue;
    }

    const prefixMatch = /^(\s*(?:#{1,6}\s+|[-*+]\s+|\d+\.\s+|>\s+))([\s\S]+)$/.exec(line);
    if (prefixMatch) {
      templateLines.push(`${prefixMatch[1]}${intern(prefixMatch[2])}`);
      continue;
    }

    templateLines.push(intern(line));
  }

  if (uniqueTexts.length === 0) {
    return restoreProtectedSegments(masked, tokens);
  }

  const translatedList = await translateBatch(uniqueTexts);
  const reassembled = templateLines
    .join('\n')
    .replace(/\uE000(\d+)\uE001/g, (_, idxStr) => translatedList[Number(idxStr)] ?? uniqueTexts[Number(idxStr)] ?? '');

  return restoreProtectedSegments(reassembled, tokens);
}

/** Backwards-compatible per-segment wrapper used by existing unit tests. */
export async function translateMarkdownPreservingStructure(
  input: string,
  translateSegment: (text: string) => Promise<string>,
): Promise<string> {
  return translateMarkdownBatchPreservingStructure(input, (segments) =>
    Promise.all(segments.map((s) => translateSegment(s))),
  );
}
