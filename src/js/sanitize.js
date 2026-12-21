// Zero-dependency HTML sanitizer for rich text (TextEditor / Quill) output.
const ALLOWED_TAGS = new Set([
  'a', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'div', 'dl', 'dt',
  'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr',
  'i', 'img', 'li', 'mark', 'ol', 'p', 'pre', 's', 'small', 'span',
  'strong', 'sub', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead',
  'tr', 'u', 'ul',
]);

const DROP_TAGS = new Set([
  'script', 'style', 'iframe', 'object', 'embed', 'svg', 'math',
  'template', 'noscript', 'form', 'input', 'textarea', 'select', 'button',
]);

const ALLOWED_ATTRS = {
  '*': new Set(['class', 'title', 'dir', 'lang']),
  a: new Set(['href', 'target', 'rel']),
  img: new Set(['src', 'alt', 'width', 'height', 'loading']),
  td: new Set(['colspan', 'rowspan', 'scope']),
  th: new Set(['colspan', 'rowspan', 'scope']),
  ol: new Set(['start', 'type']),
};

const SAFE_URL = /^(?:https?:|mailto:|tel:|\/|\.\/|\.\.\/|#)/i;
const SAFE_DATA_IMAGE = /^data:image\/(?:png|jpe?g|gif|webp);base64,/i;

function isSafeUrl(val, attr) {
  const s = String(val || '').replace(/[\u0000-\u0020]+/g, '');
  if (!s) return false;
  if (attr === 'src' && SAFE_DATA_IMAGE.test(s)) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s)) return SAFE_URL.test(s);
  return true; // relative path without scheme
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[c]);
}

function cleanNode(node) {
  const children = Array.from(node.childNodes || []);
  for (const child of children) {
    if (child.nodeType === 8) {
      // Strip HTML comments
      child.remove();
      continue;
    }
    if (child.nodeType !== 1) continue;
    const tag = child.tagName.toLowerCase();
    if (DROP_TAGS.has(tag)) {
      child.remove();
      continue;
    }
    cleanNode(child);
    if (!ALLOWED_TAGS.has(tag)) {
      while (child.firstChild) child.parentNode.insertBefore(child.firstChild, child);
      child.remove();
      continue;
    }
    const tagAttrs = ALLOWED_ATTRS[tag];
    for (const attr of Array.from(child.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith('on') || (!ALLOWED_ATTRS['*'].has(name) && !(tagAttrs && tagAttrs.has(name)))) {
        child.removeAttribute(attr.name);
        continue;
      }
      if ((name === 'href' || name === 'src') && !isSafeUrl(attr.value, name)) {
        child.removeAttribute(attr.name);
      }
    }
    if (tag === 'a' && child.getAttribute('target') === '_blank') {
      child.setAttribute('rel', 'noopener noreferrer');
    }
  }
}

export function sanitizeHtml(html) {
  if (html == null || html === '') return '';
  const input = String(html);
  if (typeof DOMParser === 'undefined') return escapeHtml(input);
  const parsed = new DOMParser().parseFromString(input, 'text/html');
  cleanNode(parsed.body);
  return parsed.body.innerHTML;
}
