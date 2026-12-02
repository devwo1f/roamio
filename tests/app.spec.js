import { test, expect } from '@playwright/test';
import { validateBackendUrl, cleanAnswer } from '../src/backend.js';

// Deterministic UI tests. No model requests or API quota are used here.
async function mockBackend(page, offline = false) {
  await page.addInitScript(({ offline }) => { localStorage.setItem('roamio.profile.v1', JSON.stringify({ name: '' })); window.testOffline = offline; window.testCalls = []; window.testMode = 'answer'; }, { offline });
  await page.route('**/src/backend.js', route => route.fulfill({ contentType: 'text/javascript', body: `
    export function validateBackendUrl(value) { return new URL(value).origin; }
    export function cleanAnswer(data) { if (!data[0]) throw Error('Empty answer'); return data[0]; }
    export async function connectBackend() {
      if(window.testOffline) throw Error('Server offline');
      const id=crypto.randomUUID();
      return {close(){},submit(endpoint,payload){
        window.testCalls.push({endpoint,payload,id});
        let cancel; const stopped=new Promise(resolve=>{cancel=resolve;});
        return {cancel:async()=>cancel(),async *[Symbol.asyncIterator](){
          yield {type:'status',stage:'pending',position:2};
          if(window.testMode==='waiting'){await stopped;return;}
          if(window.testMode==='error') throw Error('Test server could not finish this request.');
          yield {type:'data',data:['**Remaining budget:** 400 USD\\n\\nDaily group limit: 133.33 USD\\n\\nDaily per-person limit: 66.67 USD\\n\\n[Source](https://example.com) <img src=x onerror="window.injected=true"><script>window.injected=true</script>']};
        }};
      }};
    }
  ` }));
}

test('backend address and answer validation', () => {
  expect(validateBackendUrl(' https://demo.gradio.live/ ')).toBe('https://demo.gradio.live');
  expect(validateBackendUrl('https://owner-roamio.hf.space')).toBe('https://owner-roamio.hf.space');
  for (const url of ['http://demo.gradio.live', 'https://demo.gradio.live.evil.com', 'https://user:pass@demo.gradio.live', 'https://demo.gradio.live/path', 'javascript:alert(1)']) expect(() => validateBackendUrl(url)).toThrow();
  expect(cleanAnswer([' Good plan '])).toBe('Good plan');
  expect(() => cleanAnswer(['Roamio could not complete this request. Please try again later.'])).toThrow();
  expect(() => cleanAnswer([])).toThrow();
});

test('send, render safe Markdown, save, reload and clear a journey', async ({ page }) => {
  await mockBackend(page);
  await page.goto('/');
  await expect(page.locator('#top-connection')).toContainText('Ready');
  await page.locator('[data-prompt="budget"]').click();
  await page.locator('#send-button').click();
  await expect(page.locator('.message-assistant')).toContainText('133.33');
  await expect(page.locator('.message-assistant img')).toHaveCount(1); // Only the local Roamio icon.
  expect(await page.evaluate(() => window.injected)).toBeUndefined();
  await expect(page.locator('.message-body a')).toHaveAttribute('rel', 'noopener noreferrer');
  expect(await page.evaluate(() => window.testCalls[0].payload.message)).toContain('600 USD');
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#export-chat').click();
  expect((await downloadPromise).suggestedFilename()).toBe('roamio-journey.md');
  await page.reload();
  await page.locator('#history button').click();
  await expect(page.locator('.message-assistant')).toContainText('66.67');
  await page.locator('#clear-history').click();
  await page.locator('#confirm-clear').click();
  await expect(page.locator('#welcome')).toBeVisible();
  await expect(page.locator('#history button')).toHaveCount(0);
});

test('server errors keep the prompt and offer a deliberate retry', async ({ page }) => {
  await mockBackend(page);
  await page.goto('/');
  await expect(page.locator('#top-connection')).toContainText('Ready');
  await page.evaluate(() => { window.testMode = 'error'; });
  await page.locator('#request').fill('Plan my trip');
  await page.locator('#send-button').click();
  await expect(page.locator('.message-error')).toContainText('could not finish');
  await page.getByRole('button', { name: 'Put request back in the planner' }).click();
  await expect(page.locator('#request')).toHaveValue('Plan my trip');
  expect(await page.evaluate(() => window.testCalls.length)).toBe(1);
});

