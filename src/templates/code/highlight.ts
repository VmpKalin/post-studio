/**
 * Syntax highlighting for code cards: language auto-detection, light / dark themes and conversion of
 * tokens into TextSpan color runs for a text layer.
 */
import type { TextSpan } from '@/core/types';
import type { LanguageId } from './languages';
import { tokenize, type TokenType } from './tokenize';

export type CodeThemeId = 'light' | 'dark';

export interface CodeTheme {
  id: CodeThemeId;
  /** Editor area background. */
  background: string;
  /** Window title bar. */
  chrome: string;
  /** Plain text. */
  foreground: string;
  /** Line numbers and the window title. */
  muted: string;
  colors: Partial<Record<TokenType, string>>;
}

export const CODE_THEMES: Record<CodeThemeId, CodeTheme> = {
  light: {
    id: 'light',
    background: '#ffffff',
    chrome: '#f3f4f6',
    foreground: '#1f2328',
    muted: '#8c959f',
    colors: {
      keyword: '#cf222e',
      type: '#953800',
      string: '#0a3069',
      number: '#0550ae',
      comment: '#6e7781',
      function: '#8250df',
      property: '#0550ae',
      tag: '#116329',
      attr: '#0550ae',
      variable: '#953800',
      literal: '#0550ae',
      meta: '#8250df',
      operator: '#cf222e',
    },
  },
  dark: {
    id: 'dark',
    background: '#1e2128',
    chrome: '#272b33',
    foreground: '#d4d8df',
    muted: '#6b7280',
    colors: {
      keyword: '#c678dd',
      type: '#e5c07b',
      string: '#98c379',
      number: '#d19a66',
      comment: '#7f848e',
      function: '#61afef',
      property: '#e06c75',
      tag: '#e06c75',
      attr: '#d19a66',
      variable: '#e06c75',
      literal: '#d19a66',
      meta: '#c678dd',
      operator: '#56b6c2',
    },
  },
};

/** Color runs for `code`. Adjacent tokens of the same color are merged; plain text has no span. */
export function highlightSpans(code: string, lang: LanguageId, theme: CodeThemeId | CodeTheme): TextSpan[] {
  const th = typeof theme === 'string' ? CODE_THEMES[theme] : theme;
  const spans: TextSpan[] = [];
  for (const tk of tokenize(code, lang)) {
    const color = th.colors[tk.type];
    if (!color || color === th.foreground) continue;
    const last = spans[spans.length - 1];
    // Merge across whitespace-only gaps of the same color (fewer runs to draw).
    if (last && last.color === color && /^[ \t]*$/.test(code.slice(last.end, tk.start))) last.end = tk.end;
    else spans.push({ start: tk.start, end: tk.end, color });
  }
  return spans;
}

/* ---------- Language detection ---------- */

type Rule = [RegExp, number];

