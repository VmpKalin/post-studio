import { describe, expect, it } from 'vitest';
import { hasEmoji, stripEmoji } from './emoji';

describe('stripEmoji', () => {
  it('removes pictographs and tidies spaces', () => {
    expect(stripEmoji('Launch day 🚀 is here 🎉')).toBe('Launch day is here');
    expect(stripEmoji('🔥 Hot take')).toBe('Hot take');
  });

  it('removes ZWJ sequences, skin tones, flags and keycaps', () => {
    expect(stripEmoji('Team 👩‍💻👍🏽 work')).toBe('Team work');
    expect(stripEmoji('Made in 🇺🇦 Ukraine')).toBe('Made in Ukraine');
    expect(stripEmoji('Step 1️⃣ start')).toBe('Step 1 start');
    expect(stripEmoji('Love ❤️ it')).toBe('Love it');
  });

  it('keeps Cyrillic, punctuation, digits and text symbols', () => {
    const s = 'Привіт, світе! Ціна: 100 грн (c) © ® ™ — «лапки» #хештег';
    expect(stripEmoji(s)).toBe(s);
  });

  it('keeps line breaks of multi-line text', () => {
    expect(stripEmoji('Рядок один ✨\n\n✅ Рядок два')).toBe('Рядок один\n\nРядок два');
  });

  it('detects emoji', () => {
    expect(hasEmoji('ok 👍')).toBe(true);
    expect(hasEmoji('ok')).toBe(false);
    expect(hasEmoji('Ґанок і їжак')).toBe(false);
  });
});
