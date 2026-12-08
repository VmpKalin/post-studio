import { describe, expect, it } from 'vitest';
import { CODE_THEMES, detectLanguage, highlightSpans } from './highlight';
import { LANGUAGES, type LanguageId } from './languages';
import { tokenize, type TokenType } from './tokenize';

/** [text, type] pairs of the tokens. */
function toks(src: string, lang: LanguageId): [string, TokenType][] {
  return tokenize(src, lang).map((t) => [src.slice(t.start, t.end), t.type]);
}

/** Type of the token that covers exactly `text` (first occurrence). */
function typeOf(src: string, lang: LanguageId, text: string, from = 0): TokenType | undefined {
  const at = src.indexOf(text, from);
  return tokenize(src, lang).find((t) => t.start <= at && t.end >= at + text.length)?.type;
}

function wellFormed(src: string, lang: LanguageId): void {
  const list = tokenize(src, lang);
  let prev = 0;
  for (const t of list) {
    expect(t.start).toBeGreaterThanOrEqual(prev);
    expect(t.end).toBeGreaterThan(t.start);
    expect(t.end).toBeLessThanOrEqual(src.length);
    prev = t.end;
  }
}

describe('tokenizer: TypeScript / JavaScript', () => {
  const ts = `// greet a user
interface User { name: string; age?: number }
export async function greet(u: User): Promise<void> {
  const msg = \`Hi \${u.name}\`;
  console.log(msg, 42, true);
}`;
  it('classifies tokens', () => {
    expect(typeOf(ts, 'typescript', '// greet a user')).toBe('comment');
    expect(typeOf(ts, 'typescript', 'interface')).toBe('keyword');
    expect(typeOf(ts, 'typescript', 'User')).toBe('type');
    expect(typeOf(ts, 'typescript', 'string')).toBe('type');
    expect(typeOf(ts, 'typescript', 'greet', 60)).toBe('function');
    expect(typeOf(ts, 'typescript', '`Hi ${u.name}`')).toBe('string');
    expect(typeOf(ts, 'typescript', 'log')).toBe('function');
    expect(typeOf(ts, 'typescript', '42')).toBe('number');
    expect(typeOf(ts, 'typescript', 'true')).toBe('literal');
    wellFormed(ts, 'typescript');
  });
  it('javascript handles regex-free code, block comments and properties', () => {
    const js = '/* a */ const x = obj.value + 1.5e3;';
    expect(toks(js, 'javascript')).toEqual([
      ['/* a */', 'comment'],
      ['const', 'keyword'],
      ['=', 'operator'],
      ['.', 'punct'],
      ['value', 'property'],
      ['+', 'operator'],
      ['1.5e3', 'number'],
      [';', 'punct'],
    ]);
  });
});

describe('tokenizer: Python', () => {
  const py = `@dataclass
class Point:
    """A point."""
    def dist(self, other) -> float:
        return f"{self.x}" if other is None else 0x1F  # done`;
  it('classifies tokens', () => {
    expect(typeOf(py, 'python', '@dataclass')).toBe('meta');
    expect(typeOf(py, 'python', 'class', py.indexOf('\nclass'))).toBe('keyword');
    expect(typeOf(py, 'python', 'Point')).toBe('type');
    expect(typeOf(py, 'python', '"""A point."""')).toBe('string');
    expect(typeOf(py, 'python', 'dist')).toBe('function');
    expect(typeOf(py, 'python', 'float')).toBe('type');
    expect(typeOf(py, 'python', 'f"{self.x}"')).toBe('string');
    expect(typeOf(py, 'python', 'None')).toBe('literal');
    expect(typeOf(py, 'python', '0x1F')).toBe('number');
    expect(typeOf(py, 'python', '# done')).toBe('comment');
    wellFormed(py, 'python');
  });
});

describe('tokenizer: Go', () => {
  const go =
    'package main\n\nfunc main() {\n\tx := `raw\nstring`\n\tif err != nil { fmt.Println("x", 3) }\n}';
  it('classifies tokens', () => {
    expect(typeOf(go, 'go', 'package')).toBe('keyword');
    expect(typeOf(go, 'go', 'main', 10)).toBe('function');
    expect(typeOf(go, 'go', '`raw\nstring`')).toBe('string');
    expect(typeOf(go, 'go', 'nil')).toBe('literal');
    expect(typeOf(go, 'go', 'Println')).toBe('function');
    expect(typeOf(go, 'go', '3')).toBe('number');
    wellFormed(go, 'go');
  });
});

