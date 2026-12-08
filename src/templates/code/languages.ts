/**
 * Language definitions for the small syntax highlighter. C-like languages share one scanner driven by
 * these tables; JSON, YAML, Bash, SQL, HTML and CSS have dedicated scanners in tokenize.ts.
 */

export type LanguageId =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'go'
  | 'rust'
  | 'java'
  | 'kotlin'
  | 'csharp'
  | 'sql'
  | 'json'
  | 'yaml'
  | 'bash'
  | 'html'
  | 'css'
  | 'plain';

export interface LanguageInfo {
  id: LanguageId;
  label: string;
  /** File name shown in the code card window title. */
  fileName: string;
}

export const LANGUAGES: LanguageInfo[] = [
  { id: 'typescript', label: 'TypeScript', fileName: 'index.ts' },
  { id: 'javascript', label: 'JavaScript', fileName: 'index.js' },
  { id: 'python', label: 'Python', fileName: 'main.py' },
  { id: 'go', label: 'Go', fileName: 'main.go' },
  { id: 'rust', label: 'Rust', fileName: 'main.rs' },
  { id: 'java', label: 'Java', fileName: 'Main.java' },
  { id: 'kotlin', label: 'Kotlin', fileName: 'Main.kt' },
  { id: 'csharp', label: 'C#', fileName: 'Program.cs' },
  { id: 'sql', label: 'SQL', fileName: 'query.sql' },
  { id: 'json', label: 'JSON', fileName: 'data.json' },
  { id: 'yaml', label: 'YAML', fileName: 'config.yaml' },
  { id: 'bash', label: 'Bash', fileName: 'script.sh' },
  { id: 'html', label: 'HTML', fileName: 'index.html' },
  { id: 'css', label: 'CSS', fileName: 'styles.css' },
  { id: 'plain', label: 'Text', fileName: 'snippet.txt' },
];

export function languageInfo(id: string): LanguageInfo {
  return LANGUAGES.find((l) => l.id === id) ?? LANGUAGES[LANGUAGES.length - 1]!;
}

export interface StringDelim {
  open: string;
  close: string;
  multiline: boolean;
  /** Backslash escapes. */
  escape: boolean;
}

export interface CLikeDef {
  keywords: Set<string>;
  /** true, false, null, None, nil ... */
  literals: Set<string>;
  /** Built-in type names (lowercase ones; Capitalized identifiers count as types when capsTypes). */
  types: Set<string>;
  capsTypes: boolean;
  lineComments: string[];
  blockComments: [string, string][];
  /** Longest first. */
  strings: StringDelim[];
  /** Letters that may prefix a string literal (python f"", rust b"", c# $"" / @""). */
  stringPrefixes?: RegExp;
  /** '@name' is an annotation / decorator. */
  annotations: boolean;
  /** 'name!' is a macro call (rust). */
  macros?: boolean;
  /** Rust char literals vs lifetimes. */
  rustChars?: boolean;
}

const set = (s: string) => new Set(s.split(/\s+/).filter(Boolean));

const dq: StringDelim = { open: '"', close: '"', multiline: false, escape: true };
const sq: StringDelim = { open: "'", close: "'", multiline: false, escape: true };
const bt: StringDelim = { open: '`', close: '`', multiline: true, escape: true };

const JS_KEYWORDS =
  'async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield as';

