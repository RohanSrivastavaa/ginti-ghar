// A household as a printed census schedule: the 40 items of the gazette in their order,
// under their official titles, one block per person, on A4. A household goes in and a
// whole HTML page comes out, with its styles inside it, so it opens and prints with no
// connection. It carries no emblem or logo, and every person's page says it is a practice
// copy, so it is never taken for the official form.
import { FIELDS, needsReview, looksWrong, maskAadhaar } from './schema.js';

// The title of each item as printed in the gazette (S.O. 4505(E), 14 Aug 2026; see QUESTIONS.md).
export const TITLES = [
  'Name of the person',
  'Relationship to head',
  'Sex',
  'Date of Birth and Age (in completed years)',
  'Current Marital Status',
  'Age at Marriage (in completed years)',
  'Spouse Name',
  'Nationality as declared',
  'Religion',
  'Scheduled Caste (SC)/ Scheduled Tribe (ST)/Caste',
  "Father's Particulars",
  "Mother's Particulars",
  'Disability',
  'Mother Tongue and other languages known',
  'Literacy and digital literacy status',
  'Status of attendance in educational institution',
  'Highest educational level attained and Stream/Discipline',
  'Worked any time during last year',
  'Category of economic activity',
  'Occupation',
  'Nature of industry, trade or service',
  'Class of worker',
  'Non-economic activity (for marginal, semi-marginal and non-worker)',
  'Seeking or available for work (for marginal, semi-marginal and non-worker)',
  'Travel to place of work',
  'Birth place',
  'Place of last residence',
  'Reason for migration',
  'Duration of stay in this village/town since last migration',
  'Permanent Residential Address',
  'Number of children surviving at present (for currently married, widowed, divorced and separated women only)',
  'Number of children ever born alive (for currently married, widowed, divorced and separated women only)',
  'Number of children born alive during last one year (for currently married women only)',
  'Place of Covid-19 Vaccination',
  'Total number of Bank Accounts',
  'Mobile Number (if available)',
  'Aadhaar Number (if available)',
  'Voter ID Number (if available)',
  'Passport Number (if Indian Passport holder)',
  'Availability of Driving License',
];

export const FOOTER = 'Practice visit with made-up data. Not an official census record.';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const escape = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const filled = (v) => v !== null && v !== undefined && String(v).trim() !== '';

// A passed class below 11, or pre-primary. What is in brackets is being studied, not passed.
const belowClass11 = (level) => {
  const passed = String(level ?? '').split('(')[0];
  const found = passed.match(/\bclass\s*(\d{1,2})\b/i);
  return /\bpre-?\s?primary\b/i.test(passed) || (Boolean(found) && Number(found[1]) < 11);
};
// The stream (17b) is optional on the sheet, so schema.js gives it no `when`. The gazette asks
// it with 17a, and only of someone who has passed class 11 or above, so the schedule does too.
const educationLevel = FIELDS.find((f) => f.key === 'education_level');
const ITEMS = FIELDS.map((f) => (f.key === 'education_stream' ? { ...f, when: (p) => educationLevel.when(p) && !belowClass11(p.education_level) } : f));

// A question that is not asked of this person shows as not applicable, in grey. An answer
// that is there anyway still shows, as it does on the sheet: the schedule hides nothing.
export const notApplicable = (person, field) => Boolean(field.when) && !field.when(person) && !filled(person[field.key]);

// One answer as written on the schedule. An answer is red exactly when it is red on the sheet:
// the app was not sure of it, or a number has the wrong count of digits. It says "to check" in
// words too, so it still shows on a black and white printer.
function answer(person, field) {
  if (notApplicable(person, field)) return '<span class="na">not applicable</span>';
  const value = field.key === 'aadhaar' ? maskAadhaar(person[field.key]) : person[field.key];
  const text = filled(value) ? escape(value) : '<span class="blank">–</span>';
  const red = needsReview(person, field.key) || looksWrong(field, person[field.key]);
  return red ? `<span class="check">${text} <b>to check</b></span>` : text;
}

// An item with one field shows the answer alone. An item with more (date of birth and age,
// mother tongue and other languages) names each part, side by side, so a person fits on one page.
function item(person, q) {
  const fields = ITEMS.filter((f) => f.q === q);
  const na = fields.every((f) => notApplicable(person, f));
  const cell = na || fields.length === 1
    ? answer(person, fields[0])
    : fields.map((f) => `<span class="part"><i>${escape(f.label)}:</i> ${answer(person, f)}</span>`).join('');
  return `<tr${na ? ' class="na"' : ''} data-q="${q}"><th scope="row">${q}</th><td>${escape(TITLES[q - 1])}</td><td>${cell}</td></tr>`;
}

