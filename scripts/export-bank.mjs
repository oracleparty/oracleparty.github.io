#!/usr/bin/env node
// ============================================
// Oracle Party — export the question bank for an audit (read-only)
// ============================================
//
// Asked for by the owner on 2026-12-30: read every question and every player
// flag, see what people actually typed against the flagged ones, and look for
// patterns (wrong or outdated answers, UK-only material, obscurity, category
// balance). Dev sessions are firewalled from Supabase, so this runs on GitHub's
// machines (.github/workflows/bank-export.yml) and the files come back as a
// short-lived artifact.
//
// READ-ONLY, and it uses the publishable key every browser already carries, so
// it sees exactly what any visitor can see: nothing here is newly exposed.
// Even so, the feedback rows are stripped of who gave them (voter_id,
// player_name, room_id) before they are written — the audit is about the
// questions, not the people.
//
// Usage: node scripts/export-bank.mjs [outDir]    (default: bank-export/)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const URL_BASE = 'https://zzpqymehapwbjupphxec.supabase.co';
const KEY = 'sb_publishable_UJtIRllW5SWhMbqynb-3QQ_HWIV2OSd';
const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const PAGE = 1000;

const outDir = process.argv[2] || 'bank-export';
mkdirSync(outDir, { recursive: true });

// Pages through a table or view in a stable order. Stops on the first short
// page. A failed page FAILS THE RUN rather than writing a partial file: an
// audit of three quarters of the bank that reads as the whole bank is the
// exact "measurement that lies" this project keeps catching.
async function readAll(path, order) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const sep = path.includes('?') ? '&' : '?';
    const url = `${URL_BASE}/rest/v1/${path}${sep}order=${order}&limit=${PAGE}&offset=${offset}`;
    const res = await fetch(url, { headers });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`${path} at offset ${offset}: HTTP ${res.status} ${text.slice(0, 300)}`);
    }
    const page = JSON.parse(text);
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

const PRIVATE = ['voter_id', 'player_name', 'room_id'];

const jobs = {
  questions:         ['questions?select=*', 'id'],
  question_feedback: ['question_feedback?select=*', 'id'],
  answer_tally:      ['answer_tally?select=*', 'question_id,answer_key'],
  question_health:   ['question_health?select=*', 'id'],
};

let failed = false;
for (const [name, [path, order]] of Object.entries(jobs)) {
  try {
    let rows = await readAll(path, order);
    if (name === 'question_feedback') {
      rows = rows.map(r => {
        const copy = { ...r };
        for (const k of PRIVATE) delete copy[k];
        return copy;
      });
    }
    writeFileSync(join(outDir, `${name}.json`), JSON.stringify(rows));
    console.log(`${name.padEnd(18)} ${String(rows.length).padStart(6)} rows`);
    if (name === 'question_feedback') {
      const byType = {};
      for (const r of rows) {
        const k = r.feedback_type === 'flag' ? `flag:${r.flag_reason || '?'}` : r.feedback_type;
        byType[k] = (byType[k] || 0) + 1;
      }
      console.log('  by type:', JSON.stringify(byType));
    }
  } catch (e) {
    failed = true;
    console.log(`${name.padEnd(18)} *** FAILED *** ${e.message}`);
  }
}

if (failed) process.exitCode = 1;
