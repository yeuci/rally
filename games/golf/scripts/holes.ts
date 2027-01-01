/** Writes the holes as JSON to stdout, for scripts/sculpt/village.py: `node --experimental-strip-types holes.ts`. */
import { BALL, KERB } from '../server/src/constants.ts';
import { HOLES } from '../server/src/holes.ts';

process.stdout.write(JSON.stringify({ ball: BALL, kerb: KERB, holes: HOLES }));
