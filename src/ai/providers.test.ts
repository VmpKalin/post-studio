/** Provider clients with the network mocked: request shape, response reading, error mapping. No real API calls. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import Anthropic from '@anthropic-ai/sdk';
import { buildAnthropicParams, mapAnthropicError, readStructured } from './anthropic';
import { runStructured, setProviderOverride } from './client';
import { buildCopyPost } from './copy';
import { claudeRequestOptions, FALLBACK_BETA } from './models';
import { buildOpenAiBody, callOpenAi, normalizeBaseUrl, readOpenAiResponse, testOpenAi } from './openai';
import { buildCaptionRequest } from './prompts';
import { validateCaption } from './schemas';
import { AiError, type AiImage } from './types';

const image: AiImage = {
  label: 'Photo 1',
  mediaType: 'image/jpeg',
  base64: 'QUJD',
  width: 4,
  height: 3,
  bytes: 3,
};
const req = buildCaptionRequest({ platform: 'linkedin', language: 'en', note: 'note', images: [image] });
const goodCaption = { titles: ['One', 'Two', 'Three'], post: 'Body', hashtags: ['#a'] };

async function kind(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'ok';
  } catch (e) {
    return e instanceof AiError ? e.kind : `other:${String(e)}`;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  setProviderOverride(null);
});

describe('Claude request options', () => {
  it('Opus 5.5 and Sonnet 5.5: adaptive thinking, explicit effort, server-side fallback', () => {
    for (const m of ['claude-opus-5-5', 'claude-sonnet-5-5']) {
      expect(claudeRequestOptions(m, 'medium')).toEqual({
        thinking: { type: 'adaptive' },
        effort: 'medium',
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      });
    }
  });

  it('Haiku 5.5 has no server-side fallback; unknown models get no extra params', () => {
    expect(claudeRequestOptions('claude-haiku-5-5', 'low')).toMatchObject({
      betas: undefined,
      fallbacks: undefined,
      effort: 'low',
    });
    expect(claudeRequestOptions('claude-custom', 'low')).toEqual({
      thinking: undefined,
      effort: undefined,
      betas: undefined,
      fallbacks: undefined,
    });
  });

  it('builds a Messages body with base64 images before the text and a JSON schema format', () => {
    const p = buildAnthropicParams(req, 'claude-opus-5-5');
    expect(p.model).toBe('claude-opus-5-5');
    expect(p.system).toBe(req.system);
    const content = p.messages[0]!.content as { type: string }[];
    expect(content.map((b) => b.type)).toEqual(['image', 'text']);
    expect(content[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' },
    });
    expect(p.output_config).toEqual({
      effort: 'medium',
      format: { type: 'json_schema', schema: req.schema },
    });
    expect(p).toMatchObject({ thinking: { type: 'adaptive' }, betas: [FALLBACK_BETA], fallbacks: 'default' });
  });
});

describe('reading Claude responses', () => {
  it('checks stop_reason before content', () => {
    expect(() => readStructured({ stop_reason: 'refusal', content: [], stop_details: null })).toThrow(
      AiError,
    );
    try {
      readStructured({
        stop_reason: 'refusal',
        content: [],
        stop_details: { type: 'refusal', category: 'cyber', explanation: null } as never,
      });
    } catch (e) {
      expect((e as AiError).kind).toBe('refusal');
      expect((e as AiError).detail).toBe('cyber');
    }
    try {
      readStructured({ stop_reason: 'max_tokens', content: [], stop_details: null });
    } catch (e) {
      expect((e as AiError).kind).toBe('truncated');
    }
  });

  it('joins text blocks and skips thinking blocks', () => {
    const out = readStructured({
      stop_reason: 'end_turn',
      stop_details: null,
      content: [
        { type: 'thinking', thinking: '', signature: 's' },
        { type: 'text', text: '{"title":', citations: null },
        { type: 'text', text: '"Hi"}', citations: null },
      ] as never,
    });
    expect(out).toEqual({ title: 'Hi' });
  });

  it('maps SDK errors to plain kinds', () => {
    const h = new Headers();
    expect(mapAnthropicError(new Anthropic.AuthenticationError(401, undefined, 'bad', h)).kind).toBe(
      'invalid-key',
    );
    expect(mapAnthropicError(new Anthropic.RateLimitError(429, undefined, 'slow', h)).kind).toBe(
      'rate-limit',
    );
    expect(mapAnthropicError(new Anthropic.NotFoundError(404, undefined, 'nf', h)).kind).toBe(
      'model-not-found',
    );
    expect(mapAnthropicError(new Anthropic.APIConnectionTimeoutError()).kind).toBe('timeout');
    expect(mapAnthropicError(new Anthropic.APIConnectionError({ message: 'x' })).kind).toBe('network');
    expect(mapAnthropicError(new Anthropic.APIUserAbortError()).kind).toBe('aborted');
    expect(mapAnthropicError(new Anthropic.InternalServerError(529, undefined, 'busy', h)).kind).toBe(
      'overloaded',
    );
  });
});

describe('OpenAI-compatible provider', () => {
  it('normalizes base URLs', () => {
    expect(normalizeBaseUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1');
    expect(normalizeBaseUrl('localhost:11434/v1')).toBe('http://localhost:11434/v1');
    expect(normalizeBaseUrl('api.example.com/v1/chat/completions')).toBe('https://api.example.com/v1');
  });

  it('builds a chat body with a json_schema response format and data URL images', () => {
    const b = buildOpenAiBody(req, 'm', true) as unknown as {
      messages: { role: string; content: unknown }[];
      response_format: { type: string; json_schema: { name: string; strict: boolean } };
    };
    expect(b.response_format.type).toBe('json_schema');
    expect(b.response_format.json_schema).toMatchObject({ name: 'post_caption', strict: true });
    expect(b.messages[0]).toEqual({ role: 'system', content: req.system });
    const parts = b.messages[1]!.content as { type: string; image_url?: { url: string } }[];
    expect(parts[1]!.image_url!.url).toBe('data:image/jpeg;base64,QUJD');
    expect('response_format' in buildOpenAiBody(req, 'm', false)).toBe(false);
  });

  it('reads answers, refusals and truncation', () => {
    expect(
      readOpenAiResponse({ choices: [{ message: { content: '{"a":1}' }, finish_reason: 'stop' }] }),
    ).toEqual({ a: 1 });
    expect(() => readOpenAiResponse({ choices: [{ message: { content: '', refusal: 'no' } }] })).toThrow(
      /refusal/,
    );
    expect(() =>
      readOpenAiResponse({ choices: [{ message: { content: '{' }, finish_reason: 'length' }] }),
    ).toThrow(/truncated/);
  });

  it('retries once without response_format when the server rejects it', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'unsupported' } }), { status: 400 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(goodCaption) } }] }), {
          status: 200,
        }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const out = await callOpenAi(req, { baseUrl: 'https://x.test/v1', apiKey: 'k', model: 'm' });
    expect(out).toEqual(goodCaption);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://x.test/v1/chat/completions');
    expect((init as RequestInit).headers).toMatchObject({ authorization: 'Bearer k' });
    expect(JSON.parse((init as RequestInit).body as string).response_format).toBeTruthy();
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body as string).response_format).toBeUndefined();
  });

  it('maps HTTP and network failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })));
    expect(await kind(callOpenAi(req, { baseUrl: 'https://x.test', apiKey: 'k', model: 'm' }))).toBe(
      'invalid-key',
    );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 429 })));
    expect(await kind(callOpenAi(req, { baseUrl: 'https://x.test', apiKey: 'k', model: 'm' }))).toBe(
      'rate-limit',
    );
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(await kind(callOpenAi(req, { baseUrl: 'https://x.test', apiKey: 'k', model: 'm' }))).toBe(
      'network',
    );
  });

  it('cancels in-flight requests', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) =>
            init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
          ),
      ),
    );
    const ctrl = new AbortController();
    const p = callOpenAi(req, { baseUrl: 'https://x.test', apiKey: 'k', model: 'm' }, ctrl.signal);
    ctrl.abort();
    expect(await kind(p)).toBe('aborted');
  });

  it('test connection lists models and checks the chosen one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ data: [{ id: 'a' }, { id: 'b' }] }), { status: 200 })),
    );
    expect(await testOpenAi({ baseUrl: 'https://x.test', apiKey: '', model: 'b' })).toBe('b');
    expect(await kind(testOpenAi({ baseUrl: 'https://x.test', apiKey: '', model: 'zzz' }))).toBe(
      'model-not-found',
    );
  });
});

describe('runStructured', () => {
  it('validates and retries once on invalid output', async () => {
    const call = vi.fn().mockResolvedValueOnce({ titles: [] }).mockResolvedValueOnce(goodCaption);
    setProviderOverride(call);
    const out = await runStructured(req, validateCaption);
    expect(out.titles).toEqual(['One', 'Two', 'Three']);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('does not retry other errors', async () => {
    const call = vi.fn().mockRejectedValue(new AiError('rate-limit'));
    setProviderOverride(call);
    expect(await kind(runStructured(req, validateCaption))).toBe('rate-limit');
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('stops when aborted before sending', async () => {
    const call = vi.fn();
    setProviderOverride(call);
    const ctrl = new AbortController();
    ctrl.abort();
    expect(await kind(runStructured(req, validateCaption, ctrl.signal))).toBe('aborted');
    expect(call).not.toHaveBeenCalled();
  });
});

describe('copy post', () => {
  it('joins post, hashtags and alt texts', () => {
    expect(
      buildCopyPost({
        post: 'Hello 👋\nworld',
        hashtags: ['#a', '#b'],
        altTexts: [
          { name: 'Slide 1', text: 'A cat.' },
          { name: 'Slide 2', text: '' },
          { name: 'Slide 3', text: 'A dog.' },
        ],
        altHeading: 'Alt text',
      }),
    ).toBe('Hello\nworld\n\n#a #b\n\nAlt text:\n1. Slide 1: A cat.\n2. Slide 3: A dog.');
    expect(
      buildCopyPost({ post: 'P', hashtags: [], altTexts: [{ name: 'S', text: 'Only' }], altHeading: 'Alt' }),
    ).toBe('P\n\nAlt:\nOnly');
  });
});
