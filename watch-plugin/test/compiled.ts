import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import ts from 'typescript';

// A client file on its own, with `modules` in the place of what it imports.
export async function compiled(file: string, modules: Record<string, unknown>) {
  const filename = fileURLToPath(new URL(`../client/work/${file}`, import.meta.url));
  const { outputText } = ts.transpileModule(await readFile(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  compileFunction(outputText, ['exports', 'require'], { filename })(exports, (name: string) => modules[name] ?? {});
  return exports;
}

// Start a new render while retaining state and refs in hook order.
export function paneHooks() {
  const held: unknown[] = [];
  let next = 0;
  const slotFor = (first: unknown) => {
    const slot = next++;
    if (!(slot in held)) held[slot] = first;
    return slot;
  };
  const react = {
    ...{ createContext: () => ({ Provider: 'Provider' }), useEffect: () => {} },
    useRef: (current: unknown) => held[slotFor({ current })],
    useState: (first: unknown) => {
      const slot = slotFor(first);
      return [held[slot], (to: unknown) => (held[slot] = typeof to === 'function' ? to(held[slot]) : to)];
    },
  };
  return {
    react,
    begin: () => {
      next = 0;
    },
  };
}

// Read rendered text in child order. Each test chooses which other slots it shows.
export function textReader(slots = ['children']) {
  const read = (node: unknown): string[] => {
    if (typeof node === 'string') return [node];
    if (Array.isArray(node)) return node.flatMap(read);
    const { type, props } = (node || {}) as { type: unknown; props?: Record<string, unknown> };
    if (typeof type === 'function') return read(type(props));
    return slots.flatMap(slot => read(props?.[slot] ?? []));
  };
  return read;
}
