// The connections this server opens to Claude and Sarvam, kept open between requests.
// Opening one costs 0.10 to 0.26 seconds (docs/speed.md), and Node's own fetch closes a
// connection left idle for 4 seconds, so in a visit nearly every request opened a new one.
// Here an idle connection is kept for two minutes, which covers the quiet between two
// stretches of a visit. Neither service says how long it keeps one: Claude's side closed an
// idle connection after about 400 seconds and Sarvam's was still open after 15 minutes
// (measured 12 December), so two minutes stays well inside both.
import { Agent } from 'undici';

export const keptOpen = new Agent({ keepAliveTimeout: 120000, keepAliveMaxTimeout: 120000 });
