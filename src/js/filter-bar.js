// FilterBar: MS.filterBar(el, opts) + [data-ms-filter-bar] + MS.filter utilities
import { getOperatorsForType, isUnaryOperator, filterItems, evaluateCondition, OPERATORS_BY_TYPE, serializeDbmrQuery, buildDbmrFilterAst, serializeDbmrQueryBody } from './filter-utils.js';
import { normalizeDiscovery } from './dbmr.js';

const doc = document;
const el = (tag, cls, text) => {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

let uid = 0;

export function filterBar(root, opts = {}) {
  if (root._msFilterBar) return root._msFilterBar;
  root.classList.add('ms-filter-bar');

  const cfgAttr = root.dataset.msConfig ? JSON.parse(root.dataset.msConfig) : {};
  const state = {
    fields: opts.fields || cfgAttr.fields || [],
    discovery: opts.discovery || cfgAttr.discovery || null,
    filters: [...(opts.filters || cfgAttr.filters || [])],
    conjunction: opts.conjunction || cfgAttr.conjunction || 'and',
    search: opts.search ?? cfgAttr.search ?? '',
    searchPlaceholder: opts.searchPlaceholder || cfgAttr.searchPlaceholder || 'Search...',
    showSearch: opts.showSearch ?? cfgAttr.showSearch ?? true,
    views: [...(opts.views || cfgAttr.views || [])],
    activeView: opts.activeView || cfgAttr.activeView || null,
    enableSavedViews: opts.enableSavedViews ?? cfgAttr.enableSavedViews ?? true,
    allowAddView: opts.allowAddView ?? cfgAttr.allowAddView ?? true,
    data: opts.data || null,
    debounceMs: opts.debounceMs ?? 300,
    onsearch: opts.onsearch,
    onfilter: opts.onfilter,
    onfiltersearch: opts.onfiltersearch,
    onsaveview: opts.onsaveview,
    ondeleteview: opts.ondeleteview,
  };

  const getFields = () => {
    const disc = normalizeDiscovery(state.discovery);
    if (!state.fields.length) return disc;
    if (!disc.length) return state.fields;
    const map = new Map(disc.map((d) => [d.key, d]));
    const merged = state.fields.map((f) => ({ ...(map.get(f.key) || {}), ...f }));
    disc.forEach((d) => { if (!state.fields.some((f) => f.key === d.key)) merged.push(d); });
    return merged;
  };

  let addMenuOpen = false;
  let editingId = null;
  let saveViewOpen = false;
  let searchTimer = null;

  const row = el('div', 'ms-fb-row');
  const chipsRow = el('div', 'ms-fb-chips');
  root.replaceChildren(row, chipsRow);

  const notify = () => {
    const filteredData = state.data
      ? filterItems(state.data, { filters: state.filters, conjunction: state.conjunction, search: state.search, fields: getFields() })
      : null;
    const detail = { filters: [...state.filters], conjunction: state.conjunction, search: state.search, filteredData };
    state.onfilter?.(detail);
    root.dispatchEvent(new CustomEvent('ms:filter', { detail, bubbles: true }));
  };

  const addFilter = (field) => {
    const ops = getOperatorsForType(field.type);
    const op = ops[0]?.key || 'contains';
    const rule = { id: 'f-' + ++uid, field: field.key, operator: op, value: isUnaryOperator(op, field.type) ? true : '' };
    state.filters.push(rule);
    addMenuOpen = false;
    editingId = rule.id;
    render();
    notify();
  };

  const removeFilter = (id) => {
    state.filters = state.filters.filter((f) => f.id !== id);
    if (editingId === id) editingId = null;
    render();
    notify();
  };

  function renderPopover(rule, field) {
    const pop = el('div', 'ms-fb-popover');
    pop.addEventListener('click', (e) => e.stopPropagation());
    const ops = getOperatorsForType(field.type);
    const opSel = el('select');
    ops.forEach((o) => opSel.add(new Option(o.label, o.key, false, o.key === rule.operator)));
    opSel.addEventListener('change', () => {
      rule.operator = opSel.value;
      if (isUnaryOperator(rule.operator, field.type)) rule.value = true;
      else if (rule.value === true) rule.value = '';
      render();
      notify();
    });
    pop.append(opSel);

    if (!isUnaryOperator(rule.operator, field.type)) {
      const multi = ['in', 'not_in', 'any', 'all'].includes(rule.operator);
      if ((field.type === 'select' || field.type === 'tags') && Array.isArray(field.options) && field.options.length) {
        if (multi) {
          const list = el('div', 'ms-fb-options-list');
          const cur = Array.isArray(rule.value) ? rule.value.map(String) : (rule.value ? [String(rule.value)] : []);
          field.options.forEach((opt) => {
            const val = typeof opt === 'object' ? opt.value : opt;
            const lbl = typeof opt === 'object' ? opt.label : opt;
            const label = el('label');
            const cb = el('input');
            cb.type = 'checkbox';
            cb.checked = cur.includes(String(val));
            cb.addEventListener('change', () => {
              const set = new Set(Array.isArray(rule.value) ? rule.value.map(String) : []);
              cb.checked ? set.add(String(val)) : set.delete(String(val));
              rule.value = [...set];
              renderChips();
              notify();
            });
            label.append(cb, String(lbl));
            list.append(label);
          });
          pop.append(list);
        } else {
          const valSel = el('select');
          valSel.add(new Option('Select...', ''));
          field.options.forEach((opt) => {
            const val = typeof opt === 'object' ? opt.value : opt;
            const lbl = typeof opt === 'object' ? opt.label : opt;
            valSel.add(new Option(String(lbl), String(val), false, String(rule.value) === String(val)));
          });
          valSel.addEventListener('change', () => { rule.value = valSel.value; renderChips(); notify(); });
          pop.append(valSel);
        }
      } else {
        const inp = el('input');
        inp.type = field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text';
        inp.value = rule.value ?? '';
        inp.placeholder = 'Value...';
        inp.addEventListener('input', () => {
          rule.value = field.type === 'number' && inp.value !== '' ? Number(inp.value) : inp.value;
          renderChips();
          notify();
        });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { editingId = null; render(); } });
        pop.append(inp);
        queueMicrotask(() => inp.focus());
      }
    }

    const doneBtn = el('button', 'sm', 'Done');
    doneBtn.type = 'button';
    doneBtn.addEventListener('click', () => { editingId = null; render(); });
    pop.append(doneBtn);
    return pop;
  }

  function renderChips() {
    chipsRow.replaceChildren();
    const fields = getFields();
    const fMap = new Map(fields.map((f) => [f.key, f]));

    state.filters.forEach((rule, idx) => {
      if (idx > 0) {
        const conj = el('button', 'sm outline ms-fb-conj', state.conjunction.toUpperCase());
        conj.type = 'button';
        conj.title = 'Toggle AND / OR';
        conj.addEventListener('click', () => {
          state.conjunction = state.conjunction === 'and' ? 'or' : 'and';
          renderChips();
          notify();
        });
        chipsRow.append(conj);
      }

      const field = fMap.get(rule.field) || { key: rule.field, label: rule.field, type: 'text' };
      const opObj = getOperatorsForType(field.type).find((o) => o.key === rule.operator);
      const chip = el('div', 'ms-fb-chip');
      const btn = el('button', 'ms-fb-chip-btn');
      btn.type = 'button';
      btn.append(el('span', 'ms-fb-chip-field', field.label));
      btn.append(el('span', 'ms-fb-chip-op', opObj?.label || rule.operator));
      if (!isUnaryOperator(rule.operator, field.type)) {
        const valText = Array.isArray(rule.value) ? rule.value.join(', ') : String(rule.value || '...');
        btn.append(el('span', 'ms-fb-chip-val', valText));
      }
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        editingId = editingId === rule.id ? null : rule.id;
        addMenuOpen = false;
        saveViewOpen = false;
        renderChips();
      });

      const rm = el('button', 'ms-fb-chip-rm', '×');
      rm.type = 'button';
      rm.setAttribute('aria-label', `Remove ${field.label} filter`);
      rm.addEventListener('click', (e) => { e.stopPropagation(); removeFilter(rule.id); });

      chip.append(btn, rm);
      if (editingId === rule.id) chip.append(renderPopover(rule, field));
      chipsRow.append(chip);
    });
  }

  function render() {
    row.replaceChildren();
    const fields = getFields();

    if (state.showSearch) {
      const sWrap = el('div', 'ms-fb-search');
      const sInp = el('input');
      sInp.type = 'search';
      sInp.placeholder = state.searchPlaceholder;
      sInp.value = state.search;
      sInp.setAttribute('aria-label', state.searchPlaceholder);
      sInp.addEventListener('input', () => {
        const v = sInp.value;
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          state.search = v;
          state.onsearch?.(v);
          root.dispatchEvent(new CustomEvent('ms:search', { detail: { search: v }, bubbles: true }));
          notify();
        }, state.debounceMs);
      });
      sWrap.append(sInp);
      if (state.search) {
        const clr = el('button', 'sm ghost icon ms-fb-search-clear', '×');
        clr.type = 'button';
        clr.setAttribute('aria-label', 'Clear search');
        clr.addEventListener('click', () => {
          clearTimeout(searchTimer);
          state.search = '';
          sInp.value = '';
          state.onsearch?.('');
          notify();
        });
        sWrap.append(clr);
      }
      row.append(sWrap);
    }

    if (fields.length) {
      const anchor = el('div', 'ms-fb-anchor');
      const addBtn = el('button', 'sm outline', '+ Filter');
      addBtn.type = 'button';
      addBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        addMenuOpen = !addMenuOpen;
        editingId = null;
        saveViewOpen = false;
        render();
      });
      anchor.append(addBtn);

      if (addMenuOpen) {
        const menu = el('div', 'ms-fb-menu');
        menu.addEventListener('click', (e) => e.stopPropagation());
        fields.forEach((f) => {
          const b = el('button', 'sm ghost', f.label || f.key);
          b.type = 'button';
          b.addEventListener('click', () => addFilter(f));
          menu.append(b);
        });
        anchor.append(menu);
      }
      row.append(anchor);
    }

    if (state.filters.length > 0) {
      const clrAll = el('button', 'sm ghost', 'Clear');
      clrAll.type = 'button';
      clrAll.addEventListener('click', () => { state.filters = []; editingId = null; render(); notify(); });
      row.append(clrAll);
    }

    if (state.enableSavedViews && (state.views.length || state.allowAddView)) {
      const vWrap = el('div', 'ms-fb-views');
      if (state.views.length) {
        const vSel = el('select');
        vSel.setAttribute('aria-label', 'Saved views');
        vSel.add(new Option('All items', ''));
        state.views.forEach((v) => vSel.add(new Option(v.name, v.id, false, v.id === state.activeView)));
        vSel.addEventListener('change', () => {
          const found = state.views.find((v) => v.id === vSel.value);
          state.activeView = vSel.value || null;
          if (found) {
            state.filters = (found.filters || []).map((f) => ({ ...f, id: f.id || 'f-' + ++uid }));
            state.conjunction = found.conjunction || 'and';
            state.search = found.search ?? '';
          } else {
            state.filters = [];
          }
          render();
          notify();
        });
        vWrap.append(vSel);
      }
      if (state.allowAddView) {
        const anchor = el('div', 'ms-fb-anchor');
        const saveBtn = el('button', 'sm outline', 'Save view');
        saveBtn.type = 'button';
        saveBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          saveViewOpen = !saveViewOpen;
          addMenuOpen = false;
          editingId = null;
          render();
        });
        anchor.append(saveBtn);
        if (saveViewOpen) {
          const pop = el('div', 'ms-fb-popover');
          pop.style.left = 'auto';
          pop.style.right = '0';
          pop.addEventListener('click', (e) => e.stopPropagation());
          const inp = el('input');
          inp.type = 'text';
          inp.placeholder = 'View name...';
          const confirm = el('button', 'sm', 'Save');
          confirm.type = 'button';
          confirm.addEventListener('click', () => {
            const name = inp.value.trim();
            if (!name) return;
            const view = { id: 'v-' + ++uid, name, filters: state.filters.map((f) => ({ ...f })), conjunction: state.conjunction, search: state.search };
            state.views.push(view);
            state.activeView = view.id;
            saveViewOpen = false;
            state.onsaveview?.(view);
            render();
          });
          pop.append(inp, confirm);
          anchor.append(pop);
        }
        vWrap.append(anchor);
      }
      row.append(vWrap);
    }

    renderChips();
  }

  const outside = (e) => {
    if (!root.isConnected) return doc.removeEventListener('click', outside);
    if (!root.contains(e.target) && (addMenuOpen || editingId || saveViewOpen)) {
      addMenuOpen = false;
      editingId = null;
      saveViewOpen = false;
      render();
    }
  };
  doc.addEventListener('click', outside);
  render();

  return (root._msFilterBar = {
    getState: () => ({ filters: [...state.filters], conjunction: state.conjunction, search: state.search, activeView: state.activeView }),
    setFilters: (filters) => { state.filters = [...filters]; render(); notify(); },
    setData: (data) => { state.data = data; notify(); },
    setFields: (fields) => { state.fields = fields; render(); },
    filter: (items) => filterItems(items, { filters: state.filters, conjunction: state.conjunction, search: state.search, fields: getFields() }),
    render,
  });
}

export function init(MS) {
  MS.filter = { OPERATORS_BY_TYPE, getOperatorsForType, isUnaryOperator, evaluateCondition, filterItems, serializeDbmrQuery, buildDbmrFilterAst, serializeDbmrQueryBody };
  MS.filterBar = (s, opts) => {
    const e = typeof s === 'string' ? doc.querySelector(s) : s;
    return e && filterBar(e, opts);
  };
  const scan = (n) => {
    if (n.nodeType !== 1) return;
    n.matches('[data-ms-filter-bar], [data-ms-filterbar]') && filterBar(n);
    n.querySelectorAll('[data-ms-filter-bar], [data-ms-filterbar]').forEach((el) => filterBar(el));
  };
  scan(doc.body);
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(scan))).observe(doc.body, { childList: true, subtree: true });
}
