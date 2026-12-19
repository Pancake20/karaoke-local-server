import { rmSync } from 'node:fs';

const targets = process.argv.slice(2);
const paths = targets.length > 0 ? targets : ['dist', 'release'];

for (const path of paths) {
  rmSync(path, { recursive: true, force: true });
}
