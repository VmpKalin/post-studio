import { describe, expect, it } from 'vitest';
import {
  detectInWords,
  findInText,
  findNames,
  ibanValid,
  looksLikeToken,
  luhnValid,
  restoreOcrUnderscores,
  type OcrWord,
} from './detectors';

const kinds = (s: string) => findInText(s).map((m) => `${m.kind}:${m.text}`);

describe('findInText', () => {
  it('finds emails', () => {
    expect(kinds('write to olena.k@example.com today')).toEqual(['email:olena.k@example.com']);
  });

  it('finds phone numbers in common formats', () => {
    expect(findInText('Call +380 67 123 45 67 now').map((m) => m.kind)).toContain('phone');
    expect(findInText('(067) 123-45-67').map((m) => m.kind)).toContain('phone');
    expect(findInText('+1 415 555 0100').map((m) => m.kind)).toContain('phone');
  });

  it('does not flag dates and short numbers as phones', () => {
    expect(findInText('Released 2024-01-15, v1.2.3, port 8080').filter((m) => m.kind === 'phone')).toEqual(
      [],
    );
  });

  it('finds API keys and tokens', () => {
    const s = 'OPENAI_API_KEY=sk-proj-abcdefghijklmnopqrstuvwxyz0123456789';
    expect(findInText(s).some((m) => m.kind === 'secret')).toBe(true);
    expect(
      findInText('token ghp_aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789').some((m) => m.kind === 'secret'),
    ).toBe(true);
    expect(findInText('AKIAIOSFODNN7EXAMPLE').some((m) => m.kind === 'secret')).toBe(true);
    expect(
      findInText(
        'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
      ).some((m) => m.kind === 'secret'),
    ).toBe(true);
    expect(findInText('123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw1').some((m) => m.kind === 'secret')).toBe(
      true,
    );
  });

  it('finds secret assignments', () => {
    const m = findInText('password: hunter2hunter');
    expect(m.find((x) => x.kind === 'secret')?.text).toBe('hunter2hunter');
  });

  it('finds URLs carrying tokens but not plain URLs', () => {
    expect(
      findInText('https://example.com/cb?code=abc123def456&state=1').some((m) => m.kind === 'url-token'),
    ).toBe(true);
    expect(findInText('see https://example.com/docs/page').some((m) => m.kind === 'url-token')).toBe(false);
  });

  it('validates IBANs', () => {
    expect(ibanValid('GB82 WEST 1234 5698 7654 32')).toBe(true);
    expect(ibanValid('GB82 WEST 1234 5698 7654 33')).toBe(false);
    expect(findInText('IBAN: GB82 WEST 1234 5698 7654 32').some((m) => m.kind === 'iban')).toBe(true);
  });

  it('validates card numbers with Luhn', () => {
    expect(luhnValid('4111 1111 1111 1111')).toBe(true);
    expect(luhnValid('4111 1111 1111 1112')).toBe(false);
    expect(findInText('card 4111 1111 1111 1111').some((m) => m.kind === 'card')).toBe(true);
  });

  it('flags high-entropy strings as tokens but not normal words or code', () => {
    expect(looksLikeToken('Zx9qL2mN8vB4cR7tY1wE5uI3oP6aS0dF')).toBe(true);
    expect(looksLikeToken('useEffectCallbackHandler')).toBe(false);
    expect(looksLikeToken('hello')).toBe(false);
  });
});

