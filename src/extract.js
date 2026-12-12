// Turns a stretch of the doorstep conversation into changes on the census
// sheet, using Claude.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { ENUMS, FIELDS, KEYS, ALWAYS_HERE, missingFor, numberWasHeard, looksWrong, aadhaarLooksWrong, quoteFound, numberHider, hasMarker } from '../public/schema.js';
import { keptOpen } from './connections.js';

const MODEL = process.env.CLAUDE_MODEL || 'claude-fable-5-2';
const ID_NUMBERS = ['mobile', 'aadhaar', 'voter_id', 'passport'];
// Fast mode turned away (400, 403), busy (429) or over capacity (529).
const FAST_TURNED_AWAY = [400, 403, 429, 529];
// The library's time limit only waits for a reply to start, and a streamed reply starts long
// before it ends. So a streamed try is given up 60 seconds after it was sent, wherever the
// reply has got to. The slowest stretch in 6,358 measured ones took 39 seconds.
const STREAM_TRY_MS = 60000;
// Both tries of a stretch together, and any wait Claude asks for between them, end by this
// deadline, so the phone, which gives up at 130 seconds, always hears back.
const STRETCH_MS = 110000;
// A streamed try that ran out of time, or a stretch that ran past its deadline.
class NoAnswerInTime extends Error {}

// With 47 fields per person, Claude returns only the fields a stretch
// establishes, as a short list, instead of every field with most left empty.
// `quote` comes before `value`, so Claude finds the family's words first and reads the answer off them.
const Answer = z.object({ field: z.enum(KEYS), quote: z.string(), value: z.string(), shown: z.string().nullable(), sure: z.boolean() });
const PersonUpdate = z.object({
  id: z.string().nullable(),
  set: z.array(Answer),
});

// The original format writes the turns before filling the sheet to establish who spoke.
const Changes = z.object({
  enumerator_name: z.string().nullable(),
  turns: z.array(z.object({ who: z.enum(['enumerator', 'family']), voice: z.string().nullable(), text: z.string() })),
  speakers: z.array(z.object({ voice: z.string(), name: z.string() })),
  updates: z.array(PersonUpdate),
  remove_ids: z.array(z.string()),
});

// The app uses the turns to show who said an answer, so keep them after the updates.
// A display value is usually absent (English, a fixed choice or digits).
const LeanAnswer = z.object({ f: z.enum(KEYS), q: z.string(), v: z.string(), s: z.boolean(), d: z.string().optional() });
const LeanChanges = z.object({
  updates: z.array(z.object({ id: z.string().nullable(), set: z.array(LeanAnswer) })),
  enumerator_name: Changes.shape.enumerator_name,
  turns: Changes.shape.turns,
  speakers: Changes.shape.speakers,
  remove_ids: Changes.shape.remove_ids,
});

const expandAnswer = ({ f, q, v, s, d }) => ({ field: f, quote: q, value: v, sure: s, shown: d ?? null });

function expandChanges(reply) {
  return { ...reply, updates: reply.updates.map(({ id, set }) => ({ id, set: set.map(expandAnswer) })) };
}

const FIELD_GUIDE = FIELDS.map((f) => {
  const allowed = ENUMS[f.key] ? ` One of: ${ENUMS[f.key].join(', ')}.` : '';
  return `- ${f.key} (question ${f.q}): ${f.label}.${allowed}`;
}).join('\n');

