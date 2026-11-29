#!/usr/bin/env node
/*
 * Compares two vitest JSON reports of MikroORM's suite: the control run on
 * `pg` and the run on this driver. A test counts as failed only when the
 * control passed it and this driver did not - a test `pg` fails too says
 * nothing about the driver.
 *
 * Usage: compare-mikro-orm-suite.mjs <pg.json> <postgrejs.json> <out.txt>
 * Prints the counts, and writes them with the failing tests' names to
 * <out.txt>; its `failing: N` line is what the runner reads.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [controlFile, subjectFile, outFile] = process.argv.slice(2);
if (!outFile) {
  console.error(
    'usage: compare-mikro-orm-suite.mjs <pg.json> <postgrejs.json> <out.txt>',
  );
  process.exit(2);
}

/** `file > describe > test` -> status, for every test in a report. */
function load(file) {
  const report = JSON.parse(readFileSync(file, 'utf8'));
  const tests = new Map();
  const failedFiles = new Set();
  for (const suite of report.testResults) {
    // Relative to the checkout: everything from `tests/` on.
    const name = suite.name.slice(suite.name.lastIndexOf('/tests/') + 1);
    // A file that failed to load reports no tests at all, only its own status.
    if (suite.status === 'failed' && !suite.assertionResults.length)
      failedFiles.add(name);
    for (const t of suite.assertionResults)
      tests.set(`${name} > ${t.fullName}`, t.status);
  }
  return { tests, failedFiles };
}

const control = load(controlFile);
const subject = load(subjectFile);

const count = (m, status) => [...m.values()].filter(s => s === status).length;
const failing = [];
const missing = [];
const fixed = [];
for (const [key, status] of control.tests) {
  const other = subject.tests.get(key);
  if (status !== 'passed') {
    if (other === 'passed') fixed.push(key);
    continue;
  }
  // vitest marks a file's tests skipped when its beforeAll throws, so
  // anything short of a pass counts.
  if (other === undefined) missing.push(key);
  else if (other !== 'passed') failing.push(key);
}
// A test missing from the subject run belongs to a file that did not load
// there, which is a failure of that file's every test.
failing.push(...missing);
failing.sort();

const lines = [
  `pg:        ${count(control.tests, 'passed')} passed, ${count(control.tests, 'failed')} failed, ${control.tests.size} total`,
  `postgrejs: ${count(subject.tests, 'passed')} passed, ${count(subject.tests, 'failed')} failed, ${subject.tests.size} total`,
  `files that did not load: pg ${control.failedFiles.size}, postgrejs ${subject.failedFiles.size}`,
  `passed on pg, not on postgrejs: ${failing.length} (${missing.length} of them in files that did not load)`,
  `failed on pg, passed on postgrejs: ${fixed.length}`,
  `failing: ${failing.length}`,
];
console.log(lines.join('\n'));
writeFileSync(
  outFile,
  [
    ...lines,
    '',
    '## passed on pg, not on postgrejs',
    ...failing,
    '',
    '## files that did not load on postgrejs',
    ...subject.failedFiles,
    '',
    '## failed on pg, passed on postgrejs',
    ...fixed,
    '',
  ].join('\n'),
);