// Who the person is sits in the table's head and the practice line in its foot. A person whose
// answers run onto a second page has both printed again there, so every page says whose answers
// they are and that it is not an official record.
function personBlock(person, index, count) {
  const mark = person.approved ? '<span class="approved">✓ Approved</span>' : '<span class="pending">Not approved yet</span>';
  return `<section class="person">
<table><colgroup><col class="no"><col class="title"><col></colgroup>
<thead><tr class="who"><th colspan="3"><div><span role="heading" aria-level="2">Person ${index + 1} of ${count}${filled(person.name) ? ` · ${escape(person.name)}` : ''}</span>${mark}</div></th></tr>
<tr><th>No.</th><th>Item</th><th>Answer</th></tr></thead>
<tbody>${TITLES.map((_, i) => item(person, i + 1)).join('')}</tbody>
<tfoot><tr><td colspan="3" class="footer">${FOOTER}</td></tr></tfoot></table>
</section>`;
}

const STYLE = `
@page { size: A4; margin: 10mm 12mm; }
* { box-sizing: border-box; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0 auto; max-width: 210mm; padding: 16px; background: #fff; color: #111; font: 8.5pt/1.25 system-ui, -apple-system, 'Segoe UI', 'Noto Sans', sans-serif; }
header { border: 1.5pt solid #111; padding: 8px 10px; margin-bottom: 10px; }
header p { margin: 0; }
.org { font: 700 13pt/1.2 Georgia, 'Times New Roman', serif; letter-spacing: 0.08em; text-transform: uppercase; }
.form { font: 700 11pt/1.3 Georgia, 'Times New Roman', serif; }
.note { color: #444; font-size: 8pt; }
.practice { margin-top: 6px; padding: 3px 6px; border: 1pt dashed #111; font-weight: 600; text-align: center; }
dl { display: grid; grid-template-columns: repeat(6, auto); gap: 0; margin: 8px 0 0; border-top: 0.5pt solid #777; }
dl div { padding: 4px 6px 0 0; }
dt { color: #444; font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.04em; }
dd { margin: 0; font-weight: 600; min-height: 1.3em; overflow-wrap: anywhere; }
.approved { flex: none; white-space: nowrap; color: #0a6b2d; font-size: 9pt; }
.pending { flex: none; white-space: nowrap; color: #555; font-size: 9pt; font-weight: 400; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
col.no { width: 9mm; }
col.title { width: 57%; }
th, td { border: 0.5pt solid #888; padding: 1.5px 5px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
thead th { white-space: nowrap; background: #eee; font-size: 7.5pt; text-transform: uppercase; letter-spacing: 0.04em; }
tbody th { text-align: center; }
tr.who th { border: 0; background: none; padding: 0 0 4px; font-size: 10.5pt; white-space: normal; text-transform: none; letter-spacing: 0; }
.who div { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
tr { break-inside: avoid; page-break-inside: avoid; }
td:last-child { font-weight: 600; }
.part { display: inline-block; margin-right: 12px; }
.part i { color: #555; font-weight: 400; font-style: normal; }
.na, tr.na td, tr.na th { color: #999; font-weight: 400; font-style: italic; }
.blank { color: #999; }
.check { color: #c00; }
.check b { border: 1pt solid #c00; border-radius: 3px; padding: 0 3px; font-size: 7.5pt; text-transform: uppercase; white-space: nowrap; }
.footer { margin: 4px 0 18px; color: #444; font-size: 8pt; text-align: center; }
td.footer { border: 0; padding: 4px 0 0; font-weight: 400; }
.person { margin-bottom: 18px; }
@media print { body { padding: 0; max-width: none; } header { padding: 6px 8px; margin-bottom: 6px; } th, td { padding-top: 1px; padding-bottom: 1px; } .person { padding: 0 1px; } .person + .person { break-before: page; page-break-before: always; } }
@media (max-width: 520px) { body { padding: 12px; font-size: 10pt; } dl { grid-template-columns: repeat(2, 1fr); } col.title { width: 45%; } }
`;

// `date` is the day the schedule is made. House, building and block are as the enumerator
// entered them; any left empty stay as blank boxes to fill by hand.
export function scheduleHtml({ house, building, block, persons = [], enumerator, date = new Date() }) {
  const day = `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
  const facts = [['House no.', house], ['Building no.', building], ['Block', block], ['Date', day], ['Enumerator', enumerator], ['Persons', String(persons.length)]];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Household schedule${filled(house) ? ` · House ${escape(house)}` : ''}</title><style>${STYLE}</style></head>
<body><header>
<p class="org">Census of India 2027</p>
<p class="form">Population Enumeration · Household Schedule</p>
<p class="note">Items and titles as notified in the Gazette of India, S.O. 4505(E), 14 August 2026.</p>
<dl>${facts.map(([name, value]) => `<div><dt>${name}</dt><dd>${escape(value)}</dd></div>`).join('')}</dl>
<p class="practice">${FOOTER}</p>
</header>
${persons.length ? persons.map((p, i) => personBlock(p, i, persons.length)).join('\n') : `<p class="footer">${FOOTER}</p>`}
</body></html>`;
}