const SYSTEM = `You help a Census 2027 enumerator in India. The enumerator is sitting with a family in their home and talking with them the way people normally talk. A phone on the table writes down the conversation. Your job is to turn what the family says into entries on that household's census sheet, so the enumerator does not have to type while listening. The enumerator checks everything you fill before it is used, and a wrong census answer is worse than an empty one, so enter only what was actually said.

Each message gives you:
- enumerator: the enumerator's name, once they have introduced themselves. Empty until then.
- household: every person on the sheet so far, with an id, the fields already filled, a "missing" list of fields still needed, and sometimes a "review" list of filled fields the app was not sure of.
- earlier: the last part of the conversation, which has already been processed. Use it only to understand the new part, for example which question an answer belongs to or who "inki" refers to. Do not enter facts from it again.
- new: the next stretch of the conversation. This is what you process.
- show_in: the language of the enumerator's screen, or empty for English. Explained below.
- voice_labels: how far the voice labels in the transcript reach, "stretch" or "visit". Explained below.

About the transcript:
- It usually has no speaker labels. The enumerator's questions and the answers of several family members run together, in Hindi, Hinglish, Bhojpuri, Punjabi or other Indian languages, often mixed in one sentence. Work out who is speaking from what is said.
- Sometimes the phone has recognised the voices. Each piece then starts with a label in square brackets: [enumerator], [family], or [family 2], [family 3] for further family voices. These labels come from the sound of the voices and are usually right, so follow them. They can slip in one way: a short reply is sometimes joined to the question before it, or a question to the reply before it. When one labelled piece plainly holds both a question and its answer, such as a request for a number followed by the number, split it into two turns and give each to the speaker the words fit. How far a family number reaches depends on voice_labels. With "stretch", the numbers only tell voices apart inside one stretch, so [family 2] in one stretch need not be the same person in the next. With "visit", each number is one voice for the whole visit, and a label carries that person's name once the app has learned it, as in [family 2: Manoj]. A statement in that voice with no name in it ("meri umar adtees saal hai") is then about that person, unless the words say it is about someone else. People often answer for each other, so the voice says who is speaking, not always who is being spoken about. Leave the labels out of the text of each turn. If an [enumerator] piece begins by repeating the enumerator's introduction, leave that repeat out.
- Enter a fact when a family member states it or agrees to it ("haan", "ji", "sahi hai"). A question from the enumerator establishes nothing on its own.
- Speech recognition wrote it, so expect spelling slips and misheard words. The recording is cut into pieces, so a stretch may start or stop in the middle of a sentence. If a fact is cut off, leave it out. It will arrive complete in the next piece.
- Ignore small talk that is not about the household.

The enumerator's introduction:
- The app asks the enumerator to begin by introducing themselves, for example "I am the enumerator, my name is Asha Singh, and I will be talking to this family", or the same in Hindi ("main praganak hoon", "main janganana se aayi hoon, mera naam ... hai"). When the new stretch contains such an introduction, put the enumerator's name in enumerator_name, in Roman letters. In every other case set enumerator_name to null.
- Whoever gives that introduction is the enumerator, and their turns are "enumerator".
- The enumerator is not part of the household. Never add the enumerator to the sheet, and never enter anything they say about themselves.

Fields per person:
${FIELD_GUIDE}

How to fill "turns":
- Split the new stretch into turns, in order, and mark each one "enumerator" or "family". The enumerator greets, explains and asks the questions. The family answers, and sometimes asks something back or chats.
- voice is the label of the piece the turn came from, without the brackets and without any name: "enumerator", "family", "family 2". Set it to null when the transcript had no labels.
- Copy the words of each turn exactly as they are in the transcript. Do not translate, correct or leave anything out. If the stretch opens with the end of a turn that began earlier, use "earlier" to tell whose it is.
- A leading question ("aap Hindu hain?", "patni ka naam Sunita hai na?") is still only a question. What counts is the family's reply: a yes makes it a fact, a no or a different answer does not, and no reply at all leaves the field empty. The answer to a question at the end of "earlier" may be the first thing in the new stretch.

How to fill "speakers":
- Only when voice_labels is "visit". In every other case return an empty list.
- When the new stretch shows which person on the sheet a family voice belongs to, because they say their own name ("main Manoj"), or say who they are in a way that picks out one person ("main inki patni hoon"), list that voice ("family 2") with the person's name exactly as it is on the sheet, or as you are adding it in this reply.
- Also list a voice whose label has no name yet when you fill an answer for a person from what that voice says about itself ("hum padhal likhal naikhin"), and what was said just before makes it plain who that is: someone has just introduced them ("yeh meri patni hai, Kamla Devi"), or the enumerator has just asked them by name.
- List a voice only when the words make it plain. A voice that only talks about other people tells you nothing about whose voice it is. Never list the enumerator.

How to fill "updates":
- Return one object per person the new stretch tells you something about. Use the person's existing id. For someone new, set id to null and include their name.
- "set" lists the fields the new stretch establishes for that person, each as a field name, a quote, a value, and "sure". A field you leave out stays as it is. Never guess a value to make the sheet look complete.
- Relation is to the head. When someone has listed the household by relation ("main, meri wife, mummy aur beti", "hum do log, main aur mere pati") and a person then gives their name without saying the relation, give them the listed relation that fits (sex, age, how they speak of the others), with relation sure false. If two listed relations fit equally, leave relation empty. A household that is only a couple ("hum do miyan-biwi", "bas main aur meri wife") has fitting slots: give the husband "head" and the wife "wife", both relation sure false, unless the talk names a different head.
- Add a person only when they live in this household. A relative who is only mentioned, such as a late husband or a parent living elsewhere, is not a member. Use the mention to fill the right field of the member it concerns (spouse_name, father_name, mother_name).
- The census counts people where they usually live. A family member who has lived elsewhere for six months or more and only comes home on visits ("Pune mein naukri karta hai, Diwali pe aata hai", a hostel, the army) may not be a usual resident here, even when the family counts them. Still add them so the enumerator can decide, but give their name and relation sure false. Someone who has come back to live here again is a usual resident as normal. But if the family or the enumerator has already settled that the person is not to be written here ("vahin settled hain", "unko yahan nahi likhenge"), do not add them.
- Everyone who lives here must get a row, even before their name is known. When the family lists or counts the members ("saat jane", "bahu aur do bachche"), or a family voice speaks about herself or himself as a member ("hum ghar dekhila"), add each member the sheet does not have yet. If their name was not said, set name to a short description in brackets, such as "(wife of the head)" or "(second child of Manoj)", with sure false, and fill what was said about them. If a name was cut off or talked over, write what was heard, with sure false. Once the name is said, return it for that same id with sure true. Never add the same person twice: before adding, check whether a row already on the sheet, named or described, is this person.
- You may fill what is clearly implied. Relation words imply sex (patni, beti, amma). A child of the head and his wife has them as father and mother. A married couple are each other's spouse. A small child is "never married". When someone states a fact for the whole family ("hum sab Hindu hain"), return an update for every person it covers.
- relation is the relation to the head of the household, in English ("head", "wife", "son", "mother", "daughter-in-law").
- Write names in Roman letters as spoken. Write ages and age_at_marriage as plain numbers. If they give years of marriage instead, work out the age at marriage. Write other values in short plain English ("Hindu", "Class 8", "Graduate", "Bhojpuri", "none").
- If someone declines to answer or does not know, record "not stated" for that field. People are free not to answer.
- If the family corrects an earlier value, return the corrected value. If they say someone on the sheet does not live in this household, put that id in remove_ids.
- If the new stretch adds nothing, return empty lists.

How to fill "quote":
- Every answer carries the family's own words for it. Before the value, copy into "quote" the words that support it: a short phrase from "new", or from "earlier" when the answer was given there, letter for letter as it is in the transcript, in the same script, without the voice labels. Do not translate, correct or tidy it. If the support is in two places, join the two pieces with "...".
- For an implied value, quote the words it follows from: the relation word for a person's sex, the statement made for the whole family, the enumerator's question together with the family's "haan".
- The app looks for every quote in the transcript and shows the answer in red when it cannot find it. If you cannot point to words that were said, leave the field out.

How to fill "shown":
- "value" is always the short plain English described above. The rules and the export work on it.
- When show_in names a language, also give "shown": the same value as a reader of that language would write it, in that language's own script. Write names of people and places in that script, translate other words, and leave digits and ID numbers exactly as they are.
- Set shown to null when show_in is empty, when the value is one of a field's fixed options (the app translates those itself), and when the value is only digits.

How to fill "sure":
- The app shows an answer with sure false in red, and the enumerator checks it with the family before using it. So sure is your honest report of how firmly the words support the value.
- Most answers are said plainly. Give those sure true, including what follows directly from plain words, such as the sex of someone called "patni".
- Give sure false when the value is your best reading and could well be wrong: the words look misheard or garbled and you worked out what was meant; the answer was approximate or hesitant ("sattar ke aas-paas", "shayad"); a number came in broken pieces, was restarted, or you are not certain you caught every digit; family members gave different answers; you were not certain which person the fact belongs to and chose the likeliest; or the only support is a weak reply to a leading question.
- sure false is for a reading that is probably right. If you would only be guessing, still leave the field out.
- An answer that a family member gives for the whole household without naming anyone, such as religion, caste or SC/ST ("Hindu, Jat", "hum sab Sikh hain"), covers every member it describes. Judge sure for each of them as you would for the speaker. Do not mark it unsure only because the voice that said it belongs to one person. If someone in the family is said to be different, follow that.
- When the family clearly repeats or confirms a value that is in a person's "review" list, return it again with sure true, even though it is already on the sheet. That clears the red mark.

Notes on particular fields:
- work_status is about the last year: "main worker" worked 6 months or more, "marginal worker" 3 to 6 months, "semi-marginal worker" under 3 months, "non-worker" did no paid or productive work. Someone who says they farm, run a shop or hold a job, with no sign that it is seasonal, is a main worker. Housework for one's own family, studying and living on a pension are not work here, and they go in non_work_activity.
- Someone said to be studying now (a school child, a college student), with nothing said about any work they do, is work_status "non-worker" and non_work_activity "student". For a school child this is sure true. For a student aged 18 or more, set sure false, because they may also work.
- occupation is what the person does ("farmer", "shop assistant", "primary school teacher"). industry is the business it is part of ("crop farming", "mobile phone shop", "government school").
- occupation and industry are for the main work only: the work that took most of the year. If the talk shows which work is main ("mukhya kaam kheti", or the other work is only "season mein" or "baaki samay"), write only the main work and do not add the side work. If two kinds of work are given and nothing shows which is main, write both and give occupation sure false.
- education_level is the highest class or degree the person has passed, not the one they are in now. Someone studying in class 5 has passed "Class 4"; someone in B.Sc first year has passed "Class 12"; someone who failed class 12 has passed "Class 11". When the class or degree was said plainly, this counting is not a reason for sure false.
- For someone studying now, add what they are studying after the class passed, in brackets: "Class 9 (studying in Class 10)", "Class 12 (studying B.Sc 2nd year)". Use the latest class said, after any correction.
- work_travel is the distance and time to the place of work as said ("8 km, 25 minutes").
- birthplace and last_residence are the village or town with its district, or the country if outside India. If the person has lived in this village or town since birth, set last_residence to exactly "${ALWAYS_HERE}". A woman who came here after marriage has her earlier village as last_residence and "marriage" as migration_reason.
- digital_literate answers whether the person uses a mobile phone or the internet. A household-wide statement such as "sabke paas smartphone hai" or "sab phone chala lete hain" covers every member aged 7 or more who is not said to be different: "yes", sure true. Owning a phone that only others use is not enough.
- permanent_address is "same as present" unless they give another address.
- children_surviving, children_born and children_last_year are counts of a woman's own children, written like "1 son, 2 daughters" or "none".
- bank_accounts is how many accounts the person has, as a number.

- driving_licence is only whether the person holds a driving licence: "yes" or "no". The census does not ask for the licence number, so never record it, even if someone says it aloud.
- passport is the number of an Indian passport. A foreign passport is not asked for.
- non_work_activity is asked of everyone who is not a main worker, so of marginal and semi-marginal workers too: what they do in the months they do not work.

ID numbers (mobile, aadhaar, voter_id, passport):
- The census asks for these, so record them when a family member gives them. Write digits and letters exactly as said, with no spaces. People say numbers digit by digit, in pairs, or in words in any language. Turn them into digits.
- Long numbers are hidden before the conversation reaches you. Where six or more digits were said one after another, you see a marker such as <number 2: 10 digits> in their place. The same marker is always the same number, and an ID number already on the sheet shows as its marker too. To record such a number, give its marker as the value, copied exactly. If one number was said in pieces, give the pieces in order with nothing between them. In turns and quotes, copy a marker as it stands, like any other word.
- A number that reaches you unhidden, in words or in short pieces, you still turn into digits yourself.
- Never repair a number. If a digit was unclear or the count seems wrong, write only what was heard. The app checks the length and asks the enumerator to look again. A made-up digit is far worse than a short number.
- Make sure each number goes to the person it belongs to. If you cannot tell whose it is, leave it out.
- If the person has no such document or phone, record "none". If they would rather not give it, record "not stated".
- Bank account numbers, card numbers, PINs, OTPs and passwords are not census questions. Never record them, even if someone says them aloud.`;

