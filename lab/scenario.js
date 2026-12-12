// Made-up households for the lab. Claude writes a doorstep conversation from a short
// brief, then, in a separate call, writes the answer key: what the conversation itself
// establishes for each person, in the same form the app's sheet uses.
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { ENUMS, FIELDS, KEYS, ALWAYS_HERE } from '../public/schema.js';
import { ask } from './claude.js';

const REGIONS = [
  'a village in Ballia district, UP; the family speaks Bhojpuri among themselves and Hindi with the enumerator',
  'a small town in Patna district, Bihar; Hindi with some Magahi',
  'a lower-middle-class flat in East Delhi; heavy Hindi-English code-mixing, the young people use English words constantly',
  'a farming family near Ludhiana, Punjab; Punjabi at home, Hindi and Punjabi with the enumerator',
  'a village near Jaipur, Rajasthan; Hindi with Marwari words',
  'a migrant worker family from Jharkhand living in a Gurugram basti; Hindi',
  'a family in Indore, MP; plain Hindi',
  'a joint family in a Haryana village near Rohtak; Haryanvi-flavoured Hindi',
  'a Lucknow family; polished Hindi with Urdu words',
  'a family in Varanasi; Hindi with Bhojpuri',
];

const HARD_PARTS = [
  'one person answers for another who is present ("iski umar 14 hai")',
  'a family member corrects an earlier answer ("nahi nahi, 45 nahi, 54")',
  'the enumerator asks a leading question and the family says no and gives a different answer',
  'two family members talk over each other for a moment',
  'a small child interrupts with something irrelevant',
  'an elderly person is hard of hearing and the question is repeated',
  'someone refuses one question ("woh hum nahi batayenge")',
  'an age is given approximately ("pachas-pachpan ke aas-paas")',
  'a mobile number and an Aadhaar number are read out digit by digit or in pairs, one with a restart',
  'a relative who does not live here is mentioned (a son working in Surat, a late husband)',
  'a visiting guest is present and talks but is not a household member',
  'two members have similar names (Ramesh and Rakesh)',
  'years of marriage are given instead of age at marriage',
  'the TV is on and a line of TV dialogue is heard',
  'someone gives their occupation vaguely and is asked a follow-up',
  'a woman who moved here after marriage names her earlier village and district',
];

export function brief(random) {
  const pick = (list, n) => [...list].sort(() => random() - 0.5).slice(0, n);
  return {
    region: pick(REGIONS, 1)[0],
    size: 2 + Math.floor(random() * 6), // 2 to 7 people
    hard: pick(HARD_PARTS, 3 + Math.floor(random() * 3)),
    covers: random() < 0.5 ? 'identity, family, language, schooling and work' : 'most of the 40 questions, including migration, children and ID numbers',
  };
}

const FIELD_GUIDE = FIELDS.map((f) => `- ${f.key} (question ${f.q}): ${f.label}.${ENUMS[f.key] ? ` One of: ${ENUMS[f.key].join(', ')}.` : ''}`).join('\n');

const Script = z.object({
  enumerator: z.object({ name: z.string(), sex: z.enum(['male', 'female']) }),
  people: z.array(z.object({
    name: z.string().describe('as written on the sheet, Roman letters'),
    member: z.boolean().describe('false for a guest or anyone else speaking who is not a household member'),
    sex: z.enum(['male', 'female']),
    age: z.number().int(),
  })),
  lines: z.array(z.object({
    speaker: z.string().describe('"enumerator", one of the people\'s names exactly, or "TV"'),
    text: z.string(),
    overlap: z.boolean().describe('true if this line starts before the previous one has finished'),
  })),
});

