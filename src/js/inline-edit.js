// InlineEdit: [data-ms-inline-edit] or MS.inlineEdit(el, opts) -> click-to-edit text/multiline
const doc = document;

export function inlineEdit(el, opts = {}) {
  if (el._msInlineEdit) return el._msInlineEdit;
  el.classList.add('ms-inline-edit');
  const multiline = opts.multiline ?? (el.hasAttribute('data-ms-multiline') || el.classList.contains('multiline'));
  if (multiline) el.classList.add('multiline');
  const rows = +(opts.rows ?? el.dataset.msRows ?? 3);
  if (multiline && rows > 0) el.style.setProperty('--ms-inline-rows', String(rows));
  const maxlength = opts.maxlength ?? (el.hasAttribute('maxlength') ? +el.getAttribute('maxlength') : null);
  const label = opts.label ?? el.getAttribute('aria-label') ?? el.dataset.msLabel ?? 'text';
  const placeholder = opts.placeholder ?? el.dataset.placeholder ?? '';
  let value = opts.value ?? el.dataset.value ?? el.textContent.trim();
  let disabled = opts.disabled ?? el.hasAttribute('data-disabled');

  const trigger = doc.createElement('span');
  trigger.className = 'ms-inline-edit-trigger';
  trigger.setAttribute('role', 'button');
  trigger.setAttribute('tabindex', disabled ? '-1' : '0');
  if (placeholder) trigger.dataset.placeholder = placeholder;

  const syncTrigger = () => {
    trigger.textContent = value;
    trigger.classList.toggle('empty', !value);
    trigger.setAttribute('aria-disabled', disabled ? 'true' : 'false');
    trigger.setAttribute('tabindex', disabled ? '-1' : '0');
    trigger.setAttribute('aria-label', value ? `Edit ${label}: ${value}` : `Edit ${label}`);
    el.toggleAttribute('data-disabled', disabled);
    el.dataset.value = value;
  };

  el.replaceChildren(trigger);
  syncTrigger();

  let editor = null;
  let initial = value;

  const finish = (commit) => {
    if (!editor) return;
    const next = editor.value;
    const ed = editor;
    editor = null;
    ed.remove();
    el.classList.remove('editing');
    if (commit && !disabled && next !== initial) {
      const prev = value;
      value = next;
      syncTrigger();
      opts.onUpdate?.(value, prev);
      el.dispatchEvent(new CustomEvent('ms:inline-edit', { detail: { value, previousValue: prev }, bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      syncTrigger();
    }
  };

  const begin = () => {
    if (disabled || editor) return;
    initial = value;
    el.classList.add('editing');
    editor = doc.createElement(multiline ? 'textarea' : 'input');
    if (!multiline) editor.type = 'text';
    editor.className = 'ms-inline-edit-control';
    editor.value = value;
    editor.setAttribute('aria-label', label);
    if (multiline) editor.rows = rows;
    if (maxlength != null && maxlength > 0) editor.maxLength = maxlength;

    editor.addEventListener('blur', () => finish(true));
    editor.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      const leave = e.key === 'Enter' && (!multiline || e.ctrlKey || e.metaKey);
      if (e.key !== 'Escape' && !leave) return;
      e.preventDefault();
      e.stopPropagation();
      finish(leave);
      trigger.focus({ preventScroll: true });
    });

    el.append(editor);
    editor.focus({ preventScroll: true });
    if (multiline) editor.setSelectionRange(editor.value.length, editor.value.length);
    else editor.select();
  };

  trigger.addEventListener('click', begin);
  trigger.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      begin();
    }
  });

  return (el._msInlineEdit = {
    get value() { return value; },
    set value(v) { value = String(v ?? ''); syncTrigger(); },
    setDisabled(v) { disabled = !!v; if (disabled && editor) finish(false); syncTrigger(); },
    edit: begin,
  });
}

export function init(MS) {
  MS.inlineEdit = (s, opts) => {
    const e = typeof s === 'string' ? doc.querySelector(s) : s;
    return e && inlineEdit(e, opts);
  };
  const scan = (n) => {
    if (n.nodeType !== 1) return;
    n.matches('[data-ms-inline-edit]') && inlineEdit(n);
    n.querySelectorAll('[data-ms-inline-edit]').forEach((el) => inlineEdit(el));
  };
  scan(doc.body);
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(scan))).observe(doc.body, { childList: true, subtree: true });
}
