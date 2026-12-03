/**
 * Filter utilities, operators, client-side evaluation, and dbmr v0.0.3 query/AST serialization.
 */

export const OPERATORS_BY_TYPE = {
  text: [
    { key: 'contains', label: 'contains' },
    { key: 'not_contains', label: 'does not contain' },
    { key: 'is', label: 'is' },
    { key: 'is_not', label: 'is not' },
    { key: 'starts_with', label: 'starts with' },
    { key: 'ends_with', label: 'ends with' },
    { key: 'set', label: 'is set', unary: true },
    { key: 'not_set', label: 'is not set', unary: true },
  ],
  select: [
    { key: 'is', label: 'is' },
    { key: 'is_not', label: 'is not' },
    { key: 'in', label: 'is any of' },
    { key: 'not_in', label: 'is none of' },
    { key: 'set', label: 'is set', unary: true },
    { key: 'not_set', label: 'is not set', unary: true },
  ],
  tags: [
    { key: 'contains', label: 'includes' },
    { key: 'not_contains', label: 'does not include' },
    { key: 'any', label: 'includes any of' },
    { key: 'all', label: 'includes all of' },
    { key: 'set', label: 'has labels', unary: true },
    { key: 'not_set', label: 'no labels', unary: true },
  ],
  number: [
    { key: 'equals', label: '=' },
    { key: 'not_equals', label: '≠' },
    { key: 'greater_than', label: '>' },
    { key: 'less_than', label: '<' },
    { key: 'greater_equal', label: '≥' },
    { key: 'less_equal', label: '≤' },
    { key: 'set', label: 'is set', unary: true },
    { key: 'not_set', label: 'is not set', unary: true },
  ],
  date: [
    { key: 'is', label: 'is' },
    { key: 'before', label: 'is before' },
    { key: 'after', label: 'is after' },
    { key: 'last_7_days', label: 'in last 7 days', unary: true },
    { key: 'last_30_days', label: 'in last 30 days', unary: true },
    { key: 'set', label: 'is set', unary: true },
    { key: 'not_set', label: 'is not set', unary: true },
  ],
  boolean: [
    { key: 'true', label: 'is true / yes', unary: true },
    { key: 'false', label: 'is false / no', unary: true },
  ],
};

export function getOperatorsForType(type = 'text') {
  return OPERATORS_BY_TYPE[type] || OPERATORS_BY_TYPE.text;
}

export function isUnaryOperator(operator, type = 'text') {
  return !!getOperatorsForType(type).find((o) => o.key === operator)?.unary;
}