const RULES: Partial<Record<LanguageId, Rule[]>> = {
  typescript: [
    [/\binterface\s+\w+\s*(<[^>]*>)?\s*\{/, 5],
    [/\btype\s+\w+(<[^>]*>)?\s*=/, 4],
    [/:\s*(string|number|boolean|void|unknown|any|never)\b/, 4],
    [/\b(as const|satisfies|readonly|implements|enum)\b/, 3],
    [/\)\s*:\s*[\w<>[\]|]+\s*(=>|\{)/, 3],
    [/<\w+(,\s*\w+)*>\(/, 2],
    [/\b(const|let)\s+\w+\s*:\s*\w+/, 4],
    [/\bimport\s+(type\s+)?\{[^}]*\}\s+from\s+['"]/, 1],
  ],
  javascript: [
    [/\b(const|let|var)\s+\w+\s*=/, 2],
    [/=>/, 1],
    [/\bfunction\s*\w*\s*\(/, 2],
    [/\bconsole\.\w+\(/, 2],
    [/\brequire\(['"]/, 3],
    [/\bmodule\.exports\b/, 4],
    [/\bimport\s+.*\s+from\s+['"]/, 2],
    [/\b(document|window)\.\w+/, 2],
    [/===|!==/, 1],
  ],
  python: [
    [/^\s*def\s+\w+\s*\(.*\)\s*(->\s*[\w[\], ]+)?:\s*$/m, 6],
    [/^\s*(from\s+[\w.]+\s+)?import\s+[\w.]+(\s+as\s+\w+)?\s*$/m, 2],
    [/^\s*class\s+\w+(\(.*\))?:\s*$/m, 5],
    [/\b(elif|None|True|False|self|lambda|nonlocal)\b/, 2],
    [/^\s*(if|for|while|with|try|except)\b.*:\s*$/m, 3],
    [/\bprint\(/, 1],
    [/^\s*@\w+/m, 1],
    [/\bf"[^"]*\{/, 2],
  ],
  go: [
    [/^package\s+\w+/m, 8],
    [/\bfunc\s+(\(\w+\s+\*?\w+\)\s*)?\w+\(/, 5],
    [/:=/, 2],
    [/\bfmt\.\w+\(/, 4],
    [/\b(chan|defer|go func|goroutine)\b/, 3],
    [/\berr\s*!=\s*nil\b/, 5],
  ],
  rust: [
    [/\bfn\s+\w+\s*(<[^>]*>)?\s*\(/, 5],
    [/\blet\s+mut\b/, 5],
    [/\b(impl|trait|pub fn|use\s+std::|&str|&mut|Vec<|Option<|Result<)/, 4],
    [/\w+!\(/, 2],
    [/->\s*[\w<>&]+\s*\{/, 2],
    [/::/, 1],
    [/\bmatch\s+\w+\s*\{/, 2],
  ],
  java: [
    [/\bpublic\s+(static\s+)?(final\s+)?(class|void|interface)\b/, 5],
    [/\bSystem\.out\.print/, 6],
    [/\bimport\s+java\./, 6],
    [/@Override\b/, 4],
    [/\b(private|protected)\s+(static\s+)?(final\s+)?\w+(<[^>]*>)?\s+\w+\s*[;=(]/, 3],
    [/\bnew\s+\w+(<[^>]*>)?\(/, 1],
    [/;\s*$/m, 1],
  ],
  kotlin: [
    [/\bfun\s+(<[^>]*>\s*)?\w+\s*\(/, 6],
    [/\b(val|var)\s+\w+(\s*:\s*\w+)?\s*=/, 2],
    [/\bdata\s+class\b/, 5],
    [/\bwhen\s*(\(.*\))?\s*\{/, 3],
    [/\b(companion object|suspend fun|lateinit|override fun)\b/, 5],
    [/\?\.|\?:/, 1],
  ],
  csharp: [
    [/^\s*using\s+System(\.\w+)*;/m, 7],
    [/\bnamespace\s+[\w.]+/, 3],
    [/\bConsole\.Write/, 6],
    [/\{\s*get;\s*(set;|init;)?\s*\}/, 6],
    [/\basync\s+Task\b/, 5],
    [/\bpublic\s+(static\s+)?(async\s+)?(void|string|int|bool|Task)\s+[A-Z]\w*\(/, 3],
    [/\bvar\s+\w+\s*=\s*new\b/, 2],
  ],
  sql: [
    [/\bselect\b[\s\S]+\bfrom\b/i, 6],
    [/\binsert\s+into\b/i, 6],
    [/\bcreate\s+(table|index|view)\b/i, 6],
    [/\bupdate\s+\w+\s+set\b/i, 6],
    [/\b(where|group by|order by|inner join|left join)\b/i, 2],
  ],
  yaml: [
    [/^\s*[\w.-]+:\s*$/m, 2],
    [/^\s*[\w.-]+:\s+[^\s{].*$/m, 2],
    [/^\s*-\s+[\w.-]+(:\s|$)/m, 2],
    [/^---\s*$/m, 3],
  ],
  bash: [
    [/^#!.*\b(ba|z)?sh\b/m, 10],
    [/^\s*\$\s+\w+/m, 3],
    [/\b(echo|sudo|apt-get|brew|chmod|export|grep|curl)\s/, 2],
    [/^\s*(npm|npx|pnpm|yarn|git|docker|kubectl|cd|ls|mkdir|pip)\s/m, 3],
    [/\$\{?\w+\}?/, 1],
    [/\b(fi|done|esac)\b/, 4],
    [/\s--?[a-z][\w-]*/, 1],
  ],
  html: [
    [/^\s*<!DOCTYPE html/i, 10],
    [/<\/(div|span|p|a|body|html|head|section|ul|li|button|h\d)>/i, 5],
    [/<[a-z]+(\s+[a-z-]+=("[^"]*"|'[^']*'))+\s*\/?>/i, 3],
  ],
  css: [
    [/^\s*[.#]?[a-z*][^{};\n=()]*\{\s*$/im, 2],
    [/^\s*[a-z-]+\s*:\s*[^;]+;\s*$/m, 3],
    [/@media\b|@keyframes\b|@import\b/, 4],
    [/\b\d+(px|rem|em|vh|vw|%)\b/, 2],
    [/#[\da-f]{3,8}\b/i, 1],
  ],
};

/** Best guess of the language of a snippet; 'plain' when nothing matches convincingly. */
export function detectLanguage(code: string): LanguageId {
  // The beginning is enough and keeps regex work bounded for long pastes.
  const src = code.trim().slice(0, 4000);
  if (!src) return 'plain';
  if (/^[[{]/.test(src)) {
    try {
      JSON.parse(src);
      return 'json';
    } catch {
      /* not JSON */
    }
  }
  let best: LanguageId = 'plain';
  let bestScore = 0;
  for (const [lang, rules] of Object.entries(RULES) as [LanguageId, Rule[]][]) {
    const s = score(src, rules);
    if (s > bestScore) {
      best = lang;
      bestScore = s;
    }
  }
  // TypeScript is a superset of JavaScript: clear TS-only syntax wins.
  if (best === 'javascript' && score(src, RULES.typescript!) >= 3) return 'typescript';
  // "key: value;" lines inside braces are CSS, not YAML.
  if (best === 'yaml' && /\{[^}]*;[^}]*\}/.test(src)) return 'css';
  return bestScore >= 3 ? best : 'plain';
}

function score(src: string, rules: Rule[]): number {
  let s = 0;
  for (const [re, w] of rules) if (re.test(src)) s += w;
  return s;
}
