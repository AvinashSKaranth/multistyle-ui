import { serializeDbmrQuery, serializeDbmrQueryBody } from './filter-utils.js';

function formatLabel(key) {
  return String(key || '')
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

function mapDiscoveryType(rawType, mode, hasValues) {
  if (mode === 'fixed' && hasValues) return 'select';
  const t = String(rawType || 'text').toLowerCase();
  if (['select', 'enum'].includes(t)) return 'select';
  if (['number', 'integer', 'int', 'float', 'double', 'decimal', 'numeric'].includes(t)) return 'number';
  if (['boolean', 'bool'].includes(t)) return 'boolean';
  if (['date', 'datetime', 'timestamp', 'time'].includes(t)) return 'date';
  if (['tags', 'array', 'list'].includes(t)) return 'tags';
  return 'text';
}

export function normalizeDiscovery(discovery) {
  if (!discovery) return [];
  const rawList = Array.isArray(discovery)
    ? discovery
    : Array.isArray(discovery.columns)
      ? discovery.columns
      : Array.isArray(discovery.fields)
        ? discovery.fields
        : [];

  const fields = [];
  for (const col of rawList) {
    if (!col || col.filterable === false) continue;
    const key = col.key || col.name;
    if (!key) continue;

    const options = col.options ?? col.values ?? undefined;
    const hasValues = Array.isArray(options) && options.length > 0;
    const mode = col.mode || (col.searchable ? 'searchable' : hasValues ? 'fixed' : undefined);
    const field = { key, label: col.label || formatLabel(key), type: mapDiscoveryType(col.type, mode, hasValues) };

    if (options !== undefined) field.options = options;
    if (mode !== undefined) field.mode = mode;
    if (col.minSearchChars !== undefined) field.minSearchChars = col.minSearchChars;
    else if (mode === 'searchable') field.minSearchChars = 3;
    if (col.onsearch) field.onsearch = col.onsearch;
    if (col.sortable !== undefined) field.sortable = col.sortable;
    if (col.primary !== undefined) field.primary = col.primary;
    if (col.width !== undefined) field.width = col.width;
    fields.push(field);
  }
  return fields;
}

export function mapOptionsToCrudProps(optionsResponse) {
  const rawMethods = Array.isArray(optionsResponse)
    ? optionsResponse
    : Array.isArray(optionsResponse?.methods) ? optionsResponse.methods : [];
  const methods = new Set(rawMethods.map((m) => String(m).toUpperCase()));
  return {
    allowCreate: methods.has('POST'),
    allowAdd: methods.has('POST'),
    allowView: methods.has('GET') || methods.has('QUERY'),
    allowEdit: methods.has('PUT') || methods.has('PATCH'),
    allowDelete: methods.has('DELETE'),
    allowExport: methods.has('GET'),
  };
}

export function createDbmrClient(baseUrl, config = {}) {
  const cleanBase = String(baseUrl || '').replace(/\/+$/, '');
  const fetchFn = config.fetch || ((...args) => globalThis.fetch(...args));
  const idField = config.idField || 'id';
  const versionField = config.versionField || '';
  const primarySearchCol = config.primarySearchCol || '';
  const selectColumns = config.selectColumns || [];
  const include = config.include || [];
  const useQueryMethod = config.useQueryMethod ?? 'auto';

  async function resolveHeaders(extra = {}) {
    const baseHeaders = typeof config.headers === 'function' ? await config.headers() : (config.headers || {});
    return { Accept: 'application/json', ...baseHeaders, ...extra };
  }

  async function request(url, init = {}) {
    const res = await fetchFn(url, init);
    const etag = res.headers?.get?.('etag') || null;
    const text = await res.text();
    let payload = null;
    if (text) {
      try { payload = JSON.parse(text); } catch { payload = text; }
    }
    if (!res.ok) {
      const msg = (payload && typeof payload === 'object' && payload.message) ? payload.message : `Request failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      err.payload = payload;
      throw err;
    }
    if (etag && payload && typeof payload === 'object' && !Array.isArray(payload)) payload.__etag = etag;
    return payload;
  }

  async function list(params = {}) {
    const queryOpts = {
      search: params.search ?? '', primarySearchCol, filters: params.filters ?? [],
      conjunction: params.conjunction ?? 'and', page: params.page ?? 1,
      limit: params.perPage ?? params.limit ?? 10, sortKey: params.sortKey ?? '',
      sortDirection: params.sortDirection ?? 'asc', select: selectColumns, include,
    };
    const shouldUseQuery = useQueryMethod === true ||
      (useQueryMethod === 'auto' && (queryOpts.conjunction === 'or' || queryOpts.filters.length > 0));
    if (shouldUseQuery) {
      const headers = await resolveHeaders({ 'Content-Type': 'application/json' });
      return request(cleanBase, { method: 'QUERY', headers, body: JSON.stringify(serializeDbmrQueryBody(queryOpts)) });
    }
    const qs = serializeDbmrQuery(queryOpts);
    return request(qs ? `${cleanBase}?${qs}` : cleanBase, { method: 'GET', headers: await resolveHeaders() });
  }

  async function discover(column = '', query = '') {
    const headers = await resolveHeaders();
    if (!column) return request(cleanBase, { method: 'DISCOVER', headers });
    const qs = new URLSearchParams({ column });
    if (query) qs.set('q', query);
    const res = await request(`${cleanBase}?${qs}`, { method: 'DISCOVER', headers });
    return Array.isArray(res?.values) ? res.values : [];
  }

  async function options() {
    const res = await request(cleanBase, { method: 'OPTIONS', headers: await resolveHeaders() });
    return { ...res, crudProps: mapOptionsToCrudProps(res) };
  }

  async function get(item) {
    const id = typeof item === 'object' && item !== null ? item[idField] : item;
    if (id === undefined || id === null || id === '') throw new Error(`Missing primary key "${idField}" for get`);
    return request(`${cleanBase}/${encodeURIComponent(id)}`, { method: 'GET', headers: await resolveHeaders() });
  }

  async function create(item) {
    return request(cleanBase, { method: 'POST', headers: await resolveHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify(item) });
  }

  async function bulkCreate(items) {
    return request(cleanBase, { method: 'POST', headers: await resolveHeaders({ 'Content-Type': 'application/json' }), body: JSON.stringify({ data: items }) });
  }

  async function update(item, initialItem = null, opts = {}) {
    const originalId = initialItem?.[idField], draftId = item?.[idField], id = originalId ?? draftId;
    if (id === undefined || id === null || id === '') throw new Error(`Missing primary key "${idField}" for update`);
    if (originalId !== undefined && draftId !== undefined && String(originalId) !== String(draftId)) {
      throw new Error(`Cannot change primary key "${idField}" during update`);
    }
    const usePut = opts.fullReplace === true || !initialItem;
    let payload = item;
    if (!usePut) {
      payload = {};
      for (const k of Object.keys(item)) {
        if (JSON.stringify(item[k]) !== JSON.stringify(initialItem[k])) payload[k] = item[k];
      }
      if (versionField && !opts.forceOverwrite && item[versionField] !== undefined) payload[versionField] = item[versionField];
    }
    const extraHeaders = { 'Content-Type': 'application/json' };
    if (!opts.forceOverwrite) {
      const etag = item?.__etag || initialItem?.__etag;
      if (etag) extraHeaders['If-Match'] = etag;
      else if (versionField && (item?.[versionField] ?? initialItem?.[versionField]) !== undefined) {
        extraHeaders['If-Match'] = String(item?.[versionField] ?? initialItem?.[versionField]);
      }
    }
    const cleanPayload = { ...payload };
    delete cleanPayload.__etag;
    return request(`${cleanBase}/${encodeURIComponent(id)}`, {
      method: usePut ? 'PUT' : 'PATCH', headers: await resolveHeaders(extraHeaders), body: JSON.stringify(cleanPayload),
    });
  }

  async function remove(item) {
    const isObj = typeof item === 'object' && item !== null;
    const id = isObj ? item[idField] : item;
    if (id === undefined || id === null || id === '') throw new Error(`Missing primary key "${idField}" for delete`);
    const extraHeaders = {};
    if (isObj) {
      if (item.__etag) extraHeaders['If-Match'] = item.__etag;
      else if (versionField && item[versionField] !== undefined) extraHeaders['If-Match'] = String(item[versionField]);
    }
    return request(`${cleanBase}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: await resolveHeaders(extraHeaders) });
  }

  async function bulkRemove(items) {
    const ids = (items || []).map((i) => (typeof i === 'object' && i !== null ? i[idField] : i)).filter((id) => id != null && id !== '');
    if (!ids.length) return { rows: 0 };
    return request(cleanBase, {
      method: 'DELETE', headers: await resolveHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ filter: [[[idField, 'in', ids]]] }),
    });
  }

  function exportUrl(params = {}, format = 'csv') {
    const conjunction = params.conjunction ?? 'and';
    const qsParts = [];
    const qs = serializeDbmrQuery({
      search: params.search ?? '', primarySearchCol,
      filters: conjunction === 'or' ? [] : (params.filters ?? []),
      sortKey: params.sortKey ?? '', sortDirection: params.sortDirection ?? 'asc',
      select: selectColumns, include, page: null, limit: config.exportLimit ?? 200,
    });
    if (qs) qsParts.push(qs);
    if (conjunction === 'or' && params.filters?.length) {
      const qBody = serializeDbmrQueryBody({
        search: params.search ?? '', primarySearchCol, filters: params.filters ?? [],
        conjunction: 'or', page: null, limit: null,
      });
      if (qBody.filter) qsParts.push(`filter=${encodeURIComponent(JSON.stringify(qBody.filter))}`);
    }
    qsParts.push(`output_content_type=${encodeURIComponent(format)}`);
    return `${cleanBase}?${qsParts.join('&')}`;
  }

  return {
    list, get, discover, options, create, bulkCreate, update, remove, bulkRemove, exportUrl,
    crudHandlers() {
      return {
        serverSide: true,
        onfiltersearch: (fieldKey, query) => discover(fieldKey, query),
        onsave: async (draft, initial, meta) => {
          if (meta?.isNew || draft?.[idField] === undefined || draft?.[idField] === '') {
            const toCreate = { ...draft };
            if (toCreate[idField] === '') delete toCreate[idField];
            return create(toCreate);
          }
          return update(draft, initial, { forceOverwrite: meta?.forceOverwrite });
        },
        onreload: (item) => get(item),
        ondelete: (item) => remove(item),
        onbulkdelete: (items) => bulkRemove(items),
      };
    },
  };
}
