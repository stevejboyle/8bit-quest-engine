// Plays a recording that a failed test left behind: node scripts/replay.mjs dist/replays/NAME.json
// Says on which step the game first goes another way than when it was recorded, such as after a change to the engine.
import { readFile } from 'node:fs/promises';
import { replay, readable } from '../test/play/harness.mjs';

if (!process.argv[2]) { console.error('Which recording? For example: npm run replay -- dist/replays/NAME.json'); process.exit(1); }
const rec = JSON.parse(await readFile(process.argv[2], 'utf8'));
const { same, step, t } = await replay(rec, rec.files);
console.log(`"${rec.game}", seed ${rec.seed}, recorded on engine ${rec.engine}: ${rec.steps} steps.\nButtons: ${readable(rec.inputs) || 'none'}`);
console.log(same ? 'It goes the same way as when it was recorded. At the end:' : `It first goes another way on step ${step}. There:`);
const { state, hero, actors, ...rest } = t.snapshot();
console.log(JSON.stringify({ ...rest, hero, hp: state?.hp, items: state?.items, actors: actors?.map((a) => `${a.type} ${Math.round(a.x)},${Math.round(a.y)}${a.hp === undefined ? '' : ` hp ${a.hp}`}`) }, null, 1));
process.exit(same ? 0 : 1);
