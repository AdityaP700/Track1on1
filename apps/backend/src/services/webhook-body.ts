/**
 * Content-type-aware webhook body parsing.
 *
 * Providers don't all send JSON: ActiveCampaign and several CRMs POST
 * `application/x-www-form-urlencoded` with bracket-notation keys
 * (`contact[email]=...`), and some integrations use `multipart/form-data`.
 * The previous handler did `JSON.parse(rawBody)` unconditionally and 400'd on
 * all of those at the HTTP layer before mapping ever ran.
 *
 * Security note: the raw body string is preserved separately and is what
 * signature verification runs against. Parsing never feeds the verifier.
 */

// 1 MB. Conversion webhooks are small; anything larger is almost certainly abuse.
export const MAX_WEBHOOK_BYTES = 1_000_000;

export type ContentKind = 'json' | 'urlencoded' | 'multipart' | 'unknown';

export function classifyContentType(contentType: string | undefined): ContentKind {
  const ct = (contentType ?? '').toLowerCase();
  if (ct.includes('application/json') || ct.includes('+json')) return 'json';
  if (ct.includes('application/x-www-form-urlencoded')) return 'urlencoded';
  if (ct.includes('multipart/form-data')) return 'multipart';
  return 'unknown';
}

/**
 * Expand form keys with bracket notation into a nested object/array.
 *   contact[email]=a       -> { contact: { email: 'a' } }
 *   items[0][id]=x         -> { items: [ { id: 'x' } ] }
 *   tags[]=a & tags[]=b    -> { tags: ['a','b'] }
 */
export function expandFormKeys(entries: Iterable<[string, string]>): Record<string, any> {
  const root: Record<string, any> = {};
  for (const [rawKey, value] of entries) {
    assignPath(root, parseKeyPath(rawKey), value);
  }
  return root;
}

function parseKeyPath(key: string): Array<string | number | null> {
  const head = key.match(/^[^[\]]+/)?.[0] ?? key;
  const segments: Array<string | number | null> = [head];
  const rest = key.slice(head.length);
  const re = /\[([^[\]]*)\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(rest))) {
    const seg = m[1];
    if (seg === '') segments.push(null); // [] = push to array
    else segments.push(/^\d+$/.test(seg) ? Number(seg) : seg);
  }
  return segments;
}

function assignPath(root: Record<string, any>, path: Array<string | number | null>, value: string) {
  let cur: any = root;
  for (let i = 0; i < path.length; i++) {
    const key = path[i];
    const last = i === path.length - 1;
    const resolvedKey = key === null ? (Array.isArray(cur) ? cur.length : 0) : key;
    if (last) {
      cur[resolvedKey] = value;
    } else {
      const nextKey = path[i + 1];
      if (cur[resolvedKey] == null) cur[resolvedKey] = typeof nextKey === 'number' || nextKey === null ? [] : {};
      cur = cur[resolvedKey];
    }
  }
}

export type ParsedWebhookBody = { ok: true; payload: unknown } | { ok: false; error: string };

/** Pure parse for json / urlencoded / lenient-unknown. Multipart is handled at the request layer. */
export function parseWebhookBody(contentType: string | undefined, rawBody: string): ParsedWebhookBody {
  const kind = classifyContentType(contentType);
  const trimmed = (rawBody ?? '').trim();

  if (kind === 'urlencoded') {
    try {
      return { ok: true, payload: expandFormKeys(new URLSearchParams(rawBody)) };
    } catch {
      return { ok: false, error: 'Invalid form-encoded payload' };
    }
  }

  if (kind === 'json') {
    if (!trimmed) return { ok: false, error: 'Empty JSON body' };
    try {
      return { ok: true, payload: JSON.parse(rawBody) };
    } catch {
      return { ok: false, error: 'Invalid JSON payload' };
    }
  }

  if (kind === 'multipart') {
    return { ok: false, error: 'multipart/form-data must be parsed at the request layer' };
  }

  // Unknown / missing content-type: be lenient (many providers mislabel it).
  // Parsing is safe — signature still verifies against the raw bytes.
  if (!trimmed) return { ok: false, error: 'Empty body' };
  try {
    return { ok: true, payload: JSON.parse(rawBody) };
  } catch {
    /* fall through */
  }
  if (rawBody.includes('=')) {
    try {
      return { ok: true, payload: expandFormKeys(new URLSearchParams(rawBody)) };
    } catch {
      /* fall through */
    }
  }
  return { ok: false, error: 'Unsupported or unparseable content type' };
}

export interface WebhookRequestLike {
  header(name: string): string | undefined;
  text(): Promise<string>;
  parseBody(): Promise<Record<string, unknown>>;
}

export interface ReadWebhookResult {
  ok: boolean;
  status?: number;
  error?: string;
  payload?: unknown;
  rawBody?: string; // canonical signed bytes; undefined for multipart
  signable: boolean; // true only when rawBody is the exact body the provider signed
  contentKind: ContentKind;
}

/**
 * Read + parse an incoming webhook from a Hono-like request. Enforces the size
 * limit, picks the right parser by content-type, and flags whether the body is
 * signature-verifiable (multipart is not, since we have no canonical raw bytes).
 */
export async function readWebhookRequest(req: WebhookRequestLike): Promise<ReadWebhookResult> {
  const contentType = req.header('content-type');
  const kind = classifyContentType(contentType);

  const clHeader = req.header('content-length');
  const declaredLen = clHeader != null && clHeader !== '' ? Number(clHeader) : NaN;
  if (Number.isFinite(declaredLen) && declaredLen > MAX_WEBHOOK_BYTES) {
    return { ok: false, status: 413, error: `Payload exceeds ${MAX_WEBHOOK_BYTES} bytes`, signable: false, contentKind: kind };
  }

  if (kind === 'multipart') {
    // parseBody() buffers the whole body and does NOT honor our size cap, so a
    // missing Content-Length would let an attacker stream an unbounded body.
    // Require a declared length within the limit before we agree to buffer it.
    if (!Number.isFinite(declaredLen)) {
      return { ok: false, status: 411, error: 'Content-Length required for multipart/form-data', signable: false, contentKind: kind };
    }
    let form: Record<string, unknown>;
    try {
      form = await req.parseBody();
    } catch {
      return { ok: false, status: 400, error: 'Invalid multipart/form-data body', signable: false, contentKind: kind };
    }
    const entries: Array<[string, string]> = [];
    for (const [k, v] of Object.entries(form)) {
      if (typeof v === 'string') entries.push([k, v]);
      else if (v && typeof v === 'object' && 'name' in (v as Record<string, unknown>)) {
        entries.push([k, String((v as Record<string, unknown>).name ?? '')]);
      }
    }
    return { ok: true, payload: expandFormKeys(entries), signable: false, contentKind: kind };
  }

  const rawBody = await req.text();
  if (rawBody.length > MAX_WEBHOOK_BYTES) {
    return { ok: false, status: 413, error: `Payload exceeds ${MAX_WEBHOOK_BYTES} bytes`, signable: false, contentKind: kind };
  }

  const parsed = parseWebhookBody(contentType, rawBody);
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.error, signable: false, contentKind: kind, rawBody };
  }
  return { ok: true, payload: parsed.payload, rawBody, signable: true, contentKind: kind };
}