describe('tokenizer: Rust', () => {
  const rs = `fn longest<'a>(x: &'a str) -> Option<String> {
    let mut c = 'z';
    let s = r#"raw "quoted""#;
    println!("{}", x);
    None
}`;
  it('classifies tokens, char literals vs lifetimes, raw strings and macros', () => {
    expect(typeOf(rs, 'rust', 'fn')).toBe('keyword');
    expect(typeOf(rs, 'rust', 'longest')).toBe('function');
    expect(typeOf(rs, 'rust', "'a")).toBe('type');
    expect(typeOf(rs, 'rust', 'str')).toBe('type');
    expect(typeOf(rs, 'rust', "'z'")).toBe('string');
    expect(typeOf(rs, 'rust', 'r#"raw "quoted""#')).toBe('string');
    expect(typeOf(rs, 'rust', 'println!')).toBe('function');
    expect(typeOf(rs, 'rust', 'None')).toBe('literal');
    wellFormed(rs, 'rust');
  });
});

describe('tokenizer: Java / Kotlin', () => {
  it('java', () => {
    const java = '@Override\npublic static void main(String[] args) { System.out.println("hi"); }';
    expect(typeOf(java, 'java', '@Override')).toBe('meta');
    expect(typeOf(java, 'java', 'public')).toBe('keyword');
    expect(typeOf(java, 'java', 'void')).toBe('type');
    expect(typeOf(java, 'java', 'String')).toBe('type');
    expect(typeOf(java, 'java', 'println')).toBe('function');
    expect(typeOf(java, 'java', '"hi"')).toBe('string');
    wellFormed(java, 'java');
  });
  it('kotlin', () => {
    const kt = 'data class User(val name: String)\nfun hello() = println("""multi\nline""")';
    expect(typeOf(kt, 'kotlin', 'data')).toBe('keyword');
    expect(typeOf(kt, 'kotlin', 'val')).toBe('keyword');
    expect(typeOf(kt, 'kotlin', 'String')).toBe('type');
    expect(typeOf(kt, 'kotlin', 'hello')).toBe('function');
    expect(typeOf(kt, 'kotlin', '"""multi\nline"""')).toBe('string');
    wellFormed(kt, 'kotlin');
  });
});

describe('tokenizer: C#', () => {
  const cs =
    'using System;\npublic record Person(string Name) { public int Age { get; init; } }\nvar s = $"Hi {name}";';
  it('classifies tokens and interpolated strings', () => {
    expect(typeOf(cs, 'csharp', 'using')).toBe('keyword');
    expect(typeOf(cs, 'csharp', 'record')).toBe('keyword');
    expect(typeOf(cs, 'csharp', 'string')).toBe('type');
    expect(typeOf(cs, 'csharp', 'get')).toBe('keyword');
    expect(typeOf(cs, 'csharp', '$"Hi {name}"')).toBe('string');
    wellFormed(cs, 'csharp');
  });
});

describe('tokenizer: SQL', () => {
  const sql =
    "-- top users\nSELECT u.name, COUNT(*) AS n FROM users u WHERE u.active = true AND u.city = 'Kyiv' LIMIT 10;";
  it('is case-insensitive and finds functions, strings and numbers', () => {
    expect(typeOf(sql, 'sql', '-- top users')).toBe('comment');
    expect(typeOf(sql, 'sql', 'SELECT')).toBe('keyword');
    expect(typeOf(sql, 'sql', 'COUNT')).toBe('function');
    expect(typeOf(sql, 'sql', 'true')).toBe('literal');
    expect(typeOf(sql, 'sql', "'Kyiv'")).toBe('string');
    expect(typeOf(sql, 'sql', '10')).toBe('number');
    expect(typeOf('select 1 from t', 'sql', 'from')).toBe('keyword');
    wellFormed(sql, 'sql');
  });
});

