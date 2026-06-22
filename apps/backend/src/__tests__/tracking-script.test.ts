import assert from 'node:assert/strict';
import vm from 'node:vm';
import test from 'node:test';
import { getTrackingScriptCode } from '../services/tracking-script.js';

class FakeElement {
  tagName: string;
  attributes = new Map<string, string>();
  children: FakeElement[] = [];
  value = '';
  type = '';
  name = '';
  __t1o1_watched?: boolean;
  __t1o1_submit_watched?: boolean;

  constructor(tagName: string, attrs: Record<string, string> = {}) {
    this.tagName = tagName.toUpperCase();
    Object.entries(attrs).forEach(([k, v]) => this.attributes.set(k, v));
    if (attrs.value) this.value = attrs.value;
    if (attrs.type) this.type = attrs.type;
    if (attrs.name) this.name = attrs.name;
  }

  getAttribute(name: string) {
    if (name === 'name' && this.name) return this.name;
    if (name === 'type' && this.type) return this.type;
    return this.attributes.get(name) ?? null;
  }

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
    if (name === 'value') this.value = value;
    if (name === 'type') this.type = value;
    if (name === 'name') this.name = value;
  }

  appendChild(el: FakeElement) {
    this.children.push(el);
    return el;
  }

  addEventListener() {}

  querySelector(selector: string) {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  querySelectorAll(selector: string) {
    return queryAll(this.children, selector);
  }
}

function walk(nodes: FakeElement[], out: FakeElement[] = []) {
  for (const node of nodes) {
    out.push(node);
    walk(node.children, out);
  }
  return out;
}

function attrSelectorMatch(el: FakeElement, selector: string) {
  const tag = selector.match(/^([a-z]+)/i)?.[1]?.toUpperCase();
  if (tag && el.tagName !== tag) return false;
  const attr = selector.match(/\[([a-z0-9_-]+)(?:=(["'])(.*?)\2)?\]/i);
  if (!attr) return tag ? el.tagName === tag : false;
  const actual = el.getAttribute(attr[1]);
  if (actual == null) return false;
  if (attr[3] == null) return true;
  return actual === attr[3];
}

function matches(el: FakeElement, selector: string) {
  selector = selector.trim();
  if (selector === 'form') return el.tagName === 'FORM';
  if (selector === 'a[href]') return el.tagName === 'A' && el.getAttribute('href') != null;
  if (selector === 'iframe[src]') return el.tagName === 'IFRAME' && el.getAttribute('src') != null;
  if (selector === 'script[src]') return el.tagName === 'SCRIPT' && el.getAttribute('src') != null;
  if (selector === 'iframe[srcdoc]') return el.tagName === 'IFRAME' && el.getAttribute('srcdoc') != null;
  if (selector === '[data-url]' || selector === '[data-src]') return attrSelectorMatch(el, selector);
  if (selector.startsWith('input[')) return attrSelectorMatch(el, selector);
  return false;
}

function queryAll(nodes: FakeElement[], selector: string) {
  const parts = selector.split(',').map((s) => s.trim()).filter(Boolean);
  return walk(nodes).filter((el) => parts.some((part) => matches(el, part)));
}

test('tracking script stamps Typeform/Tally/Calendly/Stripe-style destinations', async () => {
  const form = new FakeElement('form');
  const typeform = new FakeElement('a', { href: 'https://creator.typeform.com/to/abc' });
  const tally = new FakeElement('iframe', { src: 'https://tally.so/embed/form123' });
  const calendly = new FakeElement('div', { 'data-url': 'https://calendly.com/acme/demo' });
  const stripe = new FakeElement('a', { href: 'https://checkout.stripe.com/c/pay/cs_test' });
  const srcdoc = new FakeElement('iframe', {
    srcdoc: '<a href="https://meetings.hubspot.com/acme/demo">book</a>',
  });
  const nodes = [form, typeform, tally, calendly, stripe, srcdoc];

  const document = {
    currentScript: { src: 'https://track.example/api/js/latest.js?w=acme' },
    title: 'Offer page',
    referrer: 'https://youtube.com/watch?v=abc',
    body: new FakeElement('body'),
    documentElement: {},
    cookie: '',
    readyState: 'complete',
    createElement: (tag: string) => new FakeElement(tag),
    addEventListener() {},
    querySelectorAll: (selector: string) => queryAll(nodes, selector),
  };

  const context = {
    window: {
      location: {
        href: 'https://creator.example/offer?t1o1_smart_link_id=11111111-1111-4111-8111-111111111111&t1o1_content_id=22222222-2222-4222-8222-222222222222&t1o1_visitor_id=33333333-3333-4333-8333-333333333333',
        search: '?t1o1_smart_link_id=11111111-1111-4111-8111-111111111111&t1o1_content_id=22222222-2222-4222-8222-222222222222&t1o1_visitor_id=33333333-3333-4333-8333-333333333333',
        protocol: 'https:',
      },
      addEventListener() {},
      MutationObserver: undefined,
      requestAnimationFrame: (cb: () => void) => cb(),
      pageYOffset: 0,
      innerHeight: 900,
      t1o1: undefined,
    },
    document,
    navigator: {},
    localStorage: new MapStorage(),
    sessionStorage: new MapStorage(),
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
    URL,
    URLSearchParams,
    Event,
    setTimeout,
    setInterval: () => 0,
    HTMLAnchorElement: function HTMLAnchorElement() {},
    HTMLIFrameElement: function HTMLIFrameElement() {},
    HTMLScriptElement: function HTMLScriptElement() {},
  };
  (context.window as any).document = document;
  (context as any).location = context.window.location;
  (context as any).screen = { width: 1440, height: 900 };

  vm.createContext(context);
  vm.runInContext(getTrackingScriptCode('https://track.example'), context);
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.equal(new URL(typeform.getAttribute('href')!).searchParams.get('t1o1_smart_link_id'), '11111111-1111-4111-8111-111111111111');
  assert.equal(new URL(tally.getAttribute('src')!).searchParams.get('t1o1_visitor_id'), '33333333-3333-4333-8333-333333333333');
  assert.equal(new URL(calendly.getAttribute('data-url')!).searchParams.get('utm_term'), '11111111-1111-4111-8111-111111111111');
  assert.equal(new URL(stripe.getAttribute('href')!).searchParams.get('client_reference_id'), '11111111-1111-4111-8111-111111111111');
  assert.match(srcdoc.getAttribute('srcdoc')!, /t1o1_smart_link_id=11111111-1111-4111-8111-111111111111/);

  const hiddenNames = form.children.map((child) => child.getAttribute('name'));
  assert.ok(hiddenNames.includes('t1o1_smart_link_id'));
  assert.ok(hiddenNames.includes('t1o1_visitor_id'));
  assert.ok(hiddenNames.includes('t1o1_content_id'));
});

class MapStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, String(value)); }
  removeItem(key: string) { this.values.delete(key); }
}
