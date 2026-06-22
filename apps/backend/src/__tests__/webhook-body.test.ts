import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyContentType,
  parseWebhookBody,
  expandFormKeys,
  readWebhookRequest,
  MAX_WEBHOOK_BYTES,
  type WebhookRequestLike,
} from '../services/webhook-body.js';
import { mapWebhookPayload } from '../services/webhook-attribution.js';

// Minimal fake of a Hono request for readWebhookRequest.
function fakeReq(opts: {
  headers?: Record<string, string>;
  body?: string;
  multipart?: Record<string, unknown>;
  throwOnParseBody?: boolean;
}): WebhookRequestLike {
  const headers = Object.fromEntries(Object.entries(opts.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
  return {
    header: (name: string) => headers[name.toLowerCase()],
    text: async () => opts.body ?? '',
    parseBody: async () => {
      if (opts.throwOnParseBody) throw new Error('bad multipart');
      return opts.multipart ?? {};
    },
  };
}

describe('Webhook body parsing', () => {
  describe('classifyContentType', () => {
    it('classifies the major content types (and charset suffixes)', () => {
      assert.equal(classifyContentType('application/json'), 'json');
      assert.equal(classifyContentType('application/json; charset=utf-8'), 'json');
      assert.equal(classifyContentType('application/vnd.api+json'), 'json');
      assert.equal(classifyContentType('application/x-www-form-urlencoded'), 'urlencoded');
      assert.equal(classifyContentType('multipart/form-data; boundary=xyz'), 'multipart');
      assert.equal(classifyContentType('text/plain'), 'unknown');
      assert.equal(classifyContentType(undefined), 'unknown');
    });
  });

  describe('expandFormKeys (bracket notation)', () => {
    it('expands nested objects and arrays', () => {
      const out = expandFormKeys([
        ['type', 'subscribe'],
        ['contact[email]', 'lead@example.com'],
        ['contact[id]', '22'],
        ['items[0][id]', 'a'],
        ['items[1][id]', 'b'],
        ['tags[]', 'vip'],
        ['tags[]', 'lead'],
      ]);
      assert.equal(out.type, 'subscribe');
      assert.deepEqual(out.contact, { email: 'lead@example.com', id: '22' });
      assert.deepEqual(out.items, [{ id: 'a' }, { id: 'b' }]);
      assert.deepEqual(out.tags, ['vip', 'lead']);
    });
  });

  describe('parseWebhookBody', () => {
    it('parses valid JSON', () => {
      const r = parseWebhookBody('application/json', '{"a":1}');
      assert.ok(r.ok);
      assert.deepEqual((r as any).payload, { a: 1 });
    });

    it('rejects invalid JSON with explicit content-type', () => {
      const r = parseWebhookBody('application/json', '{not json');
      assert.equal(r.ok, false);
    });

    it('rejects empty JSON body', () => {
      const r = parseWebhookBody('application/json', '   ');
      assert.equal(r.ok, false);
    });

    it('parses form-urlencoded into a structured object', () => {
      const r = parseWebhookBody(
        'application/x-www-form-urlencoded',
        'type=subscribe&contact%5Bemail%5D=lead%40example.com&t1o1_smart_link_id=abc',
      );
      assert.ok(r.ok);
      assert.deepEqual((r as any).payload, {
        type: 'subscribe',
        contact: { email: 'lead@example.com' },
        t1o1_smart_link_id: 'abc',
      });
    });

    it('multipart is deferred to the request layer', () => {
      const r = parseWebhookBody('multipart/form-data; boundary=x', 'whatever');
      assert.equal(r.ok, false);
    });

    it('is lenient on missing content-type when the body is valid JSON', () => {
      const r = parseWebhookBody(undefined, '{"ok":true}');
      assert.ok(r.ok);
    });

    it('rejects truly unparseable bodies on an unknown content-type', () => {
      const r = parseWebhookBody('text/plain', 'not json and not pairs');
      assert.equal(r.ok, false);
    });
  });

  describe('readWebhookRequest', () => {
    it('reads JSON and marks it signable', async () => {
      const res = await readWebhookRequest(fakeReq({ headers: { 'content-type': 'application/json' }, body: '{"a":1}' }));
      assert.equal(res.ok, true);
      assert.equal(res.signable, true);
      assert.equal(res.rawBody, '{"a":1}');
      assert.deepEqual(res.payload, { a: 1 });
    });

    it('reads form-urlencoded and keeps the raw body for signing', async () => {
      const body = 'contact%5Bemail%5D=a%40b.com&type=subscribe';
      const res = await readWebhookRequest(fakeReq({ headers: { 'content-type': 'application/x-www-form-urlencoded' }, body }));
      assert.equal(res.ok, true);
      assert.equal(res.signable, true);
      assert.equal(res.rawBody, body, 'raw body must be preserved verbatim for HMAC');
      assert.deepEqual(res.payload, { contact: { email: 'a@b.com' }, type: 'subscribe' });
    });

    it('reads multipart (with Content-Length) and marks it NOT signable', async () => {
      const res = await readWebhookRequest(
        fakeReq({
          headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': '120' },
          multipart: { 'contact[email]': 'm@x.com' },
        }),
      );
      assert.equal(res.ok, true);
      assert.equal(res.signable, false);
      assert.deepEqual(res.payload, { contact: { email: 'm@x.com' } });
    });

    it('rejects multipart WITHOUT Content-Length (411) — unbounded buffering guard', async () => {
      const res = await readWebhookRequest(
        fakeReq({ headers: { 'content-type': 'multipart/form-data; boundary=x' }, multipart: { a: 'b' } }),
      );
      assert.equal(res.ok, false);
      assert.equal(res.status, 411);
    });

    it('rejects bodies over the size limit via content-length (413)', async () => {
      const res = await readWebhookRequest(
        fakeReq({ headers: { 'content-type': 'application/json', 'content-length': String(MAX_WEBHOOK_BYTES + 1) }, body: '{}' }),
      );
      assert.equal(res.ok, false);
      assert.equal(res.status, 413);
    });

    it('rejects an oversized raw body even when content-length lies', async () => {
      const big = '{"x":"' + 'a'.repeat(MAX_WEBHOOK_BYTES) + '"}';
      const res = await readWebhookRequest(fakeReq({ headers: { 'content-type': 'application/json' }, body: big }));
      assert.equal(res.ok, false);
      assert.equal(res.status, 413);
    });

    it('returns 400 on invalid JSON', async () => {
      const res = await readWebhookRequest(fakeReq({ headers: { 'content-type': 'application/json' }, body: '{bad' }));
      assert.equal(res.ok, false);
      assert.equal(res.status, 400);
    });

    it('returns 400 on broken multipart (with Content-Length present)', async () => {
      const res = await readWebhookRequest(
        fakeReq({ headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': '50' }, throwOnParseBody: true }),
      );
      assert.equal(res.ok, false);
      assert.equal(res.status, 400);
    });
  });

  describe('form-encoded → mapper end-to-end (ActiveCampaign shape)', () => {
    it('maps a parsed ActiveCampaign contact[...] form body', () => {
      const parsed = parseWebhookBody(
        'application/x-www-form-urlencoded',
        'type=subscribe&contact%5Bemail%5D=lead%40example.com&contact%5Bid%5D=22&t1o1_smart_link_id=c2c1b3f9-715c-44bf-a916-d3c5f2123456',
      );
      assert.ok(parsed.ok);
      const mapped = mapWebhookPayload('activecampaign', (parsed as any).payload);
      assert.ok(mapped, 'ActiveCampaign form payload should map');
      assert.equal(mapped.eventType, 'form_submit');
      assert.equal(mapped.email, 'lead@example.com');
      assert.equal(mapped.smartLinkId, 'c2c1b3f9-715c-44bf-a916-d3c5f2123456');
    });
  });
});
