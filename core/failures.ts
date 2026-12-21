const ANSI = /\u001b\[[0-9;]*m/g;

export function failingTests(output: string): string[] {
  const lines = output.replace(ANSI, "").split("\n");
  const found: string[] = [];
  const add = (t: string) => {
    const name = t.trim();
    if (name && !found.includes(name)) found.push(name);
  };
  // A test file that fails to load has no test names; record the file so a patch that breaks it is still seen.
  const fileFailed = (f: string) => add(`${f} (file failed to run)`);
  let file = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^\s*FAIL\s+(\S+)/))) file = m[1];
    if ((m = line.match(/^\s*FAIL\s+\S+\s+>\s+(.+)$/))) add(m[1].split(" > ").pop()!);
    else if ((m = line.match(/^\s*FAIL\s+(\S+)\s+\[\s*\S+\s*\]\s*$/))) fileFailed(m[1]);
    else if (/^\s*●\s+Test suite failed to run\s*$/.test(line) && file) fileFailed(file);
    else if ((m = line.match(/^\s*[×✗]\s+(.+?)(?:\s+\d+m?s)?$/))) add(m[1]);
    else if ((m = line.match(/^\s*●\s+(.+)$/))) add(m[1].split(" › ").pop()!);
    else if ((m = line.match(/^not ok \d+ - (.+)$/))) add(m[1].replace(/\s+#.*$/, ""));
    else if ((m = line.match(/^\s+\d+\)\s+(.+)$/)) && /failing/.test(lines.slice(0, i).join("\n"))) {
      const next = lines[i + 1]?.trim().replace(/:$/, "");
      add(next ? `${m[1].replace(/:$/, "")} ${next}` : m[1]);
      i++;
    }
  }
  return found;
}

export function errorExcerpt(output: string, maxLines = 30): string {
  const lines = output.replace(ANSI, "").split("\n");
  const at = lines.findIndex((l) => /\b(Error|ERR!|FAIL|failed|AssertionError)\b/.test(l));
  if (at === -1) return lines.slice(-maxLines).join("\n");
  const start = Math.max(0, at - 3);
  return lines.slice(start, start + maxLines).join("\n");
}
