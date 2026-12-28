import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const parse = (path) => ts.createSourceFile(path, readFileSync(new URL(path, root), 'utf8'), ts.ScriptTarget.ES2022, true);
function visit(node, see) {
  see(node);
  ts.forEachChild(node, (child) => visit(child, see));
}

test('BatchRefusal lists exactly the kinds the writer refuses with', () => {
  const raised = new Set(['other']);
  for (const file of readdirSync(new URL('writer/', root)).filter((name) => /(?<!\.d)\.mjs$/.test(name)))
    visit(parse('writer/' + file), (node) => {
      if (!ts.isCallExpression(node)) return;
      const at = { requireEdit: 2, no: 1 }[node.expression.getText()];
      const kind = at === undefined ? undefined : node.arguments[at];
      if (kind) visit(kind, (part) => {
        if (ts.isStringLiteral(part) && !ts.isBinaryExpression(part.parent)) raised.add(part.text);
      });
    });

  const listed = [];
  visit(parse('dist/writer.d.mts'), (node) => {
    if (ts.isTypeAliasDeclaration(node) && node.name.text === 'BatchRefusal')
      visit(node.type, (part) => {
        if (ts.isStringLiteral(part)) listed.push(part.text);
      });
  });
  assert.deepEqual(listed.sort(), [...raised].sort());
});
