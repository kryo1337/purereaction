import {
  existsSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { currentBackend } from "./backend.mjs";
import { readRecords } from "./records.mjs";

export const liveTrialLimit = 100;

export class LedgerFullError extends Error {}

function countLoggedTrials(directory, only) {
  const counts = {};
  for (const name of readdirSync(directory)) {
    if (!/\.jsonl(\.partial)?$/.test(name)) continue;
    if (only && name.replace(/\.jsonl(\.partial)?$/, "") !== only) continue;
    const records = readRecords(join(directory, name));
    if ((records[0]?.backend ?? "xvfb") !== currentBackend()) continue;
    for (const { site, ledgerCount } of records) {
      if (!site) continue;
      counts[site] = Math.max(counts[site] ?? 0, ledgerCount);
    }
  }
  return counts;
}

export function createLedger(file, sites) {
  if (existsSync(file)) return;
  const ledger = Object.fromEntries(sites.map((site) => [site, []]));
  writeFileSync(file, `${JSON.stringify(ledger, null, 2)}\n`);
}

export function openLedger(file, only) {
  const logged = countLoggedTrials(dirname(file), only);
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  const entriesOf = (ledger, site) => {
    if (!Array.isArray(ledger[site])) {
      throw new Error(`${site} is not in the ledger ${file}`);
    }
    const spent = ledger[site].length;
    if (spent < (logged[site] ?? 0)) {
      throw new Error(
        `the ledger has ${spent} trials on ${site} but the data files count ${logged[site]}: restore ${file}`,
      );
    }
    return ledger[site];
  };
  return {
    entries: (site) => entriesOf(read(), site),
    spend(site, entry) {
      const ledger = read();
      const entries = entriesOf(ledger, site);
      if (entries.length >= liveTrialLimit) {
        throw new LedgerFullError(
          `the ledger allows ${liveTrialLimit} trials on ${site} and all are used`,
        );
      }
      entries.push({ at: new Date().toISOString(), ...entry });
      const next = `${file}.next`;
      writeFileSync(next, `${JSON.stringify(ledger, null, 2)}\n`);
      renameSync(next, file);
      return entries.length;
    },
  };
}
