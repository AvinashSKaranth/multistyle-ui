# CrudView & dbmr

Full data table with search, FilterBar, sorting, pagination, row selection, CSV export, and drawer/modal/page detail editing.

## Declarative
```html
<div data-ms-crud data-ms-config='{
  "title": "Users",
  "detailMode": "drawer",
  "columns": [
    {"key":"id","label":"ID","type":"number"},
    {"key":"name","label":"Name","type":"text","primary":true},
    {"key":"role","label":"Role","type":"select","options":["Admin","Editor","Viewer"]},
    {"key":"active","label":"Active","type":"boolean"}
  ],
  "items": [{"id":1,"name":"Ada Lovelace","role":"Admin","active":true}]
}'></div>
```

## JS API & dbmr client
```js
const client = MS.dbmr.createDbmrClient('/api/users');
const crud = MS.crud('#users-crud', {
  title: 'Users',
  detailMode: 'drawer', // 'drawer' | 'modal' | 'page'
  ...client.crudHandlers(),
});
```
- `MS.dbmr`: `normalizeDiscovery(discovery)`, `mapOptionsToCrudProps(optionsRes)`, `createDbmrClient(baseUrl, config)`.
- Columns support `options` (array or `() => array`), `relationLabel` (function, sibling field name, `Map`, or object lookup for `*_id` display labels), and `inlineEdit: true` (uses `MS.inlineEdit`).
- `onvalidate(draft, initial, { isNew })` runs before `onsave`; returning a string or `{ field: message }` shows an inline form error banner.
- Events: `ms:crud-save`, `ms:crud-delete`.
