type Patch = { files: string[]; text: string };
type Header = { files: string[]; details: string[]; end: number };
const hunkHeader = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@(?: .*)?\r?$/u;
const noNewline = /^\\ No newline at end of file\r?$/u;
const metadata =
  /^(?:old mode |new mode |new file mode |deleted file mode |copy from |copy to |rename from |rename to |similarity index |dissimilarity index |index |Binary files )/u;
const transfer = /^(?:rename|copy) (?:from|to) /u;

function pathOf(label: string, stripPrefix: boolean) {
  let path = label.replace(/\r$/u, '').split('\t', 1)[0];
  if (path.startsWith('"')) {
    try {
      path = JSON.parse(path);
    } catch {
      return;
    }
  }
  if (!path) return;
  return stripPrefix ? path.replace(/^[ab]\//u, '') : path;
}

const filesOf = (paths: string[]) => [...new Set(paths.filter(path => path !== '/dev/null'))];

function gitPaths(line: string) {
  const paths = line.replace(/^diff --git /u, '').match(/^(a\/.*) (b\/.*)\r?$/u);
  if (!paths || paths[1].includes(' b/')) return [];
  return [paths[1], paths[2]].map(path => pathOf(path, true)).filter((path): path is string => !!path);
}

function readMetadata(lines: string[], first: number) {
  let end = first;
  const details: string[] = [];
  const moved: string[] = [];
  while (metadata.test(lines[end] ?? '')) {
    const line = lines[end++];
    details.push(line);
    if (!transfer.test(line)) continue;
    const path = pathOf(line.replace(transfer, ''), false);
    if (!path) return;
    moved.push(path);
  }
  return { details, moved, end };
}

function readPair(lines: string[], { end, details, moved }: NonNullable<ReturnType<typeof readMetadata>>) {
  const before = pathOf(lines[end].slice(4), false);
  const after = lines[end + 1]?.startsWith('+++ ') && pathOf(lines[end + 1].slice(4), false);
  if (!before || !after) return;
  if (before === '/dev/null' && !details.some(line => line.startsWith('new file mode '))) details.push('new file');
  if (after === '/dev/null' && !details.some(line => line.startsWith('deleted file mode ')))
    details.push('deleted file');
  return { files: filesOf([...pairPaths(before, after), ...moved]), details, end: end + 2 };
}

function pairPaths(before: string, after: string) {
  const git = (before === '/dev/null' || before.startsWith('a/')) && (after === '/dev/null' || after.startsWith('b/'));
  return git ? [before.replace(/^a\//u, ''), after.replace(/^b\//u, '')] : [before, after];
}

function readHeader(lines: string[], fallback: string): Header | undefined {
  const git = lines[0].startsWith('diff --git ');
  const header = readMetadata(lines, git ? 1 : 0);
  if (!header) return;
  const { details, moved, end } = header;
  if (lines[end]?.startsWith('--- ')) return readPair(lines, header);
  const files = moved.length ? moved : git ? gitPaths(lines[0]) : [fallback];
  if (!files.length || (!details.length && !hunkHeader.test(lines[end] ?? ''))) return;
  return { files: filesOf(files), details, end };
}

function readHunk(lines: string[], start: number, body: string[]) {
  const header = hunkHeader.exec(lines[start]);
  if (!header) return;
  let left = Number(header[1] ?? 1);
  let right = Number(header[2] ?? 1);
  let index = start + 1;
  for (; left || right; index++) {
    const line = lines[index];
    if (noNewline.test(line ?? '')) {
      body.push(line);
      continue;
    }
    switch (line?.[0]) {
      case ' ':
        left--;
        right--;
        break;
      case '-':
        left--;
        break;
      case '+':
        right--;
        break;
      default:
        return;
    }
    if (left < 0 || right < 0) return;
    body.push(line);
  }
  if (noNewline.test(lines[index] ?? '')) body.push(lines[index++]);
  return index;
}

function readFile(patch: string, fallback: string, cwd: string): Patch | undefined {
  const lines = patch.split('\n');
  const header = readHeader(lines, fallback);
  if (!header?.files.length) return;
  const body = [...header.details];
  let end = header.end;
  while (end < lines.length) {
    if (/^\r?$/u.test(lines[end])) {
      body.push(lines[end++]);
      continue;
    }
    const next = readHunk(lines, end, body);
    if (next === undefined) return;
    end = next;
  }
  const files = header.files.map(path => absolutePath(path, cwd));
  return { files, text: [...files.map(path => '  ' + path), ...body].join('\n') };
}

export function absolutePath(path: string, cwd: string) {
  if (/^(?:[a-z]:[/\\]|[/\\])/iu.test(path) || !cwd) return path;
  const separator = cwd.includes('\\') ? '\\' : '/';
  return cwd.replace(/[/\\]$/u, '') + separator + path;
}

export function stopPatch(patch: string, fallback: string, cwd: string): Patch | undefined {
  const sections = patch.split(/(?=^diff --git )/mu);
  const files: string[] = [];
  const bodies: string[] = [];
  for (const section of sections) {
    const parsed = readFile(section, fallback, cwd);
    if (!parsed) return;
    files.push(...parsed.files);
    bodies.push(parsed.text);
  }
  return { files: filesOf(files), text: bodies.join('') };
}