describe('tokenizer: JSON', () => {
  const json = '{\n  "name": "PostStudio",\n  "stars": -1.5e2,\n  "ok": true,\n  "tags": [null]\n}';
  it('separates keys from string values', () => {
    expect(typeOf(json, 'json', '"name"')).toBe('property');
    expect(typeOf(json, 'json', '"PostStudio"')).toBe('string');
    expect(typeOf(json, 'json', '-1.5e2')).toBe('number');
    expect(typeOf(json, 'json', 'true')).toBe('literal');
    expect(typeOf(json, 'json', 'null')).toBe('literal');
    wellFormed(json, 'json');
  });
});

describe('tokenizer: YAML', () => {
  const yaml =
    '---\n# deploy\nname: web # inline\nreplicas: 3\nenabled: yes\nimage: "nginx:1.27"\nports:\n  - 80\n  - name: http\nbase: &base\n  a: 1';
  it('classifies keys, scalars and comments', () => {
    expect(typeOf(yaml, 'yaml', '---')).toBe('meta');
    expect(typeOf(yaml, 'yaml', '# deploy')).toBe('comment');
    expect(typeOf(yaml, 'yaml', 'name')).toBe('property');
    expect(typeOf(yaml, 'yaml', 'web')).toBe('string');
    expect(typeOf(yaml, 'yaml', '# inline')).toBe('comment');
    expect(typeOf(yaml, 'yaml', '3')).toBe('number');
    expect(typeOf(yaml, 'yaml', 'yes')).toBe('literal');
    expect(typeOf(yaml, 'yaml', '"nginx:1.27"')).toBe('string');
    expect(typeOf(yaml, 'yaml', '80')).toBe('number');
    expect(typeOf(yaml, 'yaml', 'name', yaml.indexOf('- name'))).toBe('property');
    expect(typeOf(yaml, 'yaml', '&base')).toBe('variable');
    wellFormed(yaml, 'yaml');
  });
});

describe('tokenizer: Bash', () => {
  const sh =
    '#!/usr/bin/env bash\n# build\nexport NODE_ENV=production\nif [ -f "$HOME/.rc" ]; then\n  npm run build --silent | tee log.txt\nfi';
  it('classifies shebang, variables, commands and flags', () => {
    expect(typeOf(sh, 'bash', '#!/usr/bin/env bash')).toBe('meta');
    expect(typeOf(sh, 'bash', '# build')).toBe('comment');
    expect(typeOf(sh, 'bash', 'export')).toBe('keyword');
    expect(typeOf(sh, 'bash', 'NODE_ENV')).toBe('variable');
    expect(typeOf(sh, 'bash', 'if')).toBe('keyword');
    expect(typeOf(sh, 'bash', '-f')).toBe('attr');
    expect(typeOf(sh, 'bash', '$HOME')).toBe('variable');
    expect(typeOf(sh, 'bash', '/.rc"')).toBe('string');
    expect(typeOf(sh, 'bash', 'npm')).toBe('function');
    expect(typeOf(sh, 'bash', '--silent')).toBe('attr');
    expect(typeOf(sh, 'bash', 'tee')).toBe('function');
    expect(typeOf(sh, 'bash', 'fi')).toBe('keyword');
    wellFormed(sh, 'bash');
  });
});

describe('tokenizer: HTML / CSS', () => {
  it('html tags, attributes, comments and embedded css', () => {
    const html =
      '<!DOCTYPE html>\n<!-- hero -->\n<div class="hero" hidden>Hi &amp; bye</div>\n<style>.a { color: red; }</style>';
    expect(typeOf(html, 'html', '<!DOCTYPE html>')).toBe('meta');
    expect(typeOf(html, 'html', '<!-- hero -->')).toBe('comment');
    expect(typeOf(html, 'html', 'div')).toBe('tag');
    expect(typeOf(html, 'html', 'class')).toBe('attr');
    expect(typeOf(html, 'html', '"hero"')).toBe('string');
    expect(typeOf(html, 'html', 'hidden')).toBe('attr');
    expect(typeOf(html, 'html', '&amp;')).toBe('literal');
    expect(typeOf(html, 'html', 'color')).toBe('property');
    wellFormed(html, 'html');
  });
  it('css selectors, properties, values and at-rules', () => {
    const css =
      '/* card */\n@media (max-width: 600px) {\n  .card > h2:hover { color: #fff; margin: 0 1.5rem !important; background: rgb(0 0 0 / 50%); }\n}';
    expect(typeOf(css, 'css', '/* card */')).toBe('comment');
    expect(typeOf(css, 'css', '@media')).toBe('keyword');
    expect(typeOf(css, 'css', '.card')).toBe('type');
    expect(typeOf(css, 'css', 'h2')).toBe('tag');
    expect(typeOf(css, 'css', ':hover')).toBe('keyword');
    expect(typeOf(css, 'css', 'color')).toBe('property');
    expect(typeOf(css, 'css', '#fff')).toBe('number');
    expect(typeOf(css, 'css', '1.5rem')).toBe('number');
    expect(typeOf(css, 'css', '!important')).toBe('keyword');
    expect(typeOf(css, 'css', 'rgb')).toBe('function');
    wellFormed(css, 'css');
  });
});