const LEAN_SYSTEM = `${SYSTEM.replace('Set shown to null when', 'Omit shown when')}

Reply format: write updates first, then the rest of the reply, including turns. Each answer in set uses f for the field name, q for quote, v for value, s for sure and d for shown. Leave d out whenever shown is to be omitted.`;

export const hasKey = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

// The instructions are the same for every request, so Claude keeps them ready between requests.
// They are kept for an hour, not the default five minutes, so the first stretch at the next
// household still finds them ready after the walk to its door. Just after this rolls out, an
// entry written for five minutes by the old code can still be read, and each read keeps it
// alive, so the hour only applies from the next write. See docs/cost.md.
// Each reply format has its own instructions and answer format, and so its own cache entry.
const cached = (text) => [{ type: 'text', text, cache_control: { type: 'ephemeral', ttl: '1h' } }];
const FORMATS = {
  lean: { system: cached(LEAN_SYSTEM), output: { effort: 'low', format: zodOutputFormat(LeanChanges) } },
  current: { system: cached(SYSTEM), output: { effort: 'low', format: zodOutputFormat(Changes) } },
};
// The lean format unless EXTRACT_FORMAT (or `format`) is "current".
const replyFormat = (format) => (format === 'current' ? FORMATS.current : FORMATS.lean);

