import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Type-check every svelte and ts sample in the companion README and docs.
const root = 'packages/companion';
const pages = ['README.md', ...readdirSync(join(root, 'docs')).filter((name) => name.endsWith('.md')).map((name) => `docs/${name}`)];
const cwd = mkdtempSync(join(root, 'docs-check-'));
const write = (name, source) => writeFileSync(join(cwd, name), source);

try {
  write('tsconfig.json', JSON.stringify({ extends: '../tsconfig.json', include: ['.'] }));
  write('app.d.ts', "import '@sveltejs/kit';\n");
  write('robot.ts', "import type { Character } from '@westinperry/companion';\nexport declare const robot: Character;\n");
  let count = 0;
  for (const page of pages) {
    const markdown = readFileSync(join(root, page), 'utf8');
    for (const { 1: indent, 2: language, 3: code, index } of markdown.matchAll(/^( *)```(svelte|ts)\n([\s\S]*?)^ *```$/gm)) {
      const line = markdown.slice(0, index).split('\n').length;
      const source = code.replaceAll(new RegExp(`^${indent}`, 'gm'), '');
      write(`${page.replace(/\W/g, '-')}-line-${line}.${language}`, language === 'ts' ? source + '\nexport {};\n' : source);
      count++;
    }
  }
  console.log(`Checking ${count} samples from ${pages.length} pages`);
  const { status } = spawnSync('npx', ['svelte-check', '--tsconfig', join(cwd, 'tsconfig.json'), '--fail-on-warnings'], { stdio: 'inherit' });
  process.exitCode = status ?? 1;
} finally {
  rmSync(cwd, { recursive: true });
}