describe('findInText on screenshots of code and terminals', () => {
  const secrets = (s: string) =>
    findInText(s)
      .filter((m) => m.kind === 'secret')
      .map((m) => m.text);

  it('finds .env style assignments with prefixed keys', () => {
    expect(secrets('STRIPE_SECRET_KEY=sk_live_51HxYzAbCdEfGhIjKlMnOp')).toEqual([
      'sk_live_51HxYzAbCdEfGhIjKlMnOp',
    ]);
    expect(secrets('DB_PASSWORD=hunter2')).toEqual(['hunter2']);
    expect(secrets('aws_secret_access_key = wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY')).toEqual([
      'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    ]);
  });

  it('finds bearer tokens and passwords inside URLs', () => {
    expect(secrets('Authorization: Bearer abc123def456ghi789')).toEqual(['abc123def456ghi789']);
    expect(secrets('DATABASE_URL=postgres://admin:S3cr3tPass@db.internal:5432/app')).toEqual(['S3cr3tPass']);
  });

  it('ignores code, types, env lookups and placeholders', () => {
    expect(findInText('password: string;')).toEqual([]);
    expect(findInText('const token = getToken();')).toEqual([]);
    expect(findInText('const apiKey = process.env.API_KEY;')).toEqual([]);
    expect(findInText('API_KEY=<your-key>')).toEqual([]);
    expect(findInText('TOKEN=${GITHUB_TOKEN}')).toEqual([]);
  });

  it('ignores public hashes: commit ids and package integrity', () => {
    expect(findInText('commit 3f2a9c1e5b7d8f0a2c4e6b8d0f1a3c5e7b9d1f2a')).toEqual([]);
    expect(findInText('"integrity": "sha512-Kq5sNclPz7QV2+lfQIuu1sVSpRS6WqyV7kEDGP8D0g=="')).toEqual([]);
    // A bare hex key without such context is still suspicious.
    expect(secrets('key 3f2a9c1e5b7d8f0a2c4e6b8d0f1a3c5e7b9d1f2a')).toHaveLength(1);
  });

  it('does not include the trailing space in card numbers', () => {
    expect(findInText('Card 4111 1111 1111 1111 exp 12/29').find((m) => m.kind === 'card')?.text).toBe(
      '4111 1111 1111 1111',
    );
  });
});

describe('findNames', () => {
  it('finds Latin and Cyrillic first + last name pairs', () => {
    expect(findNames('Message from Olena Kovalenko').map((m) => m.text)).toEqual(['Olena Kovalenko']);
    expect(findNames('Автор: Тарас Шевченко').map((m) => m.text)).toEqual(['Тарас Шевченко']);
    expect(findNames('Pull Request merged')).toEqual([]);
  });
});

describe('detectInWords', () => {
  const word = (text: string, x: number, line = 0): OcrWord => ({
    text,
    box: { x, y: 10, width: text.length * 10, height: 20 },
    confidence: 95,
    line,
  });

  it('maps a match spanning several words to one padded box', () => {
    const words = [
      word('Call', 0),
      word('+380', 50),
      word('67', 100),
      word('123', 130),
      word('45', 170),
      word('67', 200),
    ];
    const f = detectInWords(words, { pad: 2 });
    expect(f).toHaveLength(1);
    expect(f[0]!.kind).toBe('phone');
    expect(f[0]!.box.x).toBe(48);
    expect(f[0]!.box.x + f[0]!.box.width).toBe(222);
    expect(f[0]!.box.y).toBe(8);
  });

  it('narrows the box to part of a word', () => {
    const f = detectInWords([word('KEY=sk-ant-abcdefghijklmnopqrstuvwxyz', 0)], { pad: 0 });
    expect(f).toHaveLength(1);
    expect(f[0]!.box.x).toBeGreaterThan(30);
  });

  it('only reports names when asked', () => {
    const words = [word('Olena', 0), word('Kovalenko', 60)];
    expect(detectInWords(words)).toHaveLength(0);
    expect(detectInWords(words, { names: true })[0]!.kind).toBe('name');
  });
});

describe('env lines with non-secret values', () => {
  it('keeps an email in NAME=value an email, not a generic token', () => {
    const line = 'ADMIN_EMAIL=olena.petrenko@example.com';
    const found = findInText(line).map((m) => [m.kind, m.text]);
    expect(found).toEqual([['email', 'olena.petrenko@example.com']]);
  });

  it('still flags a high-entropy value and leaves the variable name visible', () => {
    const line = 'SESSION_SALT=Zx8Qp3Lr9Tn2Wv7Ks4Hd6Fm1';
    const found = findInText(line);
    expect(found).toHaveLength(1);
    expect(found[0]!.kind).toBe('secret');
    expect(found[0]!.text).toBe('Zx8Qp3Lr9Tn2Wv7Ks4Hd6Fm1');
  });
});

describe('OCR underscore recovery', () => {
  it('restores underscores in env names and key prefixes without changing length', () => {
    const ocr = 'STRIPE SECRET KEY=sk live 51HxQ2bK8f7Zq9LmN3pRt';
    const fixed = restoreOcrUnderscores(ocr);
    expect(fixed).toBe('STRIPE_SECRET_KEY=sk_live_51HxQ2bK8f7Zq9LmN3pRt');
    expect(fixed).toHaveLength(ocr.length);
  });

  it('finds the key in OCR words that lost their underscores', () => {
    const parts = ['STRIPE', 'SECRET', 'KEY=sk', 'live', '51HxQ2bK8f7Zq9LmN3pRt'];
    let x = 0;
    const words = parts.map((text) => {
      const w = { text, box: { x, y: 0, width: text.length * 10, height: 20 }, line: 1 };
      x += text.length * 10 + 10;
      return w;
    });
    const found = detectInWords(words);
    expect(found.map((f) => f.kind)).toContain('secret');
    const secret = found.find((f) => f.kind === 'secret')!;
    // The box starts at the value, not at the variable name.
    expect(secret.box.x).toBeGreaterThan(150);
  });
});
