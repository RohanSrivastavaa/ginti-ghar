# Research notes

What we looked up and measured while building Ginti घर, with where each fact comes from. Figures we measured ourselves are marked "measured"; everything else is as its source reports it and has not been checked by us.

Last updated 28 November 2026.

## The census

- **Workforce.** "Approximately 31 lakh enumerators and supervisors, along with over 1 lakh census functionaries, have been mobilized." The same note gives the outlay as ₹11,718.24 crore and calls Census 2027 India's first digital census, with mobile-based data collection. Source: Press Information Bureau, "Census 2027: India's First Digital Enumeration Exercise", 25 April 2026 ([PDF](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2026/apr/doc2026425856601.pdf)), read directly.
- **Questions.** 40 questions are notified for the population count. Source: Gazette of India, S.O. 4505(E), 14 August 2026 ([PDF](https://censusindia.gov.in/nada/index.php/catalog/47163/download/51410/GAZ_NOTIFICATION_15.pdf)), read directly. Our list is in `QUESTIONS.md`.
- **Dates.** House-to-house counting is reported to run from 1 December 2026 to 4 January 2027 in Uttar Pradesh, Punjab, Goa and the non-snow-bound parts of Uttarakhand, and from 25 January to 28 February 2027 in the rest of India. Source: news coverage of the Home Ministry's notifications; we have not read the notifications themselves.
- **Time per household.** We found no public figure.

## Other people who fill forms about households

- About 10.40 lakh ASHA health workers, and 13.31 lakh anganwadi workers in position on 31 July 2026. Source: news reports of government factsheets from August and September 2026.

## How existing voice note products work

- **Plaud Note** records on the device and transcribes in the cloud after the recording syncs to its phone app. It is not live and not on-device. This is the "record now, fill later" pattern our offline mode follows.
- **Granola** captures audio on the device and transcribes in the cloud: live on laptops, after the meeting on phones.
- Tools that really transcribe on the device use the phone's built-in recogniser, or Whisper on a laptop.

## Open speech models

- **Swanada** ([code](https://github.com/hemanth/swanada), MIT). Hindi, Punjabi, eight other Indian languages and Indian English, in a 26 MB phone-sized model and a 186 MB larger one, with a browser build.
  - Measured by us on a server, on 23 clean Hindi clips (11 in a computer voice, 12 of real people reading): the large model got about 1 word in 10 wrong (9.7% and 12.8%), the phone-sized one about 1 in 4 (26.4% and 23.6%).
  - Measured by us through our own Claude step, once: the true words gave 52 answers; the large model's text gave 42 the same and none wrong; the phone-sized model's text gave 38 the same, with 18 answers marked for checking against 4.
  - Not tried in a phone browser. The published browser package only loads the large model.
  - Built into our server on 30 Nov 2026 (`src/speech.js`), as what turns speech into text when there is no Sarvam key or a public copy's speech budget is used up. On our Mac it read the recorded lines of the demo visit in 0.4 to 0.8 seconds each and used about 700 MB of memory. Fed the first eight lines as a microphone, with Claude filling the sheet and no Sarvam at all, the app filled 32 answers for three people. It wrote "नान" for nine and ran two digits together in an ID number, so numbers need checking more than with Sarvam.
- **SraVaani 1.0** ([page](https://vaani.iisc.ac.in/models/sravaani), IISc and ARTPARK, MIT). About 430M parameters and 900 MB, covering 65 Indian languages and dialects including Hindi, Punjabi, Bhojpuri and Indian English. Its makers report word error of about 12% on Hindi, 20% on Punjabi and 28% on Bhojpuri. It works on whole clips, gives no speaker labels, and is a server model. The download needs its terms accepted on Hugging Face. Not tested by us.
- **Whisper-Hindi2Hinglish** ([write-up](https://oriserve.com/blog/oriserve-open-sources-india-focused-ai-speech-model-fine-tuned-on-whisper), Apache 2.0). A Whisper version tuned on noisy Indian-accented Hindi. Not tested by us.
- **sherpa-onnx** ([code](https://github.com/k2-fsa/sherpa-onnx)). An open toolkit that runs speech models and speaker separation on Android and in the browser. We found no live Hindi model in its list.
- **Bhashini** ([docs](https://bhashini.gitbook.io/bhashini-apis)). The government's language platform, with speech recognition for the 22 scheduled languages. We could not confirm its access terms.
- **Chrome's on-device recognition.** Hindi is on its list and it needs a one-time language pack. Sources disagree on whether it works on Android.

## Telling speakers apart with open tools, measured

Tried on our server with the open sherpa-onnx toolkit, on the 44 voiced lines made for the demo video (six computer voices: the enumerator, a grandfather, a grandmother, a son, a daughter-in-law and a child, 22 lines in two takes). No paid service was used.

- **Voiceprints.** A 28 MB model (3D-Speaker CAM++) heard one line from each person and then named the speaker of all 38 other clips correctly. Clips of the same person scored at least 0.57 for similarity and clips of different people at most 0.48, so one cut-off separates them. A 40 MB model (NeMo TitaNet small) also got 38 of 38. A third (WeSpeaker ResNet34) got 36 of 38 and could not be used with a single cut-off.
- **A visit in order.** Given only the enumerator's first line, and treating any voice that matched nobody as a new person, the 28 MB model found exactly six people and labelled all 22 lines correctly.
- **Short replies.** From only the loudest half second of each clip it still named 22 of 22.
- **Speed.** About 0.1 second a clip on three server cores.
- **The whole conversation as one recording** (2 min 36 s): cutting it into turns and grouping the voices labelled 21 of 22 lines correctly, but split two people into two voices each (7 or 8 voices found for 6 people), and took 27 seconds.
- **Pitch alone** named only 12 of 22. The enumerator's pitch ranged from 137 to 215 Hz across his lines, which overlaps three other people.
- **Built into the app after this trial.** The server now cuts each clip into turns and takes a voiceprint of every turn; the browser keeps one voice per person for the visit. A first version that let the toolkit group the voices inside each short clip got only 14 of 22 lines right, because a clip is too short for that. Taking a voiceprint of each turn and matching it against the whole visit got 22 of 22 and found exactly six people, in about a quarter of a second a clip. Played into the app's microphone in a browser, all 22 lines again went to the right voice.
- **Limits.** These are distinct computer voices, clean and one at a time. Real relatives who sound alike, children, noise and people talking over each other are untested, and so is running it in a phone browser.

## Open language models

- **Sarvam-30B and Sarvam-105B.** Open weights under Apache 2.0, for all 22 scheduled languages, released in March 2026 and updated in November 2026. They need a GPU workstation.
- **Sarvam-30B on our own small server, tried by us** on 29 Nov 2026: a community-shrunk build (IQ2_M, 11 GB; the official 19.6 GB build does not fit) in llama.cpp on 3 ARM cores with no graphics card. It read about 8 tokens a second and wrote 3 to 5, so our instructions took about 8 minutes to read once and one answer took 20 seconds to 2 minutes. Left to think first it never reached an answer; made to answer directly, on three lines from our test visit it got a name, relation, age and sex right and then filled at least six answers nobody had said, each marked as sure; filled nothing from a question, correctly; and filled nothing from a short Bhojpuri answer that Claude fills two answers from. Not usable this way. Untried: the full-size model on a graphics workstation, a prompt written for it, and making it quote the words each answer came from.
- **On a phone.** Not practical yet for this job: the Sakhi project (below) reports about 5 minutes per form with a small Gemma model on a OnePlus 11R.
- **Smaller Claude models, measured by us** once on six stretches of the scripted visit in `test/scripted-visit.js`: Opus 5.5 took 5.3 s a stretch, or 2.8 s in fast mode with the same answers; Sonnet 5.5 took 3.2 s and filled fewer answers; Haiku 5.5 took 6.6 s and filled the fewest.
- **Claude Fable 5.2, measured by us** on 29 Nov 2026 by replaying the 20 stretches of the live run through each model three times in fast mode: Fable 5.2 filled the same 90 answers every time and took about 1.5 s a stretch; Opus 5.5 filled 86 to 88, with small differences between runs, and took about 2.0 s. Fable 5.2 followed our own rules more closely (a worker with no sign of seasonal work is a main worker; years of marriage give the age at marriage, marked for checking). It left out one answer Opus 5.5 gave: "student" for the six-year-old. The app now uses Fable 5.2 unless `CLAUDE_MODEL` says otherwise.

## What one household costs, measured

One whole scripted household (the same file; 5 people, 17 stretches of talk, 170 of 177 answers) through the live Claude step used 29,096 new input tokens, 5,199 written to the cache, 83,184 read from it and 8,519 output tokens, in 40.6 seconds. At Anthropic's published prices that is about $0.66 in fast mode and $0.33 at standard speed. Those figures are for Opus 5.5. The same household through Fable 5.2 on 29 Nov 2026 (17 stretches, 173 answers filled, 29,670 new input tokens, 6,112 written to the cache, 97,792 read from it and 8,655 output) comes to about $1.33 in fast mode and $0.66 at standard speed. Opus 5.5 in the same run filled 174 answers and comes to about $0.71 in fast mode. Sarvam's speech to text is reported at about ₹30 per hour of audio and ₹45 with speaker labels (third-party readings of its pricing page, September and October 2026).

## Similar projects, and what they teach

- **Sakhi** ([write-up](https://dev.to/tushar9802/building-sakhi-hindi-voice-to-form-for-indias-asha-workers-solo-in-six-weeks-2685), [code](https://github.com/Tushar-9802/Sakhi)). Hindi voice-to-form for ASHA workers, using Whisper and Gemma on a GPU workstation at 15 to 25 seconds a form. Its author reports that Whisper drops Hindi numbers and that the language model invents names and readings, and fixed this with ordinary code that only accepts a value it can find in the transcript. We borrowed the idea for ID numbers: code looks for each number's digits in what was heard, and marks the number for checking when it cannot find them.
- **FormBharo** ([paper](https://arxiv.org/abs/2608.06027), with the NGO ARMMAN). A phone-call voice agent that fills a 12-field health form in Hindi. In its benchmark, form completion with real-speech transcripts was 91.8% with ElevenLabs' speech model, 90.7% with Sarvam's and 85.5% with Deepgram's. Its main lesson is that the accuracy of each part does not predict the accuracy of the whole, which matches our Swanada result. It reports no live-user numbers.
- **KoboToolbox and ODK** ([Kobo docs](https://support.kobotoolbox.org/recording-interviews.html)). The open-source survey tools NGOs and research firms use, built on the open XLSForm standard. They record audio but do not fill fields from speech, and we found no voice layer for them.
- **Two unofficial helper apps for census enumerators** ([one](https://github.com/ptiwari537-wq/CENSUS-2027-ENUMERATOR), [two](https://github.com/Sumit-K-The-Developer/census2027)). Typed, offline tools. We took ideas from using them and no code; see `QUESTIONS.md`.

## What this means for Ginti घर

- Speech can move off a paid service: onto the phone with a small model such as Swanada, at the cost of more answers to check, or onto a buyer's own servers with a larger open model such as SraVaani.
- The understanding step cannot run on a phone yet. It can run on a buyer's servers with an open model.
- The clearest route to other surveys is to read the XLSForm files survey teams already have.
- Test the whole pipeline, not its parts.
