import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const url = (hash) => pathToFileURL(resolve('docs/components.html')).href + (hash ? `#${hash}` : '');

test.describe('New components (InlineEdit, FilterBar, CrudView, GraphEditor)', () => {
  test('InlineEdit edits and commits on Enter', async ({ page }) => {
    await page.goto(url('c-inline-edit'));
    const trigger = page.locator('#c-inline-edit .ms-inline-edit-trigger').first();
    await expect(trigger).toHaveText('multistyle-ui');
    await trigger.click();
    const input = page.locator('#c-inline-edit .ms-inline-edit-control');
    await expect(input).toBeVisible();
    await input.fill('multistyle-ui-v2');
    await input.press('Enter');
    await expect(trigger).toHaveText('multistyle-ui-v2');
  });

  test('FilterBar adds a filter chip and filters items', async ({ page }) => {
    await page.goto(url('c-filter-bar'));
    const fb = page.locator('#demo-fb');
    await expect(fb).toBeVisible();
    await fb.getByRole('button', { name: '+ Filter' }).click();
    await fb.locator('.ms-fb-menu button', { hasText: 'Status' }).click();
    await expect(fb.locator('.ms-fb-chip')).toHaveCount(1);
    const matches = await page.evaluate(() => {
      const api = document.getElementById('demo-fb')._msFilterBar;
      api.setFilters([{ id: '1', field: 'status', operator: 'is', value: 'active' }]);
      return api.filter([{ name: 'A', status: 'active' }, { name: 'B', status: 'draft' }]);
    });
    expect(matches).toHaveLength(1);
    expect(matches[0].name).toBe('A');
  });

  test('CrudView renders rows, sorts, and creates an item', async ({ page }) => {
    await page.goto(url('c-crud-view'));
    const crud = page.locator('#demo-crud');
    await expect(crud.locator('tbody tr')).toHaveCount(3);
    await crud.getByRole('button', { name: '+ New Item' }).click();
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await dialog.locator('label', { hasText: 'Name' }).locator('input').fill('Nikola Tesla');
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(crud.locator('tbody tr')).toHaveCount(4);
  });

  test('GraphEditor adds nodes and runs blueprint graph', async ({ page }) => {
    await page.goto(url('c-graph-editor'));
    const ge = page.locator('#demo-graph');
    await expect(ge).toBeVisible();
    await ge.locator('.ms-ge-palette-btn', { hasText: '+ Number' }).click();
    await expect(ge.locator('.ms-ge-node')).toHaveCount(1);
    await ge.getByRole('button', { name: 'Run' }).click();
    await expect(ge.locator('.ms-ge-status')).toContainText('Number');

    const fc = page.locator('#demo-flowchart');
    await expect(fc).toBeVisible();
    await fc.locator('.ms-ge-palette-btn', { hasText: '+ Decision' }).click();
    await expect(fc.locator('.ms-ge-flow-node')).toHaveCount(1);
  });

  test('Standalone component page docs/components/graph-editor.html works', async ({ page }) => {
    await page.goto(pathToFileURL(resolve('docs/components/graph-editor.html')).href);
    await expect(page.locator('#demo-graph')).toBeVisible();
    await expect(page.locator('#demo-flowchart')).toBeVisible();
    await expect(page.locator('#sidenav a[aria-current="page"]')).toHaveText('Graph editor');
  });
});
