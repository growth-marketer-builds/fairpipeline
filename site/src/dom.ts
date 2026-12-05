// Small DOM helpers. Text from people, files or the AI is only ever set with textContent, never as HTML.

export type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Record<string, string | boolean | number | ((e: Event) => void)> = {},
  ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false) el.setAttribute(k, String(v));
  }
  for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export const SVGNS = 'http://www.w3.org/2000/svg';

export function s<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, ...children: (SVGElement | string)[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  for (const c of children) el.append(c);
  return el;
}

export function icon(paths: string[], cls = 'icon'): SVGSVGElement {
  const svg = s('svg', { class: cls, viewBox: '0 0 24 24', 'aria-hidden': 'true' });
  for (const d of paths) svg.append(s('path', { d }));
  return svg;
}

export const TICK = ['M5 12.5l4.5 4.5L19 7.5'];

/** Puts a file in the visitor's downloads. Nothing is sent anywhere. */
export function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Reads storage safely: private windows and blocked storage just fall back. */
export function stored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`fairpipeline:${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function store(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(`fairpipeline:${key}`);
    else localStorage.setItem(`fairpipeline:${key}`, JSON.stringify(value));
  } catch {
    /* storage blocked: the setting lasts for this visit only */
  }
}

/** Lets the page paint between heavy steps. */
export const tick = () => new Promise<void>((r) => setTimeout(r, 0));
