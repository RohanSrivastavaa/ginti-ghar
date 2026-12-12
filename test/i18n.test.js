import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { EN, ENGLISH_ONLY, LANGS } from '../public/i18n.js';
import { FIELDS } from '../public/schema.js';

const read = (code) => JSON.parse(fs.readFileSync(new URL(`../public/lang/${code}.json`, import.meta.url)));
const blanks = (text) => (text.match(/\{\w+\}/g) || []).sort().join();
const wanted = Object.keys(EN).filter((key) => !ENGLISH_ONLY.includes(key));

test('English has a label and a question for every field', () => {
  for (const field of FIELDS) {
    assert.ok(EN[`f.${field.key}`], `label for ${field.key}`);
    assert.ok(EN[`q.${field.key}`], `question for ${field.key}`);
  }
});

test('there are 22 Indian languages besides English, each with a file', () => {
  assert.equal(LANGS.length, 23);
  for (const [code] of LANGS.slice(1)) assert.ok(read(code), code);
});

test('the hand-written languages are complete', () => {
  for (const code of ['hi', 'pa']) {
    assert.deepEqual(Object.keys(read(code)).sort(), [...wanted].sort(), code);
  }
});

test('every language keeps the blanks, such as {name}, that the English line has', () => {
  for (const [code] of LANGS.slice(1)) {
    const words = read(code);
    for (const [key, text] of Object.entries(words)) {
      assert.ok(key in EN, `${code} has a line the app does not use: ${key}`);
      assert.equal(blanks(text), blanks(EN[key]), `${code} ${key}`);
    }
    // A machine-translated file may leave some lines to English (the newest screens are
    // not translated yet), but most of the app has to be there.
    // The fixed answers ("o.…") are only translated in the hand-written languages so far.
    // The lines for consent, the family's exact words and approving a member (added 11 Dec 2026)
    // are in English, Hindi and Punjabi only, by choice, so they are not counted here.
    // So are the lines for a microphone that stopped and for an age typed without a number (12 Dec 2026),
    // and why the learned check turned an answer red ("r.…", also 12 Dec 2026, and written in Kannada too),
    // and printing the census schedule (12 Dec 2026).
    // And the line for a clip left out because it could not be turned into text in time (12 Dec 2026).
    const englishForNow = ['answerWords', 'consentTitle', 'consentSay', 'consentYes', 'consentNo', 'consentDeclined', 'consentAt', 'approve', 'approved', 'unapprove', 'approveCheck', 'approveFirst', 'heardOffline', 'micLost', 'micTapAgain', 'typeNumber', 'r.risky', 'r.edu_plain_studying', 'r.edu_course_year', 'r.two_works', 'r.one_language', 'r.name_one_word', 'r.long_value', 'r.other', 'printSchedule', 'clipLeftOut'];
    // So are the reasons an answer does not agree with another ("c.…") and the lines that
    // show how an answer was made ("w.…"), both added 12 Dec 2026.
    const core = wanted.filter((key) => !/^[ocw]\./.test(key) && !englishForNow.includes(key));
    assert.ok(Object.keys(words).length >= core.length * 0.75, `${code} is missing too many lines`);
  }
});