test('waiting state, cancellation, and independent journey sessions', async ({ page }) => {
  await mockBackend(page);
  await page.goto('/');
  await expect(page.locator('#top-connection')).toContainText('Ready');
  await page.evaluate(() => { window.testMode = 'waiting'; });
  await page.locator('#request').fill('A longer request');
  await page.locator('#send-button').click();
  await expect(page.locator('#working')).toContainText('2 ahead');
  await expect(page.locator('#new-journey')).toBeDisabled();
  await page.locator('#cancel-request').click();
  await expect(page.locator('.message-error')).toContainText('stopped waiting');
  await expect(page.locator('#send-button')).toBeEnabled();
  await page.locator('#new-journey').click();
  await expect(page.locator('#top-connection')).toContainText('Ready');
  await page.evaluate(() => { window.testMode = 'answer'; });
  await page.locator('#request').fill('A new journey');
  await page.locator('#send-button').click();
  await expect(page.locator('.message-assistant')).toBeVisible();
  expect(await page.evaluate(() => window.testCalls[0].id !== window.testCalls[1].id)).toBe(true);
});

test('offline state preserves the draft and connection form works', async ({ page }) => {
  await mockBackend(page, true);
  await page.goto('/');
  await expect(page.locator('#offline-notice')).toBeVisible();
  await page.locator('#request').fill('Keep this draft');
  await page.locator('#send-button').click();
  await expect(page.locator('#connection-dialog')).toBeVisible();
  await page.evaluate(() => { window.testOffline = false; });
  await page.locator('#backend-url').fill('https://new-app.gradio.live');
  await page.locator('#connect-button').click();
  await expect(page.locator('#connection-dialog')).not.toBeVisible();
  await expect(page.locator('#request')).toHaveValue('Keep this draft');
  await expect(page.locator('#top-connection')).toContainText('Ready');
  expect(await page.evaluate(() => localStorage.getItem('roamio.backend.v1'))).toBe('https://new-app.gradio.live');
});

test('mobile layout, navigation and guide', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockBackend(page);
  await page.goto('/');
  await expect(page.locator('#sidebar')).toHaveAttribute('inert', '');
  expect(await page.evaluate(() => document.body.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#menu-toggle').click();
  await expect(page.locator('#sidebar')).not.toHaveAttribute('inert', '');
  await page.locator('#guide-open').click();
  await expect(page.locator('#guide-dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close guide' }).click();
  await expect(page.locator('#sidebar')).toHaveAttribute('inert', '');
});

test('personal greeting can be entered, changed, remembered and skipped safely', async ({ page }) => {
  await page.route('**/roamio-config.json', route => route.fulfill({ json: { backendUrl: '', endpoint: '/p5_demo_reply' } }));
  await page.goto('/');
  await expect(page.locator('#name-dialog')).toBeVisible();
  await page.locator('#visitor-name').fill('  Abhay  ');
  await page.getByRole('button', { name: 'Let’s explore' }).click();
  await expect(page.locator('#greeting')).toHaveText('Hello, Abhay.');
  await page.reload();
  await expect(page.locator('#name-dialog')).not.toBeVisible();
  await expect(page.locator('#greeting')).toHaveText('Hello, Abhay.');
  await page.locator('#name-open').click();
  await page.locator('#visitor-name').fill('<img src=x onerror=alert(1)>');
  await page.getByRole('button', { name: 'Let’s explore' }).click();
  await expect(page.locator('#greeting img')).toHaveCount(0);
  await expect(page.locator('#greeting')).toContainText('<img');
  await page.locator('#name-open').click();
  await page.locator('#skip-name').click();
  await expect(page.locator('#greeting')).toHaveText('Hello, traveler.');
});