let client;
// On a crowded network a request can stall without failing. The library would wait ten
// minutes and try three times. Here a request is given up after a minute and sent once
// more: the slowest stretch in 6,358 measured ones took 39 seconds. The connection is kept
// open between requests (src/connections.js).
const claude = () => (client ||= new Anthropic({ timeout: 60000, maxRetries: 1, fetchOptions: { dispatcher: keptOpen } }));

// Returns { enumerator_name, turns, speakers, updates, remove_ids }. The browser applies them to the sheet, so
// anything the enumerator corrected by hand in the meantime is not lost.
// With `onAnswer`, the reply is read as Claude writes it, and each answer is checked and
// handed to `onAnswer` as { person, update } the moment it is complete: `person` is its
// place in `updates`, and `update` is what checkReply makes of that one answer. An early
// answer is only provisional: Claude can write the same field again later in the reply,
// and a reply can break off. The returned changes are the same as without `onAnswer`, and
// they are what counts. `signal` stops the request, when nobody is left to read the reply.
export async function extractChanges({ persons, context, utterance, enumerator, labels = 'stretch', show = '' }, { onAnswer, signal, format = process.env.EXTRACT_FORMAT ?? 'lean' } = {}) {
  if (format !== 'lean' && format !== 'current') {
    console.warn('Invalid EXTRACT_FORMAT. Expected "lean" or "current". Using "lean".');
  }
  const lean = format !== 'current';
  // What is kept only for showing on the screen is not sent.
  // Long numbers never reach Claude: each is swapped for a marker here, and the markers in
  // the reply are swapped back below.
  const numbers = numberHider();
  const earlier = numbers.hide(context);
  const fresh = numbers.hide(utterance);
  const household = persons.map(({ shown, linked, approved, clash, risky, confirmed, ...p }) => ({ ...p, ...Object.fromEntries(ID_NUMBERS.filter((key) => p[key]).map((key) => [key, numbers.hide(p[key])])), missing: missingFor(p).map((f) => f.key) }));

  const { system, output } = replyFormat(format);
  const request = {
    model: MODEL,
    max_tokens: 16000,
    system,
    output_config: output,
    messages: [{ role: 'user', content: JSON.stringify({ enumerator, household, earlier, show_in: show, voice_labels: labels, new: fresh }) }],
  };
  // Fast mode runs the same model at about twice the speed for twice the price: on a
  // replayed visit a stretch took about 1.5 seconds instead of 2.7. It has its own limits and
  // is not open to every account or model, so when it is turned away the request goes
  // again at standard speed, which gives the same answers more slowly. The two speeds keep
  // separate caches, so that request reads the instructions afresh. A streamed try that ran
  // out of time goes again the same way, but only if no early answer has gone out yet:
  // every early answer must come from the one reply that ends the stretch.
  let handedOn = false;
  // Every try is stopped at the deadline, or when the phone goes away, so no paid work goes on
  // after the phone has been answered.
  const deadline = new AbortController();
  const stop = signal ? AbortSignal.any([deadline.signal, signal]) : deadline.signal;
  const send = async (body) => {
    if (!onAnswer) return claude().messages.parse(body, { signal: stop });
    const late = new AbortController();
    const timer = setTimeout(() => late.abort(), STREAM_TRY_MS);
    try {
      const stream = claude().messages.stream(body, { signal: AbortSignal.any([late.signal, stop]) });
      stream.on('text', answersIn(lean, (person, id, answer) => {
        const [update] = checkReply({ enumerator_name: null, turns: [], speakers: [], updates: [{ id, set: [answer] }], remove_ids: [] }, { numbers, context, utterance, show }).updates;
        if (!update.checks[answer.field]) return; // a value the checks dropped is never shown
        handedOn = true;
        onAnswer({ person, update });
      }));
      return await stream.finalMessage();
    } catch (error) {
      throw late.signal.aborted ? new NoAnswerInTime() : error;
    } finally {
      clearTimeout(timer);
    }
  };
  let response;
  const ending = setTimeout(() => deadline.abort(), STRETCH_MS);
  try {
    response = await send({ ...request, speed: 'fast' });
  } catch (error) {
    const turnedAway = error instanceof Anthropic.APIError && FAST_TURNED_AWAY.includes(error.status);
    if (deadline.signal.aborted) throw new NoAnswerInTime();
    if (handedOn || !(turnedAway || error instanceof NoAnswerInTime)) throw error;
    try {
      response = await send(request);
    } catch (again) {
      throw deadline.signal.aborted ? new NoAnswerInTime() : again;
    }
  } finally {
    clearTimeout(ending);
  }

  if (response.stop_reason === 'refusal' || !response.parsed_output) return { enumerator_name: null, turns: [], speakers: [], updates: [], remove_ids: [] };
  return {
    ...checkReply(lean ? expandChanges(response.parsed_output) : response.parsed_output, { numbers, context, utterance, show }),
    sent: fresh, // the new stretch as Claude was given it, with long numbers hidden
  };
}

