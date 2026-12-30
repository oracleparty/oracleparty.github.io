import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { FLAG_LABELS } from '../js/constants.js';

// The reasons live in three languages: the menu a player taps, the CHECK the
// database applies, and the words the screens print. A reason missing from the
// CHECK is refused live; one missing from the labels prints as a raw key.
const known = Object.keys(FLAG_LABELS).sort();

describe('flag reasons', () => {
  it('the menu offers exactly the reasons that have words', () => {
    const html = readFileSync('game.html', 'utf8');
    const menu = [...html.matchAll(/data-reason="([a-z_]+)"/g)].map(m => m[1]).sort();
    expect(menu).toEqual(known);
  });

  it('the database accepts exactly the same ones', () => {
    const sql = readFileSync('migrations/083_a_resolved_flag_is_kept.sql', 'utf8');
    const check = sql.match(/flag_reason IS NULL OR flag_reason IN\s*\(([^)]*)\)/);
    expect(check).not.toBeNull();
    expect([...check[1].matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(known);
  });
});
