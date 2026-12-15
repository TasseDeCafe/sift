import { readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
const source = readFileSync('public/mark.svg');
for (const value of [16, 32, 48, 96, 128]) {
  const icon = new Resvg(source, { fitTo: { mode: 'width', value } });
  writeFileSync('public/icon/' + value + '.png', icon.render().asPng());
}