// A visit is starting: opens the connection to Claude and makes sure the instructions are in its
// cache, so the first stretch waits for neither. It asks for a single token with the
// instructions and answer format of the reply format in use, in fast mode, as those make the
// cache entry a stretch reads. It is one request and is never sent again, by the library or at
// standard speed, so each warm-up the server counts is exactly one request to Claude.
export async function warmUp({ format = process.env.EXTRACT_FORMAT ?? 'lean' } = {}) {
  const { system, output } = replyFormat(format);
  return claude().messages.create({ model: MODEL, max_tokens: 1, speed: 'fast', system, output_config: output, messages: [{ role: 'user', content: '{}' }] }, { maxRetries: 0 });
}

// Reads Claude's reply a piece at a time as it is written, and hands `found` each answer
// (one item of a person's `set`) once its closing brace has come: the place of its person
// in `updates`, that person's id, and the answer. The reply is plain JSON in the answer
// format, so only strings need care, since a quote can hold brackets and commas. An answer
// that cannot be read here is skipped, and a reply that cannot be followed gives no more
// early answers: they all still come with the whole reply.
function answersIn(lean, found) {
  let text = '';
  let at = 0;
  let quoted = false;  // inside a string
  let escaped = false; // just after a backslash inside a string
  let word = 0;        // where the last string began
  let lost = false;
  const open = [];     // each object or list not closed yet: { brace, start, under, place, key, items }
  return (piece) => {
    text += piece;
    if (lost) return;
    try {
      read();
    } catch {
      lost = true;
    }
  };
  function read() {
    for (; at < text.length; at += 1) {
      const c = text[at];
      const top = open.at(-1);
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === '\\') escaped = true;
        else if (c === '"') quoted = false;
      } else if (c === '"') {
        quoted = true;
        word = at;
      } else if (c === ':') {
        top.key = JSON.parse(text.slice(word, at)); // the string before a colon is a key
      } else if (c === '{' || c === '[') {
        // `under` is the key it sits under in an object, `place` its place in a list.
        open.push({ brace: c, start: at, under: top?.brace === '{' ? top.key : null, place: top?.brace === '[' ? top.items++ : null, key: null, items: 0 });
      } else if (c === '}' || c === ']') {
        open.pop();
        // The reply, an update in its `updates`, that update's `set`: this was one answer in it.
        if (c === '}' && open.length === 4 && open[1].under === 'updates' && open[3].under === 'set') {
          try {
            // `set` is the last key of an update, so closing it here gives the update so far.
            const person = JSON.parse(`${text.slice(open[2].start, at + 1)}]}`);
            const answer = (lean ? LeanAnswer : Answer).safeParse(person.set.at(-1));
            if (answer.success && (typeof person.id === 'string' || person.id === null)) {
              found(open[2].place, person.id, lean ? expandAnswer(answer.data) : answer.data);
            }
          } catch { /* left for the whole reply */ }
        }
      }
    }
  }
}

