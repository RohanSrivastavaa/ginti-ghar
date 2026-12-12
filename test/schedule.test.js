import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { FIELDS, requiredFor } from '../public/schema.js';
import { scheduleHtml, TITLES, FOOTER } from '../public/schedule.js';

// Made-up members, chosen so that each `when` rule in schema.js says no for at least one of them.
const HEAD = { id: 'p1', name: 'Ramesh Kumar', relation: 'head', sex: 'male', age: '52', marital_status: 'currently married', work_status: 'main worker', last_residence: 'Kanpur', approved: true };
const WIFE = { id: 'p2', name: 'Sunita Devi', relation: 'wife', sex: 'female', age: '47', marital_status: 'currently married', work_status: 'non-worker', literate: 'yes' };
const SON = { id: 'p3', name: 'Amit', relation: 'son', sex: 'male', age: '19', marital_status: 'never married', work_status: 'marginal worker', last_residence: 'always lived here' };
const GRANDMOTHER = { id: 'p4', name: 'Kamla Devi', relation: 'mother', sex: 'female', age: '74', marital_status: 'widowed', work_status: 'non-worker', attending: 'never attended', literate: 'no' };
const CHILD = { id: 'p5', name: 'Pinky', relation: 'granddaughter', sex: 'female', age: '5', marital_status: 'never married' };
const FAMILY = [HEAD, WIFE, SON, GRANDMOTHER, CHILD];

const page = (persons, extra = {}) => scheduleHtml({ house: '12', building: '4', block: '7', persons, enumerator: 'Neha Joshi', date: new Date(2026, 11, 13), ...extra });
const blocks = (html) => html.split('<section class="person">').slice(1);
// Each item row of one person's block: its number, whether it is greyed out, and its answer cell.
const rows = (block) => [...block.matchAll(/<tr( class="na")? data-q="(\d+)"><th scope="row">\d+<\/th><td>(.*?)<\/td><td>(.*?)<\/td><\/tr>/g)]
  .map(([, na, q, title, answer]) => ({ q: Number(q), na: Boolean(na), title, answer }));
const row = (person, q) => rows(blocks(page([person]))[0]).find((r) => r.q === q);

test('the titles are the 40 official titles listed in QUESTIONS.md, in order', () => {
  const doc = fs.readFileSync(new URL('../QUESTIONS.md', import.meta.url), 'utf8');
  const official = doc.split('## The official titles')[1].match(/^\d+\. .+$/gm).map((line) => line.replace(/^\d+\. /, ''));
  assert.equal(official.length, 40);
  assert.deepEqual(TITLES, official);
});

test('every one of the 40 items appears once for each person, in order, under its official title', () => {
  const html = page(FAMILY);
  assert.equal(blocks(html).length, FAMILY.length);
  for (const block of blocks(html)) {
    const items = rows(block);
    assert.deepEqual(items.map((r) => r.q), TITLES.map((_, i) => i + 1));
    assert.deepEqual(items.map((r) => r.title), TITLES.map((title) => title.replaceAll("'", '&#39;')));
  }
});

test('an item is not applicable exactly when schema.js asks none of its questions of that person', () => {
  for (const person of FAMILY) {
    const asked = new Set(requiredFor(person).map((f) => f.key));
    for (const r of rows(blocks(page([person]))[0])) {
      const fields = FIELDS.filter((f) => f.q === r.q);
      const expected = fields.every((f) => !f.optional && !asked.has(f.key));
      assert.equal(r.na, expected, `${person.name}, item ${r.q}`);
      assert.equal(r.answer === '<span class="na">not applicable</span>', expected, `${person.name}, item ${r.q}`);
    }
  }
});

test('the questions for women, workers, movers, adults and those seven or older are greyed out for everyone else', () => {
  const na = (person) => rows(blocks(page([person]))[0]).filter((r) => r.na).map((r) => r.q);
  assert.deepEqual(na(HEAD), [23, 24, 31, 32, 33]);
  assert.deepEqual(na(WIFE), [19, 20, 21, 22, 25, 28, 29]);
  assert.deepEqual(na(SON), [6, 7, 28, 29, 31, 32, 33]);
  assert.deepEqual(na(GRANDMOTHER), [19, 20, 21, 22, 25, 28, 29, 33]);
  assert.deepEqual(na(CHILD), [6, 7, 15, 19, 20, 21, 22, 23, 24, 25, 28, 29, 31, 32, 33, 38, 40]);
});

test('a part of an item that does not apply is greyed out on its own, next to the parts that do', () => {
  const { answer } = row(SON, 27);
  assert.match(answer, /Lived before:<\/i> always lived here/);
  assert.match(answer, /That place was:<\/i> <span class="na">not applicable<\/span>/);
});

test('an answer that is there for a question that does not apply still shows, so the schedule hides nothing', () => {
  const { na, answer } = row({ ...SON, spouse_name: 'Priya' }, 7);
  assert.equal(na, false);
  assert.equal(answer, 'Priya');
});

test('an answer the app was not sure of is marked to check, in red and in words', () => {
  const person = { ...WIFE, age: '74', review: ['age'] };
  assert.match(row(person, 4).answer, /<span class="check">74 <b>to check<\/b><\/span>/);
  assert.equal(row(person, 9).answer.includes('to check'), false);
  assert.equal(row(WIFE, 4).answer.includes('to check'), false);
});

test('an approved member is marked approved, and one not yet approved says so', () => {
  const [head, wife] = blocks(page([HEAD, WIFE]));
  assert.match(head, /✓ Approved/);
  assert.doesNotMatch(head, /Not approved yet/);
  assert.match(wife, /Not approved yet/);
  assert.doesNotMatch(wife, /✓ Approved/);
});

test('an Aadhaar number shows only its last four digits', () => {
  const html = page([{ ...HEAD, aadhaar: '234567890124' }]);
  assert.match(html, /XXXX XXXX 0124/);
  assert.doesNotMatch(html, /234567890124/);
});

test('every value from the household is escaped, so none of it can become markup', () => {
  const bad = '<script>alert(1)</script>"\'&';
  const html = page([{ ...HEAD, name: bad, religion: bad, review: ['religion'] }], { house: bad, building: bad, block: bad, enumerator: bad });
  assert.doesNotMatch(html, /<script/);
  assert.doesNotMatch(html, /"'&</);
  assert.ok(html.split('&#60;script&#62;alert(1)&#60;/script&#62;&#34;&#39;&#38;').length - 1 >= 7);
});

test('the header gives the house numbers as entered, the date and the enumerator', () => {
  const html = page(FAMILY);
  for (const [name, value] of [['House no.', '12'], ['Building no.', '4'], ['Block', '7'], ['Date', '13 Dec 2026'], ['Enumerator', 'Neha Joshi'], ['Persons', '5']]) {
    assert.match(html, new RegExp(`<dt>${name}</dt><dd>${value}</dd>`));
  }
  assert.match(html, /Census of India/);
  assert.match(html, /Population Enumeration/);
  assert.match(html, /<title>Household schedule · House 12<\/title>/);
});

test('every person ends with the line that says this is a practice copy, not an official record', () => {
  for (const block of blocks(page(FAMILY))) assert.ok(block.includes(FOOTER));
  assert.ok(page([]).includes(`<p class="footer">${FOOTER}</p>`));
});

test('the schedule loads nothing from outside the page and carries no emblem or logo, so it prints with no connection', () => {
  const html = page(FAMILY);
  assert.doesNotMatch(html, /https?:|<img|<svg|<link|<script|url\(/i);
});
