import { readFileSync, writeFileSync } from "node:fs";

const resultsFile = new URL("../RESULTS.md", import.meta.url);

export function replaceSection(name, text) {
  const start = `<!-- ${name}:start -->`;
  const end = `<!-- ${name}:end -->`;
  const results = readFileSync(resultsFile, "utf8");
  const from = results.indexOf(start);
  const to = results.indexOf(end);
  if (from < 0 !== to < 0 || to < from) {
    throw new Error(`the ${name} markers in RESULTS.md are damaged`);
  }
  const section = `${start}\n\n${text}\n${end}`;
  const next =
    from < 0
      ? `${results.trimEnd()}\n\n${section}\n`
      : results.slice(0, from) + section + results.slice(to + end.length);
  writeFileSync(resultsFile, next);
}
