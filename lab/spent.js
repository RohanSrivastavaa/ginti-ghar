// Prints what the lab has spent on Claude so far, in total and by part.
import { byPart, spent, LIMIT_USD } from './ledger.js';

const parts = byPart();
const agent = Object.entries(parts).filter(([k]) => k.startsWith('agent')).reduce((n, [, v]) => n + v, 0);
console.log(JSON.stringify({ total: Number(spent().toFixed(2)), limit: LIMIT_USD, agentShare: Number(agent.toFixed(2)), parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, Number(v.toFixed(2))])) }));