export function evaluateCondition(rawVal, operator, targetVal) {
  if (operator === 'set') {
    if (rawVal === null || rawVal === undefined || rawVal === '') return false;
    return Array.isArray(rawVal) ? rawVal.length > 0 : true;
  }
  if (operator === 'not_set') {
    if (rawVal === null || rawVal === undefined || rawVal === '') return true;
    return Array.isArray(rawVal) ? rawVal.length === 0 : false;
  }
  if (operator === 'true') return Boolean(rawVal) === true;
  if (operator === 'false') return Boolean(rawVal) === false;
  if (rawVal === null || rawVal === undefined || targetVal === null || targetVal === undefined) return false;

  if (Array.isArray(rawVal)) {
    const arr = rawVal.map((v) => String(v).toLowerCase());
    if (operator === 'contains') return arr.includes(String(targetVal).toLowerCase());
    if (operator === 'not_contains') return !arr.includes(String(targetVal).toLowerCase());
    if (operator === 'any' || operator === 'all') {
      const targets = Array.isArray(targetVal) ? targetVal.map((t) => String(t).toLowerCase()) : [String(targetVal).toLowerCase()];
      return operator === 'any' ? targets.some((t) => arr.includes(t)) : targets.every((t) => arr.includes(t));
    }
  }

  const strVal = String(rawVal).toLowerCase();
  const strTarget = String(targetVal ?? '').toLowerCase();

  switch (operator) {
    case 'contains': return strVal.includes(strTarget);
    case 'not_contains': return !strVal.includes(strTarget);
    case 'is':
      if (/^\d{4}-\d{2}-\d{2}$/.test(strTarget) && /^\d{4}-\d{2}-\d{2}[t ]/.test(strVal)) {
        return strVal.slice(0, 10) === strTarget;
      }
      return strVal === strTarget;
    case 'is_not': return strVal !== strTarget;
    case 'starts_with': return strVal.startsWith(strTarget);
    case 'ends_with': return strVal.endsWith(strTarget);
    case 'in': {
      const list = Array.isArray(targetVal) ? targetVal.map((x) => String(x).toLowerCase()) : [strTarget];
      return list.includes(strVal);
    }
    case 'not_in': {
      const list = Array.isArray(targetVal) ? targetVal.map((x) => String(x).toLowerCase()) : [strTarget];
      return !list.includes(strVal);
    }
    case 'equals': return Number(rawVal) === Number(targetVal);
    case 'not_equals': return Number(rawVal) !== Number(targetVal);
    case 'greater_than': return Number(rawVal) > Number(targetVal);
    case 'less_than': return Number(rawVal) < Number(targetVal);
    case 'greater_equal': return Number(rawVal) >= Number(targetVal);
    case 'less_equal': return Number(rawVal) <= Number(targetVal);
    case 'before': {
      const d1 = new Date(rawVal).getTime(), d2 = new Date(targetVal).getTime();
      return !isNaN(d1) && !isNaN(d2) && d1 < d2;
    }
    case 'after': {
      const d1 = new Date(rawVal).getTime(), d2 = new Date(targetVal).getTime();
      return !isNaN(d1) && !isNaN(d2) && d1 > d2;
    }
    case 'last_7_days': {
      const d = new Date(rawVal).getTime(), now = Date.now();
      return !isNaN(d) && d >= now - 7 * 86400000 && d <= now + 86400000;
    }
    case 'last_30_days': {
      const d = new Date(rawVal).getTime(), now = Date.now();
      return !isNaN(d) && d >= now - 30 * 86400000 && d <= now + 86400000;
    }
    default: return strVal.includes(strTarget);
  }
}

export function filterItems(items = [], options = {}) {
  const { filters = [], conjunction = 'and', search = '', searchKeys = [], fields = [] } = options;
  if (!Array.isArray(items)) return [];

  const fieldMap = new Map((fields || []).map((f) => [f.key, f]));
  const query = (search || '').trim().toLowerCase();

  return items.filter((item) => {
    if (query) {
      let matchesSearch = false;
      if (searchKeys && searchKeys.length > 0) {
        matchesSearch = searchKeys.some((k) => item[k] != null && String(item[k]).toLowerCase().includes(query));
      } else {
        const checkKeys = ['name', 'title', 'label', 'description', 'id', 'creator', 'email'];
        for (const k of checkKeys) {
          if (item[k] != null && String(item[k]).toLowerCase().includes(query)) {
            matchesSearch = true;
            break;
          }
        }
        if (!matchesSearch) {
          for (const key of Object.keys(item)) {
            const val = item[key];
            if (typeof val === 'string' && val.toLowerCase().includes(query)) { matchesSearch = true; break; }
            if (Array.isArray(val) && val.some((v) => String(v).toLowerCase().includes(query))) { matchesSearch = true; break; }
          }
        }
      }
      if (!matchesSearch) return false;
    }

    const activeFilters = (filters || []).filter((rule) => {
      if (!rule?.field) return false;
      const fType = fieldMap.get(rule.field)?.type || 'text';
      if (isUnaryOperator(rule.operator, fType)) return true;
      if (rule.value === null || rule.value === undefined || rule.value === '') return false;
      if (Array.isArray(rule.value) && rule.value.length === 0) return false;
      return true;
    });
    if (activeFilters.length === 0) return true;

    const results = activeFilters.map((rule) => evaluateCondition(item[rule.field], rule.operator, rule.value));
    return conjunction === 'or' ? results.some(Boolean) : results.every(Boolean);
  });
}

