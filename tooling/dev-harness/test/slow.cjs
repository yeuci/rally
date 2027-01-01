/* eslint-disable @typescript-eslint/no-require-imports */
// Runs any game's browser test on a browser that is so many times slower, the way a busy CI runner is:
//
//   E2E_SLOW=8 NODE_OPTIONS="--require $PWD/tooling/dev-harness/test/slow.cjs" pnpm --filter @rally/game-golf test:e2e
//
// A test that waits for seconds rather than for what it wants to see passes on a fast PC and fails now and then on
// GitHub; here it fails at once. It slows the pages' scripts down (Chromium's own CPU throttling), not the test.
'use strict';

const Module = require('node:module');

const rate = Number(process.env.E2E_SLOW || 1);
if (rate > 1) {
  const load = Module._load;
  const wrap = (object, name, after) => {
    const own = object[name].bind(object);
    object[name] = async (...args) => after(await own(...args));
  };
  const page = async (p) => {
    const session = await p.context().newCDPSession(p);
    await session.send('Emulation.setCPUThrottlingRate', { rate });
    return p;
  };
  const context = (c) => {
    wrap(c, 'newPage', page);
    return c;
  };
  const browser = (b) => {
    wrap(b, 'newContext', context);
    wrap(b, 'newPage', page);
    return b;
  };
  let done = false;
  Module._load = function (request, ...rest) {
    const found = load.call(this, request, ...rest);
    if (request === 'playwright' && !done) {
      done = true;
      wrap(found.chromium, 'launch', browser);
      console.log(`· every page ${rate} times slower`);
    }
    return found;
  };
}