export const CLIKE: Partial<Record<LanguageId, CLikeDef>> = {
  javascript: {
    keywords: set(JS_KEYWORDS),
    literals: set('true false null undefined NaN Infinity'),
    types: set(''),
    capsTypes: true,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [bt, dq, sq],
    annotations: true,
  },
  typescript: {
    keywords: set(
      JS_KEYWORDS +
        ' interface type enum implements namespace declare abstract private protected public readonly keyof infer is satisfies module override',
    ),
    literals: set('true false null undefined NaN Infinity'),
    types: set('string number boolean any unknown never void object bigint symbol'),
    capsTypes: true,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [bt, dq, sq],
    annotations: true,
  },
  python: {
    keywords: set(
      'and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case self cls',
    ),
    literals: set('True False None'),
    types: set('int float str bool list dict set tuple bytes object type'),
    capsTypes: true,
    lineComments: ['#'],
    blockComments: [],
    strings: [
      { open: '"""', close: '"""', multiline: true, escape: true },
      { open: "'''", close: "'''", multiline: true, escape: true },
      dq,
      sq,
    ],
    stringPrefixes: /^[rRbBfFuU]{1,2}$/,
    annotations: true,
  },
  go: {
    keywords: set(
      'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var',
    ),
    literals: set('true false nil iota'),
    types: set(
      'bool byte complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr any',
    ),
    capsTypes: false,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [{ open: '`', close: '`', multiline: true, escape: false }, dq, sq],
    annotations: false,
  },
  rust: {
    keywords: set(
      'as async await break const continue crate dyn else enum extern fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait type unsafe use where while',
    ),
    literals: set('true false None Some Ok Err'),
    types: set(
      'i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 bool char str String Vec Option Result Box',
    ),
    capsTypes: true,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [dq],
    stringPrefixes: /^(?:b|r#*|br#*)$/,
    annotations: false,
    macros: true,
    rustChars: true,
  },
  java: {
    keywords: set(
      'abstract assert break case catch class const continue default do else enum extends final finally for goto if implements import instanceof interface native new package private protected public return static strictfp super switch synchronized this throw throws transient try volatile while var record yield sealed permits',
    ),
    literals: set('true false null'),
    types: set('boolean byte char double float int long short void String'),
    capsTypes: true,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [{ open: '"""', close: '"""', multiline: true, escape: true }, dq, sq],
    annotations: true,
  },
  kotlin: {
    keywords: set(
      'as break class continue do else for fun if in interface is object package return super this throw try typealias typeof val var when while by catch constructor companion data enum finally get import init internal lateinit open operator out override private protected public sealed set suspend vararg inline reified',
    ),
    literals: set('true false null'),
    types: set('Int Long Short Byte Double Float Boolean Char String Unit Any Nothing List Map Set'),
    capsTypes: true,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [{ open: '"""', close: '"""', multiline: true, escape: false }, dq, sq],
    annotations: true,
  },
  csharp: {
    keywords: set(
      'abstract as base break case catch checked class const continue default delegate do else enum event explicit extern finally fixed for foreach goto if implicit in interface internal is lock namespace new operator out override params private protected public readonly ref return sealed sizeof stackalloc static struct switch this throw try typeof unchecked unsafe using virtual volatile while async await var get set init record with when where yield nameof',
    ),
    literals: set('true false null'),
    types: set(
      'bool byte char decimal double float int long object sbyte short string uint ulong ushort void dynamic',
    ),
    capsTypes: true,
    lineComments: ['//'],
    blockComments: [['/*', '*/']],
    strings: [dq, sq],
    stringPrefixes: /^(?:\$|@|\$@|@\$)$/,
    annotations: false,
  },
};

export const SQL_KEYWORDS = set(
  'select from where and or not insert into values update set delete create table drop alter add column index view join inner left right full outer cross on as group by order having limit offset union all distinct case when then else end is null like in between exists primary key foreign references default unique check constraint returning with recursive asc desc if begin commit rollback transaction database schema grant revoke truncate cascade over partition window fetch next rows only',
);
export const SQL_TYPES = set(
  'int integer bigint smallint serial bigserial decimal numeric real float double precision varchar char text boolean bool date time timestamp timestamptz interval uuid json jsonb bytea blob',
);
export const SQL_LITERALS = set('true false null');

export const BASH_KEYWORDS = set(
  'if then else elif fi for while until do done case esac in function select return break continue local export readonly declare unset shift source alias time',
);
export const BASH_BUILTINS = set(
  'echo printf cd ls cat grep sed awk curl wget sudo rm cp mv mkdir touch chmod chown git npm npx pnpm yarn node python pip docker kubectl make test exit set read eval exec trap kill ssh tar find xargs sort uniq head tail',
);