const escapeLike = (val) => String(val ?? '').replace(/([%_\\])/g, '\\$1');
const daysAgoIsoDate = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

export function serializeDbmrQuery(options = {}) {
  const {
    search = '', primarySearchCol = '', filters = [], page = 1, zeroBasedPage = true,
    limit = 10, sortKey = '', sortDirection = 'asc', select = [], include = [],
  } = options;

  const params = [];
  if (page !== undefined && page !== null) {
    const pageNum = zeroBasedPage ? Math.max(0, Number(page) - 1) : Number(page);
    params.push(`page=${encodeURIComponent(pageNum)}`);
  }
  if (limit) params.push(`size=${encodeURIComponent(limit)}`);
  if (sortKey) params.push(`sort=${encodeURIComponent(sortDirection === 'desc' ? `-${sortKey}` : sortKey)}`);
  if (select?.length) params.push(`select_columns=${encodeURIComponent(select.join(','))}`);
  if (include?.length) params.push(`include=${encodeURIComponent(include.join(','))}`);

  if (search && search.trim()) {
    const q = search.trim();
    params.push(primarySearchCol
      ? `${encodeURIComponent(primarySearchCol)}=${encodeURIComponent(`%${q}%`)}`
      : `search=${encodeURIComponent(q)}`);
  }

  for (const f of filters) {
    if (!f?.field) continue;
    const key = encodeURIComponent(f.field), op = f.operator, val = f.value;
    const hasVal = val !== undefined && val !== '';
    switch (op) {
      case 'is': case 'equals': hasVal && params.push(`${key}=${encodeURIComponent(val)}`); break;
      case 'is_not': case 'not_equals': hasVal && params.push(`${key}=${encodeURIComponent(`!${val}`)}`); break;
      case 'contains': hasVal && params.push(`${key}=${encodeURIComponent(`%${val}%`)}`); break;
      case 'not_contains': hasVal && params.push(`${key}=${encodeURIComponent(`!%${val}%`)}`); break;
      case 'starts_with': hasVal && params.push(`${key}=${encodeURIComponent(`${val}%`)}`); break;
      case 'ends_with': hasVal && params.push(`${key}=${encodeURIComponent(`%${val}`)}`); break;
      case 'in': case 'is_any_of': case 'any':
        if (hasVal && (!Array.isArray(val) || val.length > 0)) params.push(`${key}=in(${encodeURIComponent(Array.isArray(val) ? val.join(',') : val)})`);
        break;
      case 'not_in':
        if (hasVal && (!Array.isArray(val) || val.length > 0)) params.push(`${key}=!in(${encodeURIComponent(Array.isArray(val) ? val.join(',') : val)})`);
        break;
      case 'greater_than': case 'gt': case 'after': hasVal && params.push(`${key}=>${encodeURIComponent(val)}`); break;
      case 'greater_equal': case 'gte': hasVal && params.push(`${key}=>=${encodeURIComponent(val)}`); break;
      case 'less_than': case 'lt': case 'before': hasVal && params.push(`${key}=<${encodeURIComponent(val)}`); break;
      case 'less_equal': case 'lte': hasVal && params.push(`${key}=<=${encodeURIComponent(val)}`); break;
      case 'last_7_days': params.push(`${key}=>=${encodeURIComponent(daysAgoIsoDate(7))}`); break;
      case 'last_30_days': params.push(`${key}=>=${encodeURIComponent(daysAgoIsoDate(30))}`); break;
      case 'between':
        if (Array.isArray(val) && val.length === 2) {
          params.push(`${key}=>=${encodeURIComponent(val[0])}`, `${key}=<=${encodeURIComponent(val[1])}`);
        }
        break;
      case 'set': case 'is_set': params.push(`${key}=!null`); break;
      case 'not_set': case 'is_not_set': params.push(`${key}=null`); break;
      case 'true': params.push(`${key}=true`); break;
      case 'false': params.push(`${key}=false`); break;
      default: hasVal && params.push(`${key}=${encodeURIComponent(val)}`);
    }
  }
  return params.join('&');
}