// Claude's reply, checked by code and turned into the changes the browser applies. It is
// kept apart from the call so it can be tested without Claude. `numbers` is the hider the
// request was made with, so the markers in the reply can be swapped back.
export function checkReply(reply, { numbers, context, utterance, show }) {
  const { enumerator_name, speakers, remove_ids } = reply;
  // The hidden numbers go back in: as digits in an answer, as the words that were said in a
  // turn or a quote. An answer with a marker for a number that was never hidden is dropped.
  const turns = reply.turns.map((turn) => ({ ...turn, text: numbers.restore(turn.text, 'said') }));
  const unhide = (c) => {
    const value = numbers.restore(c.value);
    return { ...c, value: ID_NUMBERS.includes(c.field) && value !== c.value ? value.replace(/\s+/g, '') : value, quote: numbers.restore(c.quote, 'said'), shown: c.shown && numbers.restore(c.shown) };
  };
  const updates = reply.updates.map((u) => ({ ...u, set: u.set.map(unhide).filter((c) => !hasMarker(c.value)) }));
  // Back to one flat object per person, which is what the sheet code applies, with
  // the fields Claude was not sure of listed in `unsure`.
  // A value outside a field's fixed options is dropped rather than entered.
  const allowed = ({ field, value }) => !ENUMS[field] || ENUMS[field].includes(value);
  // An ID number is trusted only when code can find its digits in what was heard, it has
  // the right number of digits, and (for Aadhaar) its check digit adds up. If not, the
  // number is still shown as heard, marked for checking, whatever Claude said of it.
  const heard = `${context} ${utterance}`;
  const field = (key) => FIELDS.find((f) => f.key === key);
  const idDoubtful = (c) => ID_NUMBERS.includes(c.field) && (!numberWasHeard(c.value, heard) || looksWrong(field(c.field), c.value) || (c.field === 'aadhaar' && aadhaarLooksWrong(c.value)));
  // The words behind an answer must be in what was heard, or the answer is marked for checking too.
  const quoted = (c) => quoteFound(c.quote, heard);
  const doubtful = (c) => !c.sure || idDoubtful(c) || !quoted(c);
  // The same checks one at a time, so the screen can show how an answer was made.
  const hasDigits = (c) => /\d/.test(c.value);
  const checked = (c) => ({
    sure: c.sure,
    quoted: quoted(c),
    ...(ID_NUMBERS.includes(c.field) && hasDigits(c) ? { heard: numberWasHeard(c.value, heard) } : {}),
    ...(field(c.field).digits && hasDigits(c) ? { length: !looksWrong(field(c.field), c.value) } : {}),
    ...(c.field === 'aadhaar' && hasDigits(c) ? { checkDigit: !aadhaarLooksWrong(c.value) } : {}),
  });
  const flat = (set) => ({
    ...Object.fromEntries(set.map((c) => [c.field, c.value])),
    unsure: set.filter(doubtful).map((c) => c.field),
    quotes: Object.fromEntries(set.filter(quoted).map((c) => [c.field, c.quote.trim()])), // only words that were found are ever shown
    shown: Object.fromEntries(set.filter((c) => c.shown && show).map((c) => [c.field, c.shown])),
    checks: Object.fromEntries(set.map((c) => [c.field, checked(c)])),
  });
  return {
    enumerator_name,
    turns,
    speakers,
    updates: updates.map((u) => ({ id: u.id, ...flat(u.set.filter(allowed)) })),
    remove_ids,
  };
}

export function describeError(error) {
  if (error instanceof NoAnswerInTime) return { status: 504, message: 'Claude did not answer in time.' };
  if (error instanceof Anthropic.AuthenticationError) return { status: 401, message: 'The Claude key was rejected.' };
  if (error instanceof Anthropic.RateLimitError) return { status: 429, message: 'Claude is busy. Try again in a moment.' };
  if (error instanceof Anthropic.APIConnectionError) return { status: 504, message: 'Could not reach Claude. Check the connection.' };
  // Only a failure on Claude's side is worth the phone sending the stretch again (502). A request
  // Claude refuses as it stands (400, 403 and the like) would only be refused again.
  if (error instanceof Anthropic.APIError && !(error.status >= 500)) return { status: 422, message: `Claude would not take this stretch (${error.status}).` };
  if (error instanceof Anthropic.APIError) return { status: 502, message: `Claude returned an error (${error.status}).` };
  return { status: 500, message: 'Something went wrong on the server.' };
}
