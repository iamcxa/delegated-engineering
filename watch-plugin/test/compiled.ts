import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import ts from 'typescript';

// A client file on its own, with `modules` in the place of what it imports.
export function compiled(file: string, modules: Record<string, unknown>, exports = {}) {
  const filename = fileURLToPath(new URL(`../client/work/${file}`, import.meta.url));
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    fileName: filename,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  compileFunction(outputText, ['exports', 'require'], { filename })(
    exports,
    (name: string) => modules[name] ?? (name === './draft.ts' ? drafts : {}),
  );
  return exports;
}

const drafts = compiled('draft.ts', { react: { useSyncExternalStore: (_: unknown, read: () => unknown) => read() } });

export function onPlatform(file: string, OS: string, modules: Record<string, unknown>) {
  const native = { ...(modules['react-native'] as object), Platform: { OS } };
  return compiled(file, {
    ...modules,
    'react-native': native,
    get './font.ts'() {
      return compiled('font.ts', { 'react-native': native });
    },
  });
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