export function buildDbmrFilterAst(filters = [], conjunction = 'and') {
  const conditions = [];
  for (const f of filters || []) {
    if (!f?.field) continue;
    const col = f.field, op = f.operator, val = f.value;
    const hasVal = val !== undefined && val !== '';
    switch (op) {
      case 'is': case 'equals': hasVal && conditions.push([col, '=', val]); break;
      case 'is_not': case 'not_equals': hasVal && conditions.push([col, '!=', val]); break;
      case 'contains': hasVal && conditions.push([col, 'like', `%${escapeLike(val)}%`]); break;
      case 'not_contains': hasVal && conditions.push([col, 'not like', `%${escapeLike(val)}%`]); break;
      case 'starts_with': hasVal && conditions.push([col, 'like', `${escapeLike(val)}%`]); break;
      case 'ends_with': hasVal && conditions.push([col, 'like', `%${escapeLike(val)}`]); break;
      case 'in': case 'is_any_of': case 'any': {
        const list = Array.isArray(val) ? val : String(val ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        list.length && conditions.push([col, 'in', list]);
        break;
      }
      case 'not_in': {
        const list = Array.isArray(val) ? val : String(val ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        list.length && conditions.push([col, 'not in', list]);
        break;
      }
      case 'greater_than': case 'gt': case 'after': hasVal && conditions.push([col, '>', val]); break;
      case 'greater_equal': case 'gte': hasVal && conditions.push([col, '>=', val]); break;
      case 'less_than': case 'lt': case 'before': hasVal && conditions.push([col, '<', val]); break;
      case 'less_equal': case 'lte': hasVal && conditions.push([col, '<=', val]); break;
      case 'last_7_days': conditions.push([col, '>=', daysAgoIsoDate(7)]); break;
      case 'last_30_days': conditions.push([col, '>=', daysAgoIsoDate(30)]); break;
      case 'between':
        if (Array.isArray(val) && val.length === 2) conditions.push([col, '>=', val[0]], [col, '<=', val[1]]);
        break;
      case 'set': case 'is_set': conditions.push([col, '!=', null]); break;
      case 'not_set': case 'is_not_set': conditions.push([col, '=', null]); break;
      case 'true': conditions.push([col, '=', true]); break;
      case 'false': conditions.push([col, '=', false]); break;
      default: hasVal && conditions.push([col, '=', val]);
    }
  }
  if (!conditions.length) return [];
  return conjunction === 'or' ? conditions.map((c) => [c]) : [conditions];
}

export function serializeDbmrQueryBody(options = {}) {
  const {
    search = '', primarySearchCol = '', filters = [], conjunction = 'and', page = 1,
    zeroBasedPage = true, limit = 10, sortKey = '', sortDirection = 'asc', select = [], include = [],
  } = options;
  const body = {};
  if (page !== undefined && page !== null) body.page = zeroBasedPage ? Math.max(0, Number(page) - 1) : Number(page);
  if (limit) body.size = Number(limit);
  if (sortKey) body.sort = sortDirection === 'desc' ? `-${sortKey}` : sortKey;
  if (select?.length) body.select_columns = select.join(',');
  if (include?.length) body.include = include.join(',');

  let ast = buildDbmrFilterAst(filters || [], conjunction);
  if (search && search.trim()) {
    const q = search.trim();
    if (primarySearchCol) {
      const cond = [primarySearchCol, 'like', `%${q}%`];
      ast = ast.length === 0 ? [[cond]] : ast.map((g) => [...g, cond]);
    } else {
      body.search = q;
    }
  }
  if (ast.length) body.filter = ast;
  return body;
}