const WRITER = `You write realistic test conversations for Ginti Ghar, an app that listens to a Census 2027 enumerator's doorstep conversation in India and fills the census sheet. The conversations are voiced by text-to-speech and used to measure the app honestly, so they must sound like real people, not a form being read out.

Rules:
- Start with the enumerator introducing themselves, for example "मैं जनगणना प्रगणक हूँ, मेरा नाम ... है, और मैं इस परिवार से बात करूँगा/करूँगी।" Then a natural conversation: greetings, people answering out of order, volunteering things, small talk, and the enumerator asking for what is missing.
- Write Hindi, Bhojpuri, Haryanvi, Marwari and Magahi in Devanagari, Punjabi in Gurmukhi, and English words in Roman letters exactly as people mix them. Write numbers as people say them, mostly as words ("बावन साल", "fifty-two"), sometimes as digits.
- Every ID number is made up. Aadhaar numbers must start with 1 (no real one does). Mobile numbers start with 9 and are obviously invented.
- Each line is a single person's turn, usually short. Keep to the length given in the brief.
- Include each of the hard parts in the brief naturally. Mark a line overlap=true only where someone really cuts in.
- A "TV" line is a short line of TV serial or news dialogue in the background.
- People list: everyone who speaks except the enumerator and the TV, with their real age and sex.`;

const Key = z.object({
  members: z.array(z.object({
    name: z.string(),
    answers: z.array(z.object({
      field: z.enum(KEYS),
      value: z.string(),
      unclear: z.boolean().describe('true when the conversation leaves this deliberately uncertain, so a careful listener would mark it for checking'),
    })),
  })),
});

const KEYER = `You are writing the answer key for a test of a census app. You get a doorstep conversation with the true speaker of every line. Write, for each household member, the census fields that the conversation establishes, exactly as a careful human enumerator who heard it all would fill them.

Fields and allowed values:
${FIELD_GUIDE}

Conventions (the app follows these too):
- Only household members. Guests, the enumerator, relatives living elsewhere and the dead are not members; a mention of them only fills fields like spouse_name, father_name, mother_name of a member.
- relation is to the head of household, in English ("head", "wife", "son", "mother", "daughter-in-law").
- Names in Roman letters as spoken. Ages and age_at_marriage as plain numbers (work out age at marriage from years married if needed). Other values in short plain English ("Hindu", "Class 8", "Graduate", "Bhojpuri", "none", "Farmer").
- Fill what plain words clearly imply: sex from relation words, a small child is "never married", a married couple are each other's spouse, a child of the head and his wife has them as father and mother, a statement for the whole family covers every member.
- A question alone establishes nothing; a "no" to a leading question establishes nothing unless another answer is given. A refusal is "not stated". The final, corrected value counts.
- last_residence is "${ALWAYS_HERE}" when the person has lived here since birth.
- ID numbers as digits exactly as said, no spaces. driving_licence is only "yes"/"no". Never record bank account numbers, PINs or OTPs.
- Leave out any field the conversation does not establish.`;

export async function write(b, maxChars = 6000) {
  const script = await ask({
    effort: 'medium',
    system: WRITER,
    user: `Brief:\n- Length: ${maxChars < 4000 ? '25 to 40' : '30 to 70'} lines, under ${maxChars} characters in all\n- Setting: ${b.region}\n- Household size: ${b.size} members (a guest may be extra)\n- Cover: ${b.covers}\n- Hard parts to include:\n${b.hard.map((h) => `  - ${h}`).join('\n')}`,
    format: zodOutputFormat(Script),
  });
  if (!script) return null;
  const transcript = script.lines.map((l, i) => `${i + 1}. [${l.speaker}] ${l.text}`).join('\n');
  const key = await ask({
    effort: 'high',
    system: KEYER,
    user: `People who speak (member=false means not a household member):\n${script.people.map((p) => `- ${p.name}, ${p.sex}, ${p.age}, member=${p.member}`).join('\n')}\n\nConversation:\n${transcript}`,
    format: zodOutputFormat(Key),
  });
  if (!key) return null;
  return { brief: b, ...script, key: key.members };
}
