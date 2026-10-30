import { describe, expect, it } from 'vitest';
import { cell, csvName, tasksCsv, toCsv, workloadCsv } from './csv';
import { demoSnapshot } from './demo';
import { readableTasks } from './views';
import { workload } from './workload';

const TODAY = '2026-10-30';
const s = demoSnapshot(TODAY);
const parse = (csv: string) => csv.replace(/^﻿/, '').trim().split('\r\n');

describe('csv cells', () => {
  it('quotes commas, quotes and new lines', () => {
    expect(cell('Stage, sound')).toBe('"Stage, sound"');
    expect(cell('Say "hi"')).toBe('"Say ""hi"""');
    expect(cell('two\nlines')).toBe('"two\nlines"');
    expect(cell(null)).toBe('');
    expect(cell(3)).toBe('3');
  });

  it('stops a spreadsheet from running a cell as a formula', () => {
    expect(cell('=HYPERLINK("http://evil","click")')).toBe(`"'=HYPERLINK(""http://evil"",""click"")"`);
    for (const start of ['+', '-', '@', '\t']) expect(cell(`${start}1`).replace(/^"/, '')).toMatch(/^'/);
    // Numbers are left alone.
    expect(cell(-2)).toBe('-2');
  });

  it('starts with a byte-order mark and ends rows with CRLF', () => {
    expect(toCsv([['a', 'b'], ['₹500', 'Kavi Sammelan & Mushaira']])).toBe('﻿a,b\r\n₹500,Kavi Sammelan & Mushaira\r\n');
  });
});

describe('task export', () => {
  it('has one row per readable task, sorted by team, with names and plain statuses', () => {
    const pooja = { ...s, me: s.members.find((m) => m.id === 'pooja')! };
    const tasks = readableTasks(pooja);
    const lines = parse(tasksCsv(tasks, s.nodes, s.members));
    expect(lines[0]).toBe('Team,Task,Owner,Status,Due,Size,Blocked because,Done on,Notes');
    expect(lines).toHaveLength(tasks.length + 1);
    expect(lines.some((l) => l.startsWith('Show Management / Stage & sound,Barricades for OAT front row,Pooja Verma,Blocked,'))).toBe(true);
    expect(lines.some((l) => l.includes(',Open board,'))).toBe(true);
    // Nothing Pooja cannot read.
    expect(lines.some((l) => l.includes('Close title sponsor'))).toBe(false);
  });
});

describe('workload export', () => {
  it('has a row per person with six weeks of history', () => {
    const tanvi = s.members.find((m) => m.id === 'tanvi')!;
    const lines = parse(workloadCsv(workload(tanvi, s.members, s.nodes, s.tasks, TODAY)));
    expect(lines[0]).toBe('Team,Person,Open,Load,Overdue,Blocked,Done,Done 5 wk ago,Done 4 wk ago,Done 3 wk ago,Done 2 wk ago,Done 1 wk ago,Done this week,Note');
    expect(lines).toHaveLength(11);
    expect(lines[1]).toMatch(/^Show Management,Dhruv Saxena,4,9,0,0,5,/);
    expect(lines[1].endsWith(',Far above average')).toBe(true);
  });
});

describe('file names', () => {
  it('makes a safe file name from the space name', () => {
    expect(csvName("Antaragni '26", 'tasks', TODAY)).toBe('antaragni-26-tasks-2026-10-30.csv');
    expect(csvName('!!!', 'tasks', TODAY)).toBe('sangam-tasks-2026-10-30.csv');
  });
});
