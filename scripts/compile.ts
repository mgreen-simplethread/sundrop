/**
 * Compiles the sundrop CLI into standalone bytecode executables.
 *
 * Usage:
 *   bun run compile                                  # host platform -> out/sundrop
 *   bun run compile darwin-arm64 linux-x64 ...       # cross-compile -> out/sundrop-<target>
 *   bun run compile --outdir some/dir linux-x64
 *
 * Targets are Bun compile targets with or without the `bun-` prefix
 * (e.g. linux-x64, linux-arm64, darwin-x64, darwin-arm64, windows-x64).
 */

import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { BunPlugin } from 'bun';

const root = resolve(import.meta.dir, '..');

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  options: { outdir: { type: 'string', default: join(root, 'out') } },
  allowPositionals: true,
});

/**
 * css-tree and csso's ESM builds load their JSON data via `createRequire(import.meta.url)`,
 * which the bundler can't follow, so the JSON is missing from the compiled binary. Their CJS
 * builds use plain `require()`, which the bundler inlines. Resolve from each importer so
 * nested copies (e.g. csso's own css-tree) are respected.
 */
const preferCjs: BunPlugin = {
  name: 'prefer-cjs',
  setup(build) {
    build.onResolve({ filter: /^(css-tree|csso)(\/.*)?$/ }, (args) => ({
      path: createRequire(args.importer).resolve(args.path),
    }));
  },
};

async function compile(target?: string) {
  const platform = target?.replace(/^bun-/, '');
  const outfile = join(values.outdir, platform ? `sundrop-${platform}` : 'sundrop');
  // Bun rejects an explicit `target: undefined`, so omit the key for host builds.
  const compile = platform
    ? { outfile, target: `bun-${platform}` as Bun.Build.CompileTarget }
    : { outfile };

  const result = await Bun.build({
    entrypoints: [join(root, 'bin/sundrop.ts')],
    compile,
    bytecode: true,
    // --bytecode defaults to CJS, but yargs (ESM-only) uses import.meta.resolve,
    // which is invalid in CJS output and makes bytecode generation fail.
    format: 'esm',
    minify: true,
    plugins: [preferCjs],
  });

  if (!result.success) {
    console.error(`Failed to compile ${outfile}:`);
    for (const log of result.logs) console.error(log);
    process.exit(1);
  }

  console.log(`Compiled ${result.outputs[0]?.path ?? outfile}`);
}

const targets = positionals.length ? positionals : [undefined];
for (const target of targets) {
  await compile(target);
}
