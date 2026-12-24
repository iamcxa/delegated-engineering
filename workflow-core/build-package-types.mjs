import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const output = join(root, 'dist/types');
const scratch = mkdtempSync(join(tmpdir(), 'workflow-editor-types-'));
try {
  execFileSync(process.execPath, [
    'node_modules/typescript/bin/tsc', '--strict', '--declaration', '--emitDeclarationOnly',
    '--module', 'NodeNext', '--target', 'ES2022', '--rootDir', '.', '--outDir', scratch,
    'editor/host.ts', 'src/types.ts',
  ], { cwd: root, stdio: 'inherit' });
  cpSync(join(root, 'writer/actions.d.mts'), join(scratch, 'writer/actions.d.mts'));
  if (process.argv.includes('--check')) {
    for (const path of ['editor/host.d.ts', 'src/types.d.ts', 'writer/actions.d.mts']) {
      if (!readFileSync(join(scratch, path)).equals(readFileSync(join(output, path)))) {
        throw new Error(`Stale ${path}. Run npm run build:types.`);
      }
    }
  } else {
    rmSync(output, { recursive: true, force: true });
    cpSync(scratch, output, { recursive: true });
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
