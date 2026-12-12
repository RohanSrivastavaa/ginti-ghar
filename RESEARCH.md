# Research notes

Research and measurements gathered while building Ginti घर, with the source of each fact. Figures we measured ourselves are marked "measured".

Last updated 12 December 2026.

## The census

- **Workforce.** "Approximately 31 lakh enumerators and supervisors, along with over 1 lakh census functionaries, have been mobilized." The same note gives the outlay as ₹11,718.24 crore and calls Census 2027 India's first digital census, with mobile-based data collection. Source: Press Information Bureau, "Census 2027: India's First Digital Enumeration Exercise", 25 April 2026 ([PDF](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/apr/doc2026425856601.pdf)).
- **Questions.** 40 questions are notified for the population count. Source: Gazette of India, S.O. 4505(E), 14 August 2026 ([PDF](https://censusindia.gov.in/nada/index.php/catalog/47163/download/51410/GAZ_NOTIFICATION_15.pdf)). Our list is in `QUESTIONS.md`.
- **Dates.** House-to-house counting is reported to run from 1 December 2026 to 4 January 2027 in Uttar Pradesh, Punjab, Goa and the non-snow-bound parts of Uttarakhand, and from 25 January to 28 February 2027 in the rest of India. Source: news coverage of the Home Ministry's notifications.

## Other people who fill forms about households

- About 10.40 lakh ASHA health workers, and 13.31 lakh anganwadi workers in position on 31 July 2026. Source: news reports of government factsheets from August and September 2026.
- Survey teams build their forms in the open XLSForm standard (used by KoboToolbox and ODK). Those tools record audio but do not fill fields from speech.

## Open speech models

- **Swanada** ([code](https://github.com/hemanth/swanada), MIT). Hindi, Punjabi, eight other Indian languages and Indian English, in a 26 MB phone-sized model and a 186 MB larger one, with a browser build.
  - Measured by us through our own Claude step: from the large model's text, the sheet got 42 of the 52 answers the true words gave, and none wrong.
  - Built into our server (`src/speech.js`) as what turns speech into text when there is no Sarvam key. It reads a line of the demo visit in 0.4 to 0.8 seconds. Fed the first eight lines as a microphone, with Claude filling the sheet and no paid speech service at all, the app filled 32 answers for three people.
- **SraVaani 1.0** ([page](https://vaani.iisc.ac.in/models/sravaani), IISc and ARTPARK, MIT). About 430M parameters and 900 MB, covering 65 Indian languages and dialects including Hindi, Punjabi, Bhojpuri and Indian English. Its makers report word error of about 12% on Hindi, 20% on Punjabi and 28% on Bhojpuri. A server model.
- **Whisper-Hindi2Hinglish** ([write-up](https://oriserve.com/blog/oriserve-open-sources-india-focused-ai-speech-model-fine-tuned-on-whisper), Apache 2.0). A Whisper version tuned on noisy Indian-accented Hindi.
- **sherpa-onnx** ([code](https://github.com/k2-fsa/sherpa-onnx)). An open toolkit that runs speech models and speaker separation on Android and in the browser. We use it for voiceprints.
- **Bhashini** ([docs](https://bhashini.gitbook.io/bhashini-apis)). The government's language platform, with speech recognition for the 22 scheduled languages.

## Telling speakers apart with open tools, measured

Tried on our server with the open sherpa-onnx toolkit, on the 44 voiced lines made for the demo video (six voices: the enumerator, a grandfather, a grandmother, a son, a daughter-in-law and a child, 22 lines in two takes). No paid service was used.

- **Voiceprints.** A 28 MB model (3D-Speaker CAM++) heard one line from each person and then correctly identified the speaker in all 38 remaining clips. Clips of the same person scored at least 0.57 for similarity and clips of different people at most 0.48, so one cut-off separates them. A 40 MB model (NeMo TitaNet small) also got 38 of 38.
- **A visit in order.** Given only the enumerator's first line, and treating any voice that matched nobody as a new person, the 28 MB model found exactly six people and labelled all 22 lines correctly.
- **Short replies.** From only the loudest half second of each clip it still identified 22 of 22.
- **Speed.** About 0.1 second a clip on three server cores.
- **Pitch alone** identified only 12 of 22: the enumerator's pitch ranged from 137 to 215 Hz across his lines, which overlaps three other people. Voiceprints are needed.
- **In the app.** The server cuts each clip into turns and takes a voiceprint of every turn; the browser keeps one voice per person for the visit. Matched against the whole visit, this got 22 of 22 and found exactly six people, in about a quarter of a second a clip. Played into the app's microphone in a browser, all 22 lines again went to the right voice.
- **Next.** Relatives who sound alike, children, background noise and people talking over each other.

## Language models

- **Sarvam-30B and Sarvam-105B.** Open weights under Apache 2.0, for all 22 scheduled languages. They need a GPU workstation: on our 3-core server with no graphics card, a compressed version of Sarvam-30B took 20 seconds to 2 minutes an answer.
- **Claude models, measured by us** on six stretches of the scripted visit in `test/scripted-visit.js`: Opus 5.5 took 5.3 s a stretch, or 2.8 s in fast mode with the same answers; Sonnet 5.5 took 3.2 s and filled fewer answers; Haiku 5.5 took 6.6 s and filled the fewest.
- **Claude Fable 5.2, measured by us** by replaying the 20 stretches of a live run through each model three times in fast mode: Fable 5.2 filled the same 90 answers every time and took about 1.5 s a stretch; Opus 5.5 filled 86 to 88 and took about 2.0 s. Fable 5.2 also followed our rules more closely. The app uses Fable 5.2 unless `CLAUDE_MODEL` says otherwise.

## What one household costs, measured

One whole scripted household (5 people, 17 stretches of talk) through Fable 5.2 filled 173 answers, using 29,670 new input tokens, 6,112 written to the cache, 97,792 read from it and 8,655 output tokens. At Anthropic's published prices that is about $0.66 at standard speed and $1.33 in fast mode. Sarvam's speech to text is reported at about ₹30 per hour of audio and ₹45 with speaker labels.

## The test lab, measured

The lab tested 142 simulated households. Each has a scripted conversation and an answer key written separately from the script. Computer voices spoke the scripts for 26 households. The lab replays the script and the transcripts of recorded versions through the app's extraction code, a few turns at a time. The audio versions include clean speech, home noise and a phone across the room. [Test lab](lab/README.md)

The scorer compares each answer with the key, recording whether it was right, wrong or empty, and whether a filled answer was red or green. A wrong answer shown as green counts as a silent error. The lab reports 95% intervals by resampling whole households. The replay scores the red marks supplied by extraction. [Scoring](lab/score.js), [reporting](lab/report.js), [replay](lab/replay.js)

- **Script.** 99.0% of filled answers were right. Of the 7,734 answers shown as sure, 59 were wrong (0.76%).
- **Audio with home noise.** 98.5% of filled answers were right.
- **Audio with the phone across the room.** 98.0% of filled answers were right.

These are the published results from the simulated households. [Lab results](lab/README.md#results)

## Checks on answers

For each answer the model proposes, code checks whether the supporting words appear in the transcript. Where a field has fixed options, the server accepts only those values. It checks ID digits against the transcript where applicable, checks the expected length of mobile and Aadhaar numbers, and checks Aadhaar's leading digit and Verhoeff check digit. An answer goes red if the model was unsure, the quote cannot be found, or an applicable number check fails. In the app, a small model learned from the lab's scored answers can also turn a green answer red. The enumerator reviews the red answers. [Extraction checks](src/extract.js), [field and number checks](public/schema.js), [risk model](docs/risk.md)

The browser runs consistency checks when it applies new answers and after manual edits. When a rule finds a problem, the sheet marks the answer red and shows the reason so the enumerator can check it with the family. The 18 rules in `crossChecks` flag these cases. [Browser](public/app.js), [consistency rules](public/schema.js)

- Age is above 120.
- Age at marriage is greater than current age.
- Someone under 10 has a marital status other than “never married”.
- Someone marked “never married” is listed as the head's wife or husband, or has a spouse named.
- Recorded sex conflicts with a sex-specific relationship to the head.
- A named parent uniquely matched to another member of the household is less than 12 years older than the child.
- Children surviving outnumber children ever born.
- Children born in the last year outnumber children ever born.
- Years lived here exceed the person's age.
- Age implied by the birth year differs from recorded age by more than one year.
- Age is less than the highest class passed plus three years.
- A degree, diploma or similar qualification is recorded for someone under 17.
- Someone marked unable to read and write passed Class 5 or higher, or has a degree, diploma or similar qualification.
- Someone under 5 has a work status other than “non-worker”.
- Someone under 18 has a voter ID.
- Someone under 16 is recorded as holding a driving licence.
- More than one member is listed as head of household.
- Two household members share the same Aadhaar, voter ID or passport number. The comparison ignores spaces, hyphens and case, and uses values with at least six characters after that normalization.

## What this means for Ginti घर

- Speech can move off a paid service: onto the phone with a small model such as Swanada, or onto a buyer's own servers with a larger open model such as SraVaani.
- The understanding step can run on a buyer's servers with an open model on a GPU.
- The clearest route to other surveys is to read the XLSForm files survey teams already have.
