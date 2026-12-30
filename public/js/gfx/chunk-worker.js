// Builds sea-floor chunks away from the page's own thread.
import { World } from '../../shared/world.js';
import { buildChunk } from './chunk.js';

let world = null;
onmessage = ({ data }) => {
  if (data.world) { world = new World(data.world.index, data.world); return; }
  const c = buildChunk(world, ...data.job); postMessage(c, [c.pos.buffer, c.normal.buffer, c.mat.buffer, c.tri.buffer]);
};
