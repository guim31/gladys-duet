// -----------------------------------------------------------------------------
// The Duet simulator of the tests, on the network: listens on 0.0.0.0:$PORT
// (default 8080), mode $DUET_MODE (`standalone` or `sbc`), password
// $DUET_PASSWORD (empty: none), and plays a print in a loop (one step every
// $STEP_MS, default 20 s). Used to try the container, in its sandbox, against
// a printer:
//   node tools/simulator.js
// -----------------------------------------------------------------------------

import { FakeDuet, PASSWORD } from '../test/helpers/fakeDuet.js';

const fake = new FakeDuet({
  mode: process.env.DUET_MODE === 'sbc' ? 'sbc' : 'standalone',
  password: process.env.DUET_PASSWORD ?? PASSWORD,
});
const port = Number(process.env.PORT) || 8080;
await fake.start(port, '0.0.0.0');
console.log(`Fake Duet (${fake.mode}) on port ${port}`);
const steps = [
  () => fake.setIdle(),
  () => fake.setPrinting({ position: 100_000, layer: 4 }),
  () => fake.setPrinting({ position: 550_000, layer: 26 }),
  () => fake.setStatus('paused'),
  () => fake.setStatus('processing'),
  () => fake.endPrint(),
];
let step = 0;
setInterval(
  () => {
    step = (step + 1) % steps.length;
    steps[step]();
    console.log(`status ${fake.model.state.status}`);
  },
  Number(process.env.STEP_MS) || 20_000,
);
