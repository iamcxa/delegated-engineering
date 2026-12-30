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

type Props = { testID?: string; children?: unknown; foot?: { act?: unknown } };
// The words and the names that stand in what a component gave, in their order.
export function partsOf(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (Array.isArray(node)) return node.flatMap(partsOf);
  const { type, props } = (node || {}) as { type: unknown; props?: Props };
  if (typeof type === 'function') return partsOf(type(props));
  return [props?.testID ?? [], props?.children ?? [], props?.foot?.act ?? []].flat().flatMap(partsOf);
}
