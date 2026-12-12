import test from 'node:test';
import assert from 'node:assert/strict';
import { setLanguage, language, t } from '../public/i18n.js';

test('the language picked last is the one shown, even when an earlier pick loads more slowly', async () => {
  const real = globalThis.fetch;
  const slow = { hi: 300, pa: 10 };
  globalThis.fetch = (url) => {
    const code = String(url).match(/lang\/(\w+)\.json/)[1];
    return new Promise((done) => setTimeout(() => done({ ok: true, json: async () => ({ micDenied: `(${code})` }) }), slow[code]));
  };
  try {
    await Promise.all([setLanguage('hi'), setLanguage('pa')]);
    assert.equal(language(), 'pa');
    assert.equal(t('micDenied'), '(pa)');
  } finally {
    globalThis.fetch = real;
    await setLanguage('en');
  }
});
