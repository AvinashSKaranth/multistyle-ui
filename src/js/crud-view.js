// CrudView: MS.crud(el, opts) + [data-ms-crud] + MS.dbmr utilities
import { filterBar } from './filter-bar.js';
import { filterItems } from './filter-utils.js';
import { normalizeDiscovery, mapOptionsToCrudProps, createDbmrClient } from './dbmr.js';
import { inlineEdit } from './inline-edit.js';

const doc = document;
const el = (tag, cls, text) => {
  const n = doc.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};

export function crudView(root, opts = {}) {
  if (root._msCrud) return root._msCrud;
  root.classList.add('ms-crud');

  const cfgAttr = root.dataset.msConfig ? JSON.parse(root.dataset.msConfig) : {};
  const state = {
    title: opts.title ?? cfgAttr.title ?? 'Items',
    subtitle: opts.subtitle ?? cfgAttr.subtitle ?? '',
    items: [...(opts.items || opts.data || cfgAttr.items || [])],
    columns: opts.columns || cfgAttr.columns || [],
    hideIdColumns: opts.hideIdColumns ?? cfgAttr.hideIdColumns ?? true,
    idField: opts.idField || cfgAttr.idField || 'id',
    primaryKey: opts.primaryKey || cfgAttr.primaryKey || '',
    titleAction: opts.titleAction || cfgAttr.titleAction || 'edit',
    discovery: opts.discovery || cfgAttr.discovery || null,
    filters: [...(opts.filters || [])],
    search: opts.search ?? '',
    conjunction: opts.conjunction || 'and',
    showHeader: opts.showHeader ?? true,
    showCountBadge: opts.showCountBadge ?? true,
    showFilterBar: opts.showFilterBar ?? true,
    showSearch: opts.showSearch ?? true,
    selectable: opts.selectable ?? true,
    selected: new Set(),
    pagination: opts.pagination ?? true,
    perPage: opts.perPage ?? 10,
    perPageOptions: opts.perPageOptions || [5, 10, 25, 50],
    currentPage: opts.currentPage ?? 1,
    totalCount: opts.totalCount ?? null,
    sortKey: opts.sortKey || '',
    sortDirection: opts.sortDirection || 'asc',
    detailMode: opts.detailMode || cfgAttr.detailMode || 'drawer', // page | drawer | modal
    mode: 'list', // list | view | edit
    activeItem: null,
    isNew: false,
    allowCreate: opts.allowCreate ?? true,
    createLabel: opts.createLabel ?? '+ New Item',
    allowView: opts.allowView ?? true,
    allowEdit: opts.allowEdit ?? true,
    allowDelete: opts.allowDelete ?? true,
    allowExport: opts.allowExport ?? true,
    serverSide: opts.serverSide ?? false,
    onvalidate: opts.onvalidate,
    onsave: opts.onsave,
    onreload: opts.onreload,
    ondelete: opts.ondelete,
    onbulkdelete: opts.onbulkdelete,
    onexport: opts.onexport,
    onquery: opts.onquery,
    actions: opts.actions || null,
  };

  let openMenuId = null;
  let dialogEl = null;
  let fbHost = null;
  let fbInstance = null;
  let conflictState = null; // { draft, initial, message }
  let formError = '';

  const resolveOptions = (col) => (typeof col?.options === 'function' ? col.options() : col?.options);

  const formatCellValue = (item, col) => {
    const val = item?.[col.key];
    if (col.render) return col.render(val, item);
    if (val === null || val === undefined || val === '') return '—';
    if (col.relationLabel !== undefined && col.relationLabel !== null) {
      if (typeof col.relationLabel === 'function') {
        const lbl = col.relationLabel(val, item);
        if (lbl !== null && lbl !== undefined && lbl !== '') return lbl;
      } else if (typeof col.relationLabel === 'string') {
        const lbl = item?.[col.relationLabel];
        if (lbl !== null && lbl !== undefined && lbl !== '') return lbl;
      } else if (col.relationLabel instanceof Map) {
        if (col.relationLabel.has(val)) return col.relationLabel.get(val);
        if (col.relationLabel.has(String(val))) return col.relationLabel.get(String(val));
      } else if (typeof col.relationLabel === 'object') {
        const lbl = col.relationLabel[val] ?? col.relationLabel[String(val)];
        if (lbl !== null && lbl !== undefined && lbl !== '') return lbl;
      }
    }
    const colOpts = resolveOptions(col);
    if (Array.isArray(colOpts) && colOpts.length > 0) {
      const match =
        colOpts.find((o) => typeof o === 'object' && o !== null && o.value === val) ??
        colOpts.find((o) => typeof o === 'object' && o !== null && String(o.value) === String(val));
      if (match) return match.label ?? match.value;
    }
    return Array.isArray(val) ? val.join(', ') : String(val);
  };

  const getColumns = () => {
    if (state.columns.length) return state.columns;
    const disc = normalizeDiscovery(state.discovery);
    if (disc.length) return disc;
    if (state.items.length) {
      return Object.keys(state.items[0])
        .filter((k) => k !== '__etag' && (!state.hideIdColumns || !k.endsWith('_id')))
        .map((k) => ({ key: k, label: k, sortable: true, filterable: true }));
    }
    return [];
  };

  const getFilterFields = () => getColumns().filter((c) => c.filterable !== false).map((c) => ({
    key: c.key, label: c.label || c.key, type: c.type || 'text', options: resolveOptions(c),
  }));

  const getProcessed = () => {
    if (state.serverSide) return state.items;
    let list = filterItems(state.items, {
      filters: state.filters, conjunction: state.conjunction, search: state.search, fields: getFilterFields(),
    });
    if (state.sortKey) {
      const dir = state.sortDirection === 'desc' ? -1 : 1;
      list = [...list].sort((a, b) => {
        const av = a[state.sortKey], bv = b[state.sortKey];
        if (av == null && bv == null) return 0;
        if (av == null) return 1;
        if (bv == null) return -1;
        return typeof av === 'number' && typeof bv === 'number'
          ? (av - bv) * dir
          : String(av).localeCompare(String(bv)) * dir;
      });
    }
    return list;
  };

  const exportCsv = (rows) => {
    if (state.onexport) return state.onexport(rows);
    const cols = getColumns();
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [cols.map((c) => esc(c.label || c.key)).join(','), ...rows.map((r) => cols.map((c) => esc(r[c.key])).join(','))].join('\n');
    const a = doc.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    a.download = `${String(state.title || 'export').toLowerCase().replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const openDetail = (item, mode) => {
    state.activeItem = item ? { ...item } : {};
    state.isNew = !item;
    state.mode = mode;
    formError = '';
    openMenuId = null;
    if (state.detailMode === 'page') render();
    else showDialogDetail();
  };

  const closeDetail = () => {
    state.mode = 'list';
    state.activeItem = null;
    if (dialogEl) { dialogEl.close?.(); dialogEl.remove(); dialogEl = null; }
    render();
  };

  const saveItem = async (draft, initial, saveOpts = {}) => {
    let saved = draft;
    conflictState = null;
    formError = '';
    try {
      if (state.onvalidate) {
        const validation = await state.onvalidate(draft, initial, { isNew: state.isNew });
        if (typeof validation === 'string' && validation.trim()) {
          formError = validation;
          if (dialogEl) showDialogDetail(); else render();
          return;
        }
        if (validation && typeof validation === 'object') {
          const msgs = Object.values(validation).filter(Boolean);
          if (msgs.length > 0) {
            formError = msgs.join(' ');
            if (dialogEl) showDialogDetail(); else render();
            return;
          }
        }
      }
      if (state.onsave) {
        const res = await state.onsave(draft, initial, { isNew: state.isNew, forceOverwrite: Boolean(saveOpts.forceOverwrite) });
        if (res === false) return;
        if (res && typeof res === 'object') saved = res;
      } else if (state.isNew) {
        if (saved[state.idField] === undefined || saved[state.idField] === '') {
          saved[state.idField] = Date.now();
        }
        const existingIdx = state.items.findIndex((x) => x[state.idField] === saved[state.idField]);
        if (existingIdx >= 0) state.items[existingIdx] = { ...state.items[existingIdx], ...saved };
        else state.items.unshift(saved);
      } else {
        const idx = state.items.findIndex((x) => x[state.idField] === initial[state.idField]);
        if (idx >= 0) state.items[idx] = { ...state.items[idx], ...saved };
      }
      root.dispatchEvent(new CustomEvent('ms:crud-save', { detail: { item: saved, isNew: state.isNew }, bubbles: true }));
      closeDetail();
    } catch (err) {
      if (err?.status === 409) {
        conflictState = { draft, initial, message: err?.message || 'This record was modified elsewhere (409 Conflict).' };
        if (dialogEl) showDialogDetail(); else render();
        return;
      }
      formError = err?.message || 'Failed to save changes';
      if (dialogEl) showDialogDetail(); else render();
    }
  };

  const promptReason = (act, row) => {
    const dlg = el('dialog');
    const title = el('h4', '', act.reasonTitle || act.label || 'Provide Reason');
    title.style.marginTop = '0';
    const lbl = el('label', '', act.reasonLabel || 'Reason');
    const ta = el('textarea');
    ta.rows = 3;
    ta.placeholder = act.reasonPlaceholder || 'Enter reason...';
    ta.required = act.reasonRequired !== false;
    lbl.append(ta);
    const errEl = el('small', 'error');
    errEl.style.display = 'none';
    const foot = el('div', 'ms-crud-toolbar');
    foot.style.justifyContent = 'flex-end';
    foot.style.marginTop = '.75rem';
    const cancel = el('button', 'outline', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => { dlg.close(); dlg.remove(); });
    const submit = el('button', act.danger ? 'error' : '', act.reasonSubmitLabel || act.label || 'Confirm');
    submit.type = 'button';
    submit.addEventListener('click', async () => {
      const reason = ta.value.trim();
      if (act.reasonRequired !== false && !reason) {
        errEl.textContent = 'Reason is required.';
        errEl.style.display = 'block';
        return;
      }
      dlg.close();
      dlg.remove();
      const key = act.reasonKey || 'reason';
      await act.onclick?.(row, { reason, [key]: reason });
    });
    foot.append(cancel, submit);
    dlg.append(title, lbl, errEl, foot);
    doc.body.append(dlg);
    dlg.showModal();
  };

  const deleteItem = async (item) => {
    if (state.ondelete) await state.ondelete(item);
    else state.items = state.items.filter((x) => x[state.idField] !== item[state.idField]);
    state.selected.delete(item[state.idField]);
    openMenuId = null;
    root.dispatchEvent(new CustomEvent('ms:crud-delete', { detail: { item }, bubbles: true }));
    render();
  };

  function buildDetailContent(onCancel) {
    const cols = getColumns();
    const initial = state.activeItem ? { ...state.activeItem } : {};
    const draft = { ...initial };
    const isEdit = state.mode === 'edit';

    const wrap = el('div', isEdit ? '' : 'ms-crud-detail-body');
    const head = el('div', 'ms-crud-detail-head');
    const heading = el('h3', '', state.isNew ? `New ${state.title}` : isEdit ? `Edit ${state.title}` : `${state.title} Details`);
    heading.style.margin = '0';
    head.append(heading);
    const backBtn = el('button', 'sm outline', state.detailMode === 'page' ? '← Back' : 'Close');
    backBtn.type = 'button';
    backBtn.addEventListener('click', onCancel);
    head.append(backBtn);

    const grid = el('div', 'ms-crud-form-grid');
    cols.forEach((col) => {
      if (!isEdit) {
        if (col.hiddenInView) return;
        const box = el('div', 'ms-crud-field-view');
        box.append(el('small', '', col.label || col.key), el('span', '', String(formatCellValue(draft, col))));
        grid.append(box);
        return;
      }
      if (col.hiddenInForm) return;
      if (state.isNew && col.hiddenOnCreate) return;
      if (!state.isNew && col.hiddenOnEdit) return;
      const isImmutable = !state.isNew && (col.immutableOnEdit || col.readOnlyOnEdit || col.readOnly || col.key === state.idField);

      const lbl = el('label');
      lbl.append(col.label || col.key);
      let input;
      const colOptions = resolveOptions(col);
      if (col.type === 'select' && Array.isArray(colOptions)) {
        input = el('select');
        colOptions.forEach((o) => {
          const val = typeof o === 'object' ? o.value : o;
          const txt = typeof o === 'object' ? o.label : o;
          input.add(new Option(String(txt), String(val), false, String(draft[col.key] ?? '') === String(val)));
        });
        if (isImmutable) input.disabled = true;
        input.addEventListener('change', () => { draft[col.key] = input.value; });
      } else if (col.type === 'boolean') {
        input = el('input');
        input.type = 'checkbox';
        input.checked = Boolean(draft[col.key]);
        if (isImmutable) input.disabled = true;
        input.addEventListener('change', () => { draft[col.key] = input.checked; });
      } else if (col.type === 'richtext' || col.type === 'editor') {
        if (window.Quill) {
          input = el('div');
          input.dataset.msEditor = '';
          if (draft[col.key]) input.innerHTML = String(draft[col.key]);
          setTimeout(() => {
            const ed = window.MS?.editor?.(input, { readOnly: isImmutable });
            ed?.on('text-change', () => { draft[col.key] = ed.root.innerHTML; });
          });
        } else {
          input = el('textarea');
          input.rows = col.rows || 5;
          input.value = draft[col.key] ?? '';
          if (isImmutable) input.readOnly = true;
          input.addEventListener('input', () => { draft[col.key] = input.value; });
        }
      } else if (col.type === 'file' || col.type === 'dropzone') {
        input = el('div');
        input.dataset.msDropzone = '';
        if (col.accept) input.dataset.accept = col.accept;
        if (col.multiple) input.dataset.multiple = 'true';
        if (isImmutable) input.dataset.disabled = 'true';
        const dz = window.MS?.dropzone?.(input);
        dz?.input?.addEventListener('change', () => {
          const fl = dz.getFiles();
          draft[col.key] = col.multiple ? fl : (fl[0] || null);
        });
      } else if (col.type === 'textarea' || col.type === 'multiline') {
        input = el('textarea');
        input.rows = col.rows || 3;
        input.value = draft[col.key] ?? '';
        if (isImmutable) input.readOnly = true;
        input.addEventListener('input', () => { draft[col.key] = input.value; });
      } else {
        input = el('input');
        input.type = col.type === 'number' ? 'number' : col.type === 'date' ? 'date' : 'text';
        input.value = draft[col.key] ?? '';
        if (isImmutable) input.readOnly = true;
        input.addEventListener('input', () => {
          draft[col.key] = col.type === 'number' && input.value !== '' ? Number(input.value) : input.value;
        });
      }
      lbl.append(input);
      grid.append(lbl);
    });

    const footer = el('div', 'ms-crud-toolbar');
    footer.style.justifyContent = 'flex-end';
    footer.style.marginTop = '1rem';
    if (isEdit) {
      const cancel = el('button', 'outline', 'Cancel');
      cancel.type = 'button';
      cancel.addEventListener('click', onCancel);
      const save = el('button', '', state.isNew ? 'Create' : 'Save');
      save.type = 'button';
      save.addEventListener('click', () => saveItem(draft, initial));
      footer.append(cancel, save);
    } else if (state.allowEdit) {
      const editBtn = el('button', '', 'Edit');
      editBtn.type = 'button';
      editBtn.addEventListener('click', () => { state.mode = 'edit'; if (dialogEl) showDialogDetail(); else render(); });
      footer.append(editBtn);
    }

    wrap.append(head);
    if (isEdit && formError) {
      const errBanner = el('div', 'ms-crud-error', formError);
      errBanner.setAttribute('role', 'alert');
      wrap.append(errBanner);
    }
    if (isEdit && conflictState) {
      const banner = el('div', 'ms-crud-error');
      banner.style.display = 'flex';
      banner.style.alignItems = 'center';
      banner.style.justifyContent = 'space-between';
      banner.style.gap = '.75rem';
      banner.style.flexWrap = 'wrap';
      banner.append(el('span', '', conflictState.message));
      const btns = el('div', 'ms-crud-toolbar');
      const reloadBtn = el('button', 'sm outline', 'Reload');
      reloadBtn.type = 'button';
      reloadBtn.addEventListener('click', async () => {
        if (state.onreload) {
          const fresh = await state.onreload(state.activeItem);
          if (fresh && typeof fresh === 'object') {
            state.activeItem = fresh;
            const idx = state.items.findIndex((x) => x[state.idField] === fresh[state.idField]);
            if (idx >= 0) state.items[idx] = fresh;
          }
        }
        conflictState = null;
        if (dialogEl) showDialogDetail(); else render();
      });
      const overwriteBtn = el('button', 'sm error', 'Overwrite');
      overwriteBtn.type = 'button';
      overwriteBtn.addEventListener('click', () => saveItem(conflictState.draft, conflictState.initial, { forceOverwrite: true }));
      btns.append(reloadBtn, overwriteBtn);
      banner.append(btns);
      wrap.append(banner);
    }
    wrap.append(grid, footer);
    return wrap;
  }

  function showDialogDetail() {
    if (dialogEl) { dialogEl.close?.(); dialogEl.remove(); }
    dialogEl = el('dialog', state.detailMode === 'drawer' ? 'drawer right' : '');
    const article = el('article');
    article.append(buildDetailContent(closeDetail));
    dialogEl.append(article);
    dialogEl.addEventListener('close', () => {
      state.mode = 'list';
      state.activeItem = null;
      dialogEl?.remove();
      dialogEl = null;
    });
    doc.body.append(dialogEl);
    dialogEl.showModal ? dialogEl.showModal() : dialogEl.setAttribute('open', '');
  }

  function render() {
    root.replaceChildren();
    if (state.detailMode === 'page' && state.mode !== 'list') {
      const panel = el('div', 'ms-crud-detail');
      panel.append(buildDetailContent(closeDetail));
      root.append(panel);
      return;
    }

    const processed = getProcessed();
    const total = state.serverSide && state.totalCount != null ? state.totalCount : processed.length;
    const totalPages = state.pagination ? Math.max(1, Math.ceil(total / state.perPage)) : 1;
    state.currentPage = Math.min(totalPages, Math.max(1, state.currentPage));
    const pageItems = state.pagination && !state.serverSide
      ? processed.slice((state.currentPage - 1) * state.perPage, state.currentPage * state.perPage)
      : processed;

    if (state.showHeader) {
      const head = el('div', 'ms-crud-header');
      const left = el('div', 'ms-crud-title-wrap');
      left.append(el('h2', 'ms-crud-title', state.title));
      if (state.showCountBadge) left.append(el('span', 'ms-crud-count', String(total)));
      if (state.subtitle) left.append(el('p', 'ms-crud-subtitle', state.subtitle));
      const right = el('div', 'ms-crud-toolbar');
      if (state.allowExport) {
        const exp = el('button', 'sm outline', 'Export CSV');
        exp.type = 'button';
        exp.addEventListener('click', () => exportCsv(processed));
        right.append(exp);
      }
      if (state.allowCreate) {
        const add = el('button', 'sm', state.createLabel);
        add.type = 'button';
        add.addEventListener('click', () => openDetail(null, 'edit'));
        right.append(add);
      }
      head.append(left, right);
      root.append(head);
    }

    const filterFields = getFilterFields();
    if (state.showFilterBar && (filterFields.length > 0 || state.showSearch)) {
      if (!fbHost) {
        fbHost = el('div');
        fbInstance = filterBar(fbHost, {
          fields: filterFields,
          discovery: state.discovery,
          filters: state.filters,
          conjunction: state.conjunction,
          search: state.search,
          showSearch: state.showSearch,
          enableSavedViews: false,
          onfilter: (d) => {
            state.filters = d.filters;
            state.conjunction = d.conjunction;
            state.search = d.search;
            state.currentPage = 1;
            state.onquery?.({ search: state.search, filters: state.filters, conjunction: state.conjunction, page: 1, perPage: state.perPage, sortKey: state.sortKey, sortDirection: state.sortDirection });
            render();
          },
        });
      }
      root.append(fbHost);
    }

    if (state.selectable && state.selected.size > 0) {
      const bulk = el('div', 'ms-crud-bulk');
      bulk.append(el('span', '', `${state.selected.size} selected`));
      const btns = el('div', 'ms-crud-toolbar');
      if (state.allowDelete) {
        const del = el('button', 'sm error', 'Delete selected');
        del.type = 'button';
        del.addEventListener('click', async () => {
          const targets = state.items.filter((i) => state.selected.has(i[state.idField]));
          if (state.onbulkdelete) await state.onbulkdelete(targets);
          else state.items = state.items.filter((i) => !state.selected.has(i[state.idField]));
          state.selected.clear();
          render();
        });
        btns.append(del);
      }
      const clr = el('button', 'sm ghost', 'Clear');
      clr.type = 'button';
      clr.addEventListener('click', () => { state.selected.clear(); render(); });
      btns.append(clr);
      bulk.append(btns);
      root.append(bulk);
    }

    const cols = getColumns();
    const pKey = state.primaryKey || cols.find((c) => c.primary)?.key || cols[0]?.key;
    const tWrap = el('div', 'ms-crud-table-wrap');
    const table = el('table');
    const thead = el('thead');
    const trHead = el('tr');

    if (state.selectable) {
      const th = el('th');
      th.style.width = '1%';
      const cb = el('input');
      cb.type = 'checkbox';
      cb.setAttribute('aria-label', 'Select all');
      cb.checked = pageItems.length > 0 && pageItems.every((r) => state.selected.has(r[state.idField]));
      cb.addEventListener('change', () => {
        pageItems.forEach((r) => cb.checked ? state.selected.add(r[state.idField]) : state.selected.delete(r[state.idField]));
        render();
      });
      th.append(cb);
      trHead.append(th);
    }

    cols.forEach((col) => {
      const th = el('th');
      if (col.sortable !== false) {
        const arrow = state.sortKey === col.key ? (state.sortDirection === 'asc' ? ' ▲' : ' ▼') : '';
        const b = el('button', 'ms-crud-th-btn', (col.label || col.key) + arrow);
        b.type = 'button';
        b.addEventListener('click', () => {
          state.sortDirection = state.sortKey === col.key && state.sortDirection === 'asc' ? 'desc' : 'asc';
          state.sortKey = col.key;
          render();
        });
        th.append(b);
      } else {
        th.textContent = col.label || col.key;
      }
      trHead.append(th);
    });

    if (state.allowView || state.allowEdit || state.allowDelete) trHead.append(el('th', '', ''));
    thead.append(trHead);
    table.append(thead);

    const tbody = el('tbody');
    if (!pageItems.length) {
      const tr = el('tr');
      const td = el('td', 'ms-crud-empty', 'No items found');
      td.colSpan = cols.length + (state.selectable ? 1 : 0) + 1;
      tr.append(td);
      tbody.append(tr);
    } else {
      pageItems.forEach((row) => {
        const rid = row[state.idField];
        const tr = el('tr');
        if (state.selectable) {
          const td = el('td');
          const cb = el('input');
          cb.type = 'checkbox';
          cb.checked = state.selected.has(rid);
          cb.setAttribute('aria-label', `Select row ${rid}`);
          cb.addEventListener('change', () => { cb.checked ? state.selected.add(rid) : state.selected.delete(rid); render(); });
          td.append(cb);
          tr.append(td);
        }

        cols.forEach((col) => {
          const td = el('td');
          if (col.inlineEdit && state.allowEdit) {
            const host = el('span');
            inlineEdit(host, {
              value: String(row[col.key] ?? ''),
              label: col.label || col.key,
              onUpdate: async (next, prev) => {
                if (next === prev) return;
                const updated = { ...row, [col.key]: next };
                if (state.onsave) {
                  const res = await state.onsave(updated, row, { isNew: false, inlineField: col.key });
                  if (res === false) return;
                  const saved = res && typeof res === 'object' ? res : updated;
                  const idx = state.items.findIndex((x) => x[state.idField] === saved[state.idField]);
                  if (idx >= 0) state.items[idx] = saved;
                } else {
                  const idx = state.items.findIndex((x) => x[state.idField] === row[state.idField]);
                  if (idx >= 0) state.items[idx] = updated;
                }
              },
            });
            td.append(host);
          } else {
            const val = formatCellValue(row, col);
            if (col.key === pKey && (state.allowView || state.allowEdit)) {
              const btn = el('button', 'ms-crud-primary-link', String(val));
              btn.type = 'button';
              btn.addEventListener('click', () => openDetail(row, state.titleAction === 'view' && state.allowView ? 'view' : 'edit'));
              td.append(btn);
            } else {
              td.textContent = String(val);
            }
          }
          tr.append(td);
        });

        const rowCustomActions = typeof state.actions === 'function' ? state.actions(row) : (Array.isArray(state.actions) ? state.actions : null);
        if (state.allowView || state.allowEdit || state.allowDelete || (rowCustomActions && rowCustomActions.length)) {
          const td = el('td', 'ms-crud-actions-cell');
          const mBtn = el('button', 'sm ghost', '⋯');
          mBtn.type = 'button';
          mBtn.setAttribute('aria-label', 'Row actions');
          mBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            openMenuId = openMenuId === rid ? null : rid;
            render();
          });
          td.append(mBtn);

          if (openMenuId === rid) {
            const menu = el('div', 'ms-crud-row-menu');
            menu.addEventListener('click', (e) => e.stopPropagation());
            if (rowCustomActions && rowCustomActions.length) {
              rowCustomActions.filter((a) => a && a.visible !== false).forEach((act) => {
                const b = el('button', `sm ghost${act.danger ? ' error' : ''}`, act.label || act.action);
                b.type = 'button';
                if (act.disabled) b.disabled = true;
                b.addEventListener('click', async () => {
                  openMenuId = null;
                  if (act.action === 'view') return openDetail(row, 'view');
                  if (act.action === 'edit') return openDetail(row, 'edit');
                  if (act.action === 'delete') return deleteItem(row);
                  if (act.requireReason || act.promptReason) return promptReason(act, row);
                  await act.onclick?.(row);
                  render();
                });
                menu.append(b);
              });
            } else {
              if (state.allowView) {
                const b = el('button', 'sm ghost', 'View');
                b.type = 'button';
                b.addEventListener('click', () => openDetail(row, 'view'));
                menu.append(b);
              }
              if (state.allowEdit) {
                const b = el('button', 'sm ghost', 'Edit');
                b.type = 'button';
                b.addEventListener('click', () => openDetail(row, 'edit'));
                menu.append(b);
              }
              if (state.allowDelete) {
                const b = el('button', 'sm ghost error', 'Delete');
                b.type = 'button';
                b.addEventListener('click', () => deleteItem(row));
                menu.append(b);
              }
            }
            td.append(menu);
          }
          tr.append(td);
        }
        tbody.append(tr);
      });
    }
    table.append(tbody);
    tWrap.append(table);
    root.append(tWrap);

    if (state.pagination) {
      const foot = el('div', 'ms-crud-footer');
      const start = total ? (state.currentPage - 1) * state.perPage + 1 : 0;
      const end = Math.min(total, state.currentPage * state.perPage);
      foot.append(el('span', '', `Showing ${start}–${end} of ${total}`));

      const pager = el('div', 'ms-crud-pager');
      const prev = el('button', 'sm outline', '‹');
      prev.type = 'button';
      prev.disabled = state.currentPage <= 1;
      prev.addEventListener('click', () => { state.currentPage--; render(); });
      const next = el('button', 'sm outline', '›');
      next.type = 'button';
      next.disabled = state.currentPage >= totalPages;
      next.addEventListener('click', () => { state.currentPage++; render(); });
      pager.append(prev, el('span', '', `${state.currentPage} / ${totalPages}`), next);
      foot.append(pager);
      root.append(foot);
    }
  }

  const outside = (e) => {
    if (!root.isConnected) return doc.removeEventListener('click', outside);
    if (openMenuId != null && !root.contains(e.target)) { openMenuId = null; render(); }
  };
  doc.addEventListener('click', outside);
  render();

  return (root._msCrud = {
    setItems: (items, totalCount = null) => { state.items = [...items]; state.totalCount = totalCount; render(); },
    getItems: () => [...state.items],
    openCreate: () => openDetail(null, 'edit'),
    render,
  });
}

export function init(MS) {
  MS.dbmr = { normalizeDiscovery, mapOptionsToCrudProps, createDbmrClient };
  MS.crud = (s, opts) => {
    const e = typeof s === 'string' ? doc.querySelector(s) : s;
    return e && crudView(e, opts);
  };
  const scan = (n) => {
    if (n.nodeType !== 1) return;
    n.matches('[data-ms-crud]') && crudView(n);
    n.querySelectorAll('[data-ms-crud]').forEach((el) => crudView(el));
  };
  scan(doc.body);
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach(scan))).observe(doc.body, { childList: true, subtree: true });
}
