/** Entry point of the single-file command line (built by vite.cli.config.ts into dist/cli/satsheet.mjs). */
import { readFileSync, writeFileSync } from 'node:fs';
import pkg from '../../package.json';
import { runCli } from './run';

process.exitCode = await runCli(
  process.argv.slice(2),
  {
    readText: (p) => readFileSync(p === '-' ? 0 : p, 'utf8'),
    write: (p, d) => writeFileSync(p, d),
    out: (l) => console.log(l),
    err: (l) => console.error(l),
    nowIso: () => new Date().toISOString(),
  },
  pkg.version,
);