describe('tokenizer robustness', () => {
  it('never throws on unbalanced input and tokens stay inside the source', () => {
    const nasty = ['"unterminated', "'", '/* open', '`x ${', '<div class="', '{ "a": ', 'a: "b', '$', '#'];
    for (const lang of LANGUAGES.map((l) => l.id)) {
      for (const src of nasty) wellFormed(src, lang);
    }
  });
  it('plain text has no tokens', () => {
    expect(tokenize('just words', 'plain')).toEqual([]);
  });
});

describe('detectLanguage', () => {
  const cases: [LanguageId, string][] = [
    ['typescript', 'interface Props { title: string }\nconst x: number = 1;'],
    ['javascript', "const fs = require('fs');\nconsole.log(fs.readFileSync('a'));"],
    ['python', 'def add(a, b):\n    return a + b\n\nprint(add(1, 2))'],
    ['go', 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("hi")\n}'],
    ['rust', 'fn main() {\n    let mut v = Vec::new();\n    println!("{:?}", v);\n}'],
    [
      'java',
      'public class Main {\n  public static void main(String[] args) {\n    System.out.println("hi");\n  }\n}',
    ],
    ['kotlin', 'data class User(val name: String)\n\nfun main() {\n    println(User("a"))\n}'],
    ['csharp', 'using System;\n\nclass P {\n  static void Main() { Console.WriteLine("hi"); }\n}'],
    ['sql', 'SELECT id, name FROM users WHERE active = 1 ORDER BY name;'],
    ['json', '{ "a": 1, "b": [true, null] }'],
    ['yaml', 'name: build\non:\n  push:\n    branches: [main]\njobs:\n  test:\n    runs-on: ubuntu-latest'],
    ['bash', '#!/bin/bash\nset -e\nfor f in *.png; do\n  echo "$f"\ndone'],
    ['html', '<!DOCTYPE html>\n<html><body><div class="a">Hi</div></body></html>'],
    [
      'css',
      '.card {\n  color: #333;\n  padding: 12px;\n}\n@media (max-width: 600px) { .card { padding: 4px; } }',
    ],
  ];
  for (const [lang, src] of cases) {
    it(`detects ${lang}`, () => expect(detectLanguage(src)).toBe(lang));
  }
  it('stays fast on long, unbalanced input', () => {
    const junk = ('SELECT id, name FROM users WHERE a b c d e f g h ' + 'word-word.word ').repeat(300);
    const t0 = performance.now();
    for (const [, src] of cases) detectLanguage(src.repeat(40));
    detectLanguage(junk);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
  it('falls back to plain text', () => {
    expect(detectLanguage('Hello, this is just a sentence.')).toBe('plain');
    expect(detectLanguage('   ')).toBe('plain');
  });
});

describe('highlightSpans', () => {
  it('produces sorted, non-overlapping spans with theme colors', () => {
    const code = 'const a = "x"; // c';
    for (const theme of ['light', 'dark'] as const) {
      const spans = highlightSpans(code, 'javascript', theme);
      expect(spans[0]).toEqual({ start: 0, end: 5, color: CODE_THEMES[theme].colors.keyword });
      expect(spans.at(-1)).toEqual({ start: 15, end: 19, color: CODE_THEMES[theme].colors.comment });
      for (let i = 1; i < spans.length; i++)
        expect(spans[i]!.start).toBeGreaterThanOrEqual(spans[i - 1]!.end);
    }
  });
  it('light and dark themes differ', () => {
    const light = highlightSpans('let x = 1', 'javascript', 'light');
    const dark = highlightSpans('let x = 1', 'javascript', 'dark');
    expect(light.map((s) => s.color)).not.toEqual(dark.map((s) => s.color));
  });
});
