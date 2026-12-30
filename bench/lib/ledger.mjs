import { readFileSync, readdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readRecords } from "./records.mjs";

export const liveTrialLimit = 100;

export class LedgerFullError extends Error {}

function countLoggedTrials(directory) {
  const counts = {};
  for (const name of readdirSync(directory)) {
    if (!/\.jsonl(\.partial)?$/.test(name)) continue;
    for (const { site, ledgerCount } of readRecords(join(directory, name))) {
      if (!site) continue;
      counts[site] = Math.max(counts[site] ?? 0, ledgerCount);
    }
  }
  return counts;
}

export function openLedger(file) {
  const logged = countLoggedTrials(dirname(file));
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
