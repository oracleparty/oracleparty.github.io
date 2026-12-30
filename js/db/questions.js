// ============================================
// Oracle Party — Question Database Operations
// ============================================

import { supabase } from './client.js';
import { logger, reportWriteFailure, writeSucceeded } from '../logger.js';
import { CATEGORY_PAGE_SIZE, QUESTION_POOL_SIZE, WILDCARD_LIMIT, DIFFICULTY_QUESTION_LIMIT, TITLE_BATCH_SIZE } from '../constants.js';
import { bucketQuestionsByHistory } from '../question-selection.js';

/**
 * Fetch distinct categories from the questions table with counts.
 * Questions have a `categories` text[] array column.
 * Paginates through all rows to ensure accurate counts.
 * Returns [{ name: 'history', count: 142 }, ...] sorted alphabetically.
 *
 * THE PAGES ARE ASKED FOR TOGETHER, NOT ONE AFTER ANOTHER. The bank holds
 * about 4,800 open questions and the server hands back 1000 rows at most, so
 * this used to be five round trips in a row before the profile or a first
 * visit to the Host screen could draw — measured as half of the profile's
 * whole wait on a slow link, after a real game on 2026-10-23 reported that
 * page as "very slow to load". PAGES_AT_ONCE pages go out in one trip, and
 * another batch only follows if the last page came back full, so a bank that
 * grows past it still counts every row.
 *
 * Ordered by id, because separate queries with no ORDER BY are not promised
 * to agree about which rows are on which page.
 */
export async function fetchCategories() {
  const PAGE_SIZE = CATEGORY_PAGE_SIZE;
  const PAGES_AT_ONCE = 6;
  const counts = {};
  let offset = 0;
  let hasMore = true;

  const page = from => supabase
    .from('questions')
    .select('categories')
    .eq('format', 'open')
    .order('id')
    .range(from, from + PAGE_SIZE - 1);

  while (hasMore) {
    const pages = await Promise.all(
      Array.from({ length: PAGES_AT_ONCE }, (_, i) => page(offset + i * PAGE_SIZE)));

    for (const { data, error } of pages) {
      if (error) {
        logger.error('Supabase', 'Failed to fetch categories', error);
        // Re-throw so callers can surface the specific reason in the UI
        // instead of silently rendering an empty grid.
        const e = new Error(error.message || 'Supabase query failed');
        e.code = error.code;
        e.details = error.details;
        e.hint = error.hint;
        throw e;
      }

      for (const row of (data || [])) {
        // Supabase returns text[] as a JS array
        const cats = Array.isArray(row.categories) ? row.categories : [];
        for (const cat of cats) {
          counts[cat] = (counts[cat] || 0) + 1;
        }
      }
    }

    const last = pages[pages.length - 1].data;
    hasMore = !!last && last.length === PAGE_SIZE;
    offset += PAGES_AT_ONCE * PAGE_SIZE;
  }

  return Object.entries(counts)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * How many askable questions each (category, subcategory) holds, in one
 * request (migration 078). Title goals follow these sizes live.
 *
 * null when it cannot be read — not installed yet, or a failed request — and
 * the caller then keeps the target saved with each word, which is what the app
 * did before 078. Never [] for a failure: "no questions" and "could not look"
 * are different answers (CLAUDE.md #6).
 */
export async function fetchTopicSizes() {
  const { data, error } = await supabase.rpc('get_topic_sizes');
  if (error) {
    logger.warn('Supabase', 'fetchTopicSizes failed (migration 078 may not be applied)', error);
    return null;
  }
  return Array.isArray(data) ? data : null;
}

/**
 * Count questions matching a category + optional subcategory.
 */
export async function fetchQuestionCount(category, subcategory = null) {
  let query = supabase
    .from('questions')
    .select('id', { count: 'exact', head: true })
    .contains('categories', [category])
    .eq('format', 'open');
  if (subcategory) query = query.like('subcategory', subcategory + '%');
  const { count, error } = await query;
  if (error) { logger.error('Supabase', 'fetchQuestionCount failed', error); return 0; }
  return count || 0;
}


/**
 * Fetch questions for a category.
 * Fetches extra and shuffles client-side since PostgREST has no random order.
 *
 * Smart selection (when playerUserIds provided):
 *   1. Room dedup — excludeIds removes everything already used in this room
 *   2. Fresh first — questions nobody signed in has met
 *   3. Redemption — ~5% per signed-in player per slot of drawing one somebody
 *      does not currently know. See bucketQuestionsByHistory for what
 *      "currently" means and why it is not "ever got wrong"
 *   4. Back of the line — questions everyone signed in currently knows
 *   5. Graceful degradation — falls back to least-recently-seen, never errors
 *
 * GUESTS DO NOT SHAPE THIS. playerUserIds holds signed-in players only, so a
 * room of guests gets a plain shuffle. That is deliberate: tracking what a
 * guest has seen means keeping a durable record of somebody who did not sign
 * up, and smart selection is one of the things an account is for.
 */
export async function fetchQuestionsByCategory(category, limit, excludeIds = [], playerUserIds = [], subcategory = null) {
  // Fetch a large pool — we need enough to be selective
  const fetchCount = Math.min(QUESTION_POOL_SIZE, Math.max((limit + excludeIds.length) * 5, 100));
  let query = supabase
    .from('questions')
    .select('*')
    .contains('categories', [category])
    .eq('format', 'open');

  if (subcategory) {
    query = query.like('subcategory', subcategory + '%');
  }

  // WHAT THE ROOM HAS ALREADY MET goes out in the same trip as the pool. It
  // does not depend on which questions come back — it is every player's
  // history, filtered against the pool afterwards — and asking for it second
  // was one more round trip in front of every game's countdown. Started first,
  // awaited only on the path that uses it; it already answers [] on a refusal.
  const historyLoaded = playerUserIds.length > 0
    ? fetchQuestionHistoryForUsers(playerUserIds).catch(() => [])
    : null;

  const { data, error } = await query.limit(fetchCount);

  if (error) {
    logger.error('Supabase', 'fetchQuestionsByCategory failed', error);
    return [];
  }

  // Filter out room-used questions
  const excludeSet = new Set(excludeIds);
  const available = excludeSet.size > 0 ? data.filter(q => !excludeSet.has(q.id)) : [...data];

  if (available.length === 0) {
    // Graceful degradation: if ALL questions are excluded, use any from the category
    logger.warn('Supabase', 'All questions excluded, falling back to unfiltered pool');
    return _shuffle(data).slice(0, limit);
  }

  // If no logged-in players, just shuffle and return (guest-only game)
  if (playerUserIds.length === 0) {
    return _fillTo(_shuffle(available).slice(0, limit), data, limit);
  }

  // Question history for all logged-in players in the room (already asked for)
  const history = await historyLoaded;

  const loggedInCount = playerUserIds.length;
  const { fresh, redemption, seenMixed, mastered } =
    bucketQuestionsByHistory(available, history, playerUserIds);

  // Build the final selection (track IDs to prevent duplicates in fallback)
  const selected = [];
  const selectedIds = new Set();
  let freshIdx = 0;
  let redemptionIdx = 0;
  let seenIdx = 0;
  let masteredIdx = 0;

  for (let i = 0; i < limit; i++) {
    // 5% chance per logged-in player of a redemption question
    const redemptionChance = 1 - Math.pow(0.95, loggedInCount); // ~5% for 1 player, ~10% for 2, etc.
    if (redemptionIdx < redemption.length && Math.random() < redemptionChance) {
      const q = redemption[redemptionIdx++];
      selected.push(q); selectedIds.add(q.id);
      continue;
    }

    // Fresh questions first
    if (freshIdx < fresh.length) {
      const q = fresh[freshIdx++];
      selected.push(q); selectedIds.add(q.id);
      continue;
    }

    // Seen but not mastered (least recently seen first)
    if (seenIdx < seenMixed.length) {
      const q = seenMixed[seenIdx++];
      selected.push(q); selectedIds.add(q.id);
      continue;
    }

    // Redemption leftovers
    if (redemptionIdx < redemption.length) {
      const q = redemption[redemptionIdx++];
      selected.push(q); selectedIds.add(q.id);
      continue;
    }

    // Mastered (last resort, least recently seen first)
    if (masteredIdx < mastered.length) {
      const q = mastered[masteredIdx++];
      selected.push(q); selectedIds.add(q.id);
      continue;
    }

    // Absolute fallback: allow room repeats, but skip duplicates
    const unused = data.filter(q => !selectedIds.has(q.id));
    if (unused.length > 0) {
      const q = unused[Math.floor(Math.random() * unused.length)];
      selected.push(q); selectedIds.add(q.id);
    }
  }

  return selected;
}

/**
 * Top a selection up to `limit` from a wider pool, without repeating anything
 * already chosen.
 *
 * THE ROOM ASKED FOR N ROUNDS AND MUST GET N. The smart-selection path has
 * always ended with an "absolute fallback: allow room repeats" for exactly this
 * reason, but the guest-only paths and the wild-card path returned
 * `slice(0, limit)` on a filtered list and simply came up short — and the game
 * then SHRANK ITSELF silently. Reported from a real game: "we were supposed to
 * play 10 rounds and it only did like 7."
 *
 * A repeat the room has already seen is a worse question than a fresh one and a
 * better outcome than a game that quietly drops three rounds. Where even the
 * pool cannot fill it, the caller is told (see js/game/init.js) rather than the
 * count being changed behind the player's back.
 */
function _fillTo(selected, pool, limit) {
  if (selected.length >= limit) return selected.slice(0, limit);
  const taken = new Set(selected.map(q => q.id));
  for (const q of _shuffle([...pool])) {
    if (selected.length >= limit) break;
    if (taken.has(q.id)) continue;
    selected.push(q); taken.add(q.id);
  }
  return selected;
}

/** Fisher-Yates shuffle (in-place, returns same array). */
function _shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Fetch all open-format questions regardless of category (for "All Questions" wild-card mode).
 */
export async function fetchAllOpenQuestions(limit, excludeIds = [], playerUserIds = []) {
  const fetchCount = Math.min(QUESTION_POOL_SIZE, Math.max((limit + excludeIds.length) * 5, 100));
  // In the same trip as the pool — see fetchQuestionsByCategory.
  const historyLoaded = playerUserIds.length > 0
    ? fetchQuestionHistoryForUsers(playerUserIds).catch(() => [])
    : null;
  const { data, error } = await supabase
    .from('questions')
    .select('*')
    .eq('format', 'open')
    .limit(fetchCount);

  if (error) {
    logger.error('Supabase', 'fetchAllOpenQuestions failed', error);
    return [];
  }

  const excludeSet = new Set(excludeIds);
  const available = excludeSet.size > 0 ? data.filter(q => !excludeSet.has(q.id)) : [...data];

  if (available.length === 0) {
    logger.warn('Supabase', 'All questions excluded, falling back to unfiltered pool');
    return _shuffle(data).slice(0, limit);
  }

  if (playerUserIds.length === 0) {
    return _fillTo(_shuffle(available).slice(0, limit), data, limit);
  }

  // Same buckets, same rule as a normal category. These two paths used to keep
  // separate copies of this logic and had drifted into two different
  // definitions of "knows it".
  const history = await historyLoaded;
  const loggedInCount = playerUserIds.length;
  const { fresh, redemption, seenMixed, mastered } =
    bucketQuestionsByHistory(available, history, playerUserIds);

  const selected = [];
  const selectedIds = new Set();
  let freshIdx = 0, redemptionIdx = 0, seenIdx = 0, masteredIdx = 0;
  for (let i = 0; i < limit; i++) {
    const redemptionChance = 1 - Math.pow(0.95, loggedInCount);
    if (redemptionIdx < redemption.length && Math.random() < redemptionChance) {
      selected.push(redemption[redemptionIdx]); selectedIds.add(redemption[redemptionIdx].id); redemptionIdx++; continue;
    }
    if (freshIdx < fresh.length) { selected.push(fresh[freshIdx]); selectedIds.add(fresh[freshIdx].id); freshIdx++; continue; }
    if (seenIdx < seenMixed.length) { selected.push(seenMixed[seenIdx]); selectedIds.add(seenMixed[seenIdx].id); seenIdx++; continue; }
    if (masteredIdx < mastered.length) { selected.push(mastered[masteredIdx]); selectedIds.add(mastered[masteredIdx].id); masteredIdx++; continue; }
    const unused = data.filter(q => !selectedIds.has(q.id));
    if (unused.length > 0) { const q = unused[Math.floor(Math.random() * unused.length)]; selected.push(q); selectedIds.add(q.id); }
  }
  return selected;
}

/**
 * One question for each subject in `subjects`, in that order (an
 * every-question Draft or Random game: the host has already drawn a subject
 * per question). Each subject's questions come through
 * fetchQuestionsByCategory, so the game gets the same "what has this room
 * already met" selection as any other.
 */
export async function fetchQuestionsForSubjects(subjects, excludeIds = [], playerUserIds = []) {
  const need = {};
  for (const s of subjects) need[s] = (need[s] || 0) + 1;
  const cats = Object.keys(need);
  // A few spare each: a question filed under two drawn subjects can only be used once.
  const lists = await Promise.all(
    cats.map(c => fetchQuestionsByCategory(c, need[c] + 3, excludeIds, playerUserIds))
  );
  const bySubject = {};
  cats.forEach((c, i) => { bySubject[c] = lists[i] || []; });

  const taken = new Set();
  const out = [];
  for (const s of subjects) {
    let q = bySubject[s].find(x => !taken.has(x.id));
    if (!q) {
      // The subject ran dry; any unused question beats a shorter game.
      logger.warn('Supabase', `No unused ${s} question left for this game; using another subject`);
      q = lists.flat().find(x => !taken.has(x.id));
    }
    if (q) { out.push(q); taken.add(q.id); }
  }
  return out;
}

/**
 * Fetch questions that are EXCLUSIVELY in wild-card (no other categories).
 * These are the ~19 weird, uncategorizable questions.
 */
export async function fetchExclusiveWildCardQuestions(limit, excludeIds = []) {
  // Fetch questions that contain wild-card, then filter client-side
  // to only those where wild-card is the ONLY category (array length 1)
  const { data, error } = await supabase
    .from('questions')
    .select('*')
    .eq('format', 'open')
    .contains('categories', ['wild-card'])
    .limit(WILDCARD_LIMIT);

  if (error) {
    logger.error('Supabase', 'fetchExclusiveWildCardQuestions failed', error);
    return [];
  }

  // Keep only questions exclusively in wild-card (no other categories)
  const exclusive = data.filter(q => Array.isArray(q.categories) && q.categories.length === 1);

  const excludeSet = new Set(excludeIds);
  const available = excludeSet.size > 0 ? exclusive.filter(q => !excludeSet.has(q.id)) : [...exclusive];
  const picked = _shuffle(available.length > 0 ? available : exclusive).slice(0, limit);
  // ~19 questions exist in this mode, so a room that has played a few games
  // runs the pool down fast. Top up from the whole exclusive set rather than
  // handing back a short list the game will silently turn into fewer rounds.
  return _fillTo(picked, exclusive, limit);
}

/**
 * Fetch question count for "All Questions" wild-card mode (all open-format questions).
 */
export async function fetchAllOpenQuestionCount() {
  const { count, error } = await supabase
    .from('questions')
    .select('id', { count: 'exact', head: true })
    .eq('format', 'open');
  if (error) { logger.error('Supabase', 'fetchAllOpenQuestionCount failed', error); return 0; }
  return count || 0;
}

/**
 * Fetch question count for "True Wild Card" mode (exclusively wild-card questions).
 */
export async function fetchExclusiveWildCardCount() {
  // Can't filter by array length server-side — fetch all wild-card questions and count client-side
  const { data, error } = await supabase
    .from('questions')
    .select('id, categories')
    .eq('format', 'open')
    .contains('categories', ['wild-card']);
  if (error) { logger.error('Supabase', 'fetchExclusiveWildCardCount failed', error); return 0; }
  return (data || []).filter(q => Array.isArray(q.categories) && q.categories.length === 1).length;
}

/**
 * Fetch question history for multiple users.
 * Returns array of { user_id, question_id, times_seen, times_correct, last_seen_at }.
 */
export async function fetchQuestionHistoryForUsers(userIds) {
  if (!userIds || userIds.length === 0) return [];
  const { data, error } = await supabase
    .from('question_history')
    // last_correct is REQUIRED, not optional. bucketQuestionsByHistory reads it
    // to decide whether somebody currently knows a question, and falls back to
    // times_correct > 0 when it is null — so omitting it here would not error,
    // it would silently revert every player to the old rule and nothing would
    // look wrong anywhere.
    .select('user_id, question_id, times_seen, times_correct, last_correct, last_seen_at')
    .in('user_id', userIds);
  if (error) {
    logger.error('Supabase', 'fetchQuestionHistoryForUsers failed', error);
    return [];
  }
  return data || [];
}

/**
 * Fetch a single random question by category and difficulty.
 * Used for the final question after difficulty vote.
 * Excludes any questionIds already used in this game.
 */
export async function fetchQuestionByDifficulty(category, difficulty, excludeIds = [], subcategory = null) {
  let query;

  if (subcategory === '__all_questions__') {
    // All Questions wild-card: any category, just match difficulty
    query = supabase.from('questions').select('*')
      .eq('format', 'open')
      .eq('difficulty', difficulty);
  } else if (subcategory === '__true_wild_card__') {
    // True Wild Card: only wild-card-exclusive questions
    query = supabase.from('questions').select('*')
      .eq('format', 'open')
      .contains('categories', ['wild-card'])
      .eq('difficulty', difficulty);
  } else {
    query = supabase.from('questions').select('*')
      .contains('categories', [category])
      .eq('format', 'open')
      .eq('difficulty', difficulty);
    if (subcategory) {
      query = query.like('subcategory', subcategory + '%');
    }
  }

  query = query.limit(DIFFICULTY_QUESTION_LIMIT);

  let { data, error } = await query;
  if (error || !data || data.length === 0) {
    logger.warn('Supabase', 'fetchQuestionByDifficulty: no questions found for ' + difficulty);
    return null;
  }

  // True Wild Card: filter client-side to exclusively wild-card
  if (subcategory === '__true_wild_card__') {
    data = data.filter(q => Array.isArray(q.categories) && q.categories.length === 1);
    if (data.length === 0) return null;
  }

  // Filter out already-used questions
  const available = excludeIds.length > 0
    ? data.filter(q => !excludeIds.includes(q.id))
    : data;

  if (available.length === 0) return data[Math.floor(Math.random() * data.length)]; // Fallback: allow repeats
  return available[Math.floor(Math.random() * available.length)];
}

/**
 * Fetch questions by their IDs (preserves order via client-side sort).
 */
export async function fetchQuestionsByIds(questionIds) {
  const { data, error } = await supabase
    .from('questions')
    .select('*')
    .in('id', questionIds);

  if (error) {
    logger.error('Supabase', 'fetchQuestionsByIds failed', error);
    return [];
  }

  // Preserve order of questionIds
  const idMap = {};
  for (const q of (data || [])) idMap[q.id] = q;
  return questionIds.map(id => idMap[id]).filter(Boolean);
}

/**
 * Record ONE NEW ATTEMPT at a question. Increments times_seen (always) and
 * times_correct (if correct).
 *
 * These are COUNTERS, not a verdict, and that is the whole reason
 * amendQuestionHistory and revokeQuestionHistory below exist. player_stats_
 * computed derives accuracy as SUM(times_correct) / SUM(times_seen), so every
 * extra call here permanently dilutes the player's accuracy by one attempt
 * they never made.
 *
 * Call this exactly once per player, per question, per round — from doReveal.
 * A host changing their mind afterwards is not a second attempt; a
 * disqualified round is not an attempt at all.
 *
 * SINCE MIGRATION 055 THIS IS REFUSED, AND THAT IS THE POINT. It is the only
 * place in `js/` that writes question_history directly, and a direct write is
 * exactly what made every number in the app forgeable: a signed-in person could
 * set their own times_correct for the whole bank in one request, without
 * playing. Every legitimate write now goes through record_round_history (043),
 * amend_question_history or revoke_question_history (041).
 *
 * It is kept, rather than deleted, as the last resort for a room where
 * record_round_history is unreachable — the reveal calls this only when that
 * function fails. What it must NOT do is fail quietly: a refused UPDATE reports
 * success with zero rows, which is the single most misleading thing this
 * database does (CLAUDE.md #4, #5). So both branches now say which of the two
 * things happened, and name 055, so the next session reading a 42501 in a
 * console does not go hunting for a bug that is a permission working.
 *
 * It logs rather than toasting, deliberately. This is background stat
 * recording and the round has already been scored on screen; a toast per player
 * per round is the noise that teaches people to ignore real warnings.
 */
export async function upsertQuestionHistory(userId, questionId, isCorrect) {
  // .limit(1), NOT .maybeSingle(), and the read error is CHECKED — both for the
  // reason CLAUDE.md #10 records one table along.
  //
  // maybeSingle() ERRORS when more than one row matches. This function is a
  // read-then-write on (user_id, question_id) and there is no unique index
  // guaranteeing one row — record_round_history is deliberately written
  // update-then-insert rather than ON CONFLICT for exactly that reason. So a
  // single duplicate pair, however it arose, made the read error; the error was
  // discarded, `existing` came back undefined, and this INSERTED ANOTHER ROW.
  // Every reveal of that question added one more, forever.
  //
  // That is not cosmetic here. Accuracy is SUM(times_correct) / SUM(times_seen)
  // across these rows, so each duplicate is a permanent extra attempt the player
  // never made — the worst version of the fault this function's own comment
  // warns about.
  //
  // A FAILED READ IS NOT AN ABSENT ROW. Inserting when we could not tell is the
  // step that creates the duplicate, so an error stops here instead. Losing one
  // attempt costs a fraction of a percent that the next sighting corrects
  // (migration 040 reads the most recent verdict); a duplicate cannot be undone
  // from inside the app at all.
  const { data: rows, error: readError } = await supabase
    .from('question_history')
    .select('id, times_seen, times_correct')
    .eq('user_id', userId)
    .eq('question_id', questionId)
    .limit(1);
  if (readError) {
    logger.error('Supabase', 'upsertQuestionHistory read failed — not writing, an insert here would duplicate the row', readError);
    return;
  }
  const existing = (rows || [])[0] || null;

  if (existing) {
    // .select() so the ROW COUNT is visible. Without it a refusal under 055 is
    // indistinguishable from a successful write — no error, nothing changed —
    // and this would go on reporting that it had recorded the round.
    const { data: updated, error } = await supabase.from('question_history').update({
      times_seen: existing.times_seen + 1,
      times_correct: existing.times_correct + (isCorrect ? 1 : 0),
      last_correct: isCorrect,
      last_seen_at: new Date().toISOString()
    }).eq('id', existing.id).select('id');
    if (error) logger.error('Supabase', 'upsertQuestionHistory update failed', error);
    else if (!updated || updated.length === 0) {
      logger.warn('Supabase', 'upsertQuestionHistory update changed nothing — expected since migration 055; the round should have been recorded by record_round_history');
    }
  } else {
    const { error } = await supabase.from('question_history').insert({
      user_id: userId,
      question_id: questionId,
      times_seen: 1,
      times_correct: isCorrect ? 1 : 0,
      last_correct: isCorrect,
      last_seen_at: new Date().toISOString()
    });
    if (error?.code === '42501') {
      logger.warn('Supabase', 'upsertQuestionHistory refused — expected since migration 055; the round should have been recorded by record_round_history');
    } else if (error) {
      logger.error('Supabase', 'upsertQuestionHistory insert failed', error);
    }
  }
}

/**
 * The host flipped their judgement of an attempt that was already recorded.
 *
 * Corrects the verdict WITHOUT counting a second attempt. All three override
 * paths — the reveal screen, the scores screen and the review overlay — used
 * upsertQuestionHistory, which meant a host correcting a wrong-marked answer
 * gave the player times_seen=2, times_correct=1: 50% accuracy on a question
 * they got right and the host agreed they got right. The correction made the
 * number worse than leaving it alone.
 *
 * last_correct holds the verdict of the most recent attempt, which is exactly
 * the one being flipped, so it is enough to know which way to move
 * times_correct. No row means nothing was recorded to amend.
 */
/**
 * Record one round's history for EVERY signed-in player in the room, once.
 *
 * Called by the host only. Replaces the old arrangement where each browser
 * wrote its own row at the reveal — under which a phone asleep at that moment
 * recorded nothing and a phone awake recorded a miss. The same event produced
 * two different permanent records depending on the hardware, so somebody with
 * a worse connection had a better accuracy.
 *
 * The owner settled the question that decides this: A MISS IS A MISS. It
 * already scores 0 and burns a wager exactly as being present and wrong does,
 * so it counts in accuracy the same way. Proficiency reads the most recent
 * verdict (migration 040), so it is undoable by getting the question right.
 *
 * Safe to call more than once for the same round — the function marks the
 * answer rows it has counted and skips them next time. It has to be: this
 * fires from a phase transition, and Realtime does not promise those arrive
 * exactly once.
 *
 * Falls back to nothing if migration 043 is unapplied; `recordOwnHistory`
 * below is what runs until then.
 */
/**
 * Per-question play record, for the difficulty line on the reveal.
 *
 * Reads `question_health`, NOT `question_stats`. The underlying table is locked
 * to visitors deliberately — every write goes through a SECURITY DEFINER
 * function so a player cannot forge question performance — but the view over it
 * is readable, which is what makes this possible from a player's browser at all.
 *
 * Returns null on any failure, and the caller falls back to the question's
 * stored difficulty. Nobody should lose a reveal because a stat did not load.
 */
export async function fetchQuestionPlayStats(questionId) {
  if (!questionId) return null;
  const { data, error } = await supabase
    .from('question_health')
    .select('times_asked, times_correct')
    .eq('id', questionId)
    .maybeSingle();
  if (error) {
    logger.warn('Supabase', 'fetchQuestionPlayStats failed', error);
    return null;
  }
  return data || null;
}

export async function recordRoundHistory(roomId, questionId) {
  if (!roomId || !questionId) {
    logger.warn('Supabase', 'recordRoundHistory called without room or question', { roomId, questionId });
    return { ok: false, recorded: 0 };
  }
  const { data, error } = await supabase.rpc('record_round_history', {
    p_room_id: roomId,
    p_question_id: questionId
  });
  if (error) {
    logger.error('Supabase', 'recordRoundHistory failed', error);
    return { ok: false, recorded: 0, error };
  }
  return { ok: true, recorded: Number(data) || 0 };
}

export async function amendQuestionHistory(userId, questionId, isCorrect, roomId) {
  // Through the database, NOT a direct UPDATE. question_history is scoped to
  // its owner (migration 011: UPDATE USING user_id = auth.uid()), so a host
  // correcting somebody else's answer was silently refused — zero rows, no
  // error. The correction landed on the host's own row and nowhere else.
  //
  // amend_question_history (migration 041) runs as the table owner and checks
  // that the player really answered that question in that room before it
  // touches anything. roomId is therefore required; without it the guard has
  // nothing to verify and the function returns without doing anything.
  if (!userId || !questionId || !roomId) {
    logger.warn('Supabase', 'amendQuestionHistory called without room context', { userId, questionId, roomId });
    return;
  }
  const { error } = await supabase.rpc('amend_question_history', {
    p_user_id: userId,
    p_question_id: questionId,
    p_room_id: roomId,
    p_is_correct: !!isCorrect
  });
  if (error) logger.error('Supabase', 'amendQuestionHistory failed', error);
}

/**
 * The round was disqualified — take the attempt back out of the record.
 *
 * A disqualified question is one the host has declared should not have been
 * asked, so it must count neither for nor against anybody. Previously the
 * disqualify handler called upsertQuestionHistory(..., false), which recorded
 * a THIRD thing: an extra attempt, marked wrong. The one action whose entire
 * purpose is "this round does not count" was the action that damaged accuracy
 * most.
 *
 * If this was the player's only sighting of the question the row goes
 * entirely. Otherwise the counters step back one attempt, and last_correct
 * falls back to "have they ever got this right" — the true previous verdict
 * is not stored anywhere, and this is the closest honest answer.
 */
export async function revokeQuestionHistory(userId, questionId, roomId) {
  // Same reason as amendQuestionHistory, plus one of its own: question_history
  // has NO DELETE policy for anybody, so the "this was their only sighting,
  // remove the row" branch could never work from a client at all. The function
  // owns the table and can.
  if (!userId || !questionId || !roomId) {
    logger.warn('Supabase', 'revokeQuestionHistory called without room context', { userId, questionId, roomId });
    return;
  }
  const { error } = await supabase.rpc('revoke_question_history', {
    p_user_id: userId,
    p_question_id: questionId,
    p_room_id: roomId
  });
  if (error) logger.error('Supabase', 'revokeQuestionHistory failed', error);
}

/**
 * Fetch mastery counts per category for a user.
 * "Mastered" = last_correct is true in question_history.
 * Returns array of { category, subcategory, mastered }.
 */
export async function fetchMasteryCounts(userId) {
  const { data, error } = await supabase
    .rpc('get_mastery_counts', { p_user_id: userId });
  if (error) {
    // RPC may not exist — fall back to client-side query
    logger.warn('Supabase', 'fetchMasteryCounts RPC failed, using fallback', error);
    return _fetchMasteryCountsFallback(userId);
  }
  return data || [];
}

async function _fetchMasteryCountsFallback(userId) {
  const { data, error } = await supabase
    .from('question_history')
    .select('question_id, last_correct')
    .eq('user_id', userId)
    .eq('last_correct', true);
  if (error || !data) return [];

  // Look up each question's category — batch in chunks to avoid URL length limits
  const qIds = data.map(d => d.question_id);
  if (qIds.length === 0) return [];

  const BATCH = TITLE_BATCH_SIZE;
  const questions = [];
  for (let i = 0; i < qIds.length; i += BATCH) {
    const chunk = qIds.slice(i, i + BATCH);
    const { data: batch } = await supabase
      .from('questions')
      .select('id, categories, subcategory')
      .in('id', chunk);
    if (batch) questions.push(...batch);
  }
  if (questions.length === 0) return [];

  // Count per category + subcategory
  const counts = {};
  for (const q of questions) {
    const cats = Array.isArray(q.categories) ? q.categories : [];
    for (const cat of cats) {
      const key = `${cat}|${q.subcategory || ''}`;
      if (!counts[key]) counts[key] = { category: cat, subcategory: q.subcategory || null, mastered: 0 };
      counts[key].mastered++;
    }
  }
  return Object.values(counts);
}

// ============================================
// QUESTION FEEDBACK
// ============================================

export async function upsertQuestionFeedback({ questionId, roomId, playerName, feedbackType, flagReason, flagNote, voterId }) {
  if (!voterId) {
    logger.error('Supabase', 'upsertQuestionFeedback called without voterId');
    return { error: { message: 'missing voterId' } };
  }
  // Keyed on voter_id, so one person rates a question once no matter how many
  // games they play it in. Changing your mind updates the existing row rather
  // than adding another vote. room_id and player_name are kept for context.
  // .select() so the ROW COUNT can be checked, not just the error. An RLS
  // refusal returns no error at all — it writes nothing and reports success —
  // which is the single most misleading thing this database does and the reason
  // writeSucceeded exists (CLAUDE.md #4 and #5).
  //
  // This matters here more than almost anywhere. question_feedback reads empty
  // on the live database, and a playtest reported flags not reaching the admin
  // page. Without a row check there is no way to tell a refused write from
  // nobody having rated anything: both look exactly like silence. Now a player
  // whose rating does not save is told, and the next playtest produces evidence
  // instead of another shrug.
  const write = (reason, note) => supabase
    .from('question_feedback')
    .upsert({
      question_id: questionId,
      voter_id: voterId,
      room_id: roomId,
      player_name: playerName,
      feedback_type: feedbackType,
      flag_reason: reason || null,
      // Only ever sent for the "Other" reason. Trimmed and capped client-side
      // as well as by the CHECK in migration 039, because a value the database
      // rejects arrives as a failed flag rather than a flag without a note.
      flag_note: note ? String(note).trim().slice(0, 280) : null
    }, { onConflict: 'question_id,voter_id' })
    .select();

  let result = await write(flagReason, flagNote);
  // Migration 083 widens the list of reasons the database accepts. Until it is
  // run a new reason is refused (23514), so file it as "Other" with the reason
  // as its note: the report still arrives, and still says what it says.
  if (result.error?.code === '23514' && flagReason && flagReason !== 'other') {
    result = await write('other', flagNote || flagReason.replace(/_/g, ' '));
  }

  const ok = writeSucceeded('Save feedback', result, "Couldn't save your rating");
  return { error: ok ? null : (result.error || { message: 'feedback write affected zero rows' }) };
}

/**
 * Archive every live flag on a question (migration 083). `resolution` is
 * 'fixed', 'removed' or 'unflagged'.
 *
 * NO FALLBACK TO DELETING. That is what this replaced, and before the SQL is
 * run it would destroy exactly the record it exists to keep.
 */
export async function archiveQuestionFlags(questionId, resolution) {
  const { data, error } = await supabase.rpc('op_admin_archive_flags', {
    p_question_id: questionId, p_resolution: resolution
  });
  if (error) {
    const unavailable = error.code === 'PGRST202' || /could not find the function/i.test(error.message || '');
    if (!unavailable) logger.error('Supabase', 'op_admin_archive_flags failed', error);
    return { ok: false, refused: false, unavailable };
  }
  // null is "you are not an admin"; 0 is "none left to archive", which is fine.
  return { ok: data !== null, refused: data === null, unavailable: false };
}

/**
 * How often each question has been flagged and dealt with before. An empty
 * object when the archive cannot be read: this only ever adds a line.
 */
export async function fetchFlagArchive(questionIds) {
  if (!questionIds?.length) return {};
  const { data, error } = await supabase
    .from('flag_archive')
    .select('question_id, resolution, resolved_at')
    .in('question_id', questionIds)
    .order('resolved_at', { ascending: false });
  if (error) {
    logger.warn('Supabase', 'fetchFlagArchive: archive not readable', error);
    return {};
  }
  const byQuestion = {};
  for (const row of (data || [])) (byQuestion[row.question_id] ||= []).push(row);
  return byQuestion;
}

export async function deleteQuestionFeedbackByVoter({ questionId, voterId }) {
  if (!voterId) return { error: { message: 'missing voterId' } };
  const { error } = await supabase
    .from('question_feedback')
    .delete()
    .eq('question_id', questionId)
    .eq('voter_id', voterId);
  if (error) logger.error('Supabase', 'deleteQuestionFeedbackByVoter failed', error);
  return { error };
}

export async function fetchQuestionFeedback(voterId) {
  if (!voterId) return [];
  // Everything this voter has ever rated, so previous choices show as already
  // selected even in a brand new game.
  const { data, error } = await supabase
    .from('question_feedback')
    .select('question_id, feedback_type, flag_reason')
    .eq('voter_id', voterId);
  if (error) { logger.error('Supabase', 'fetchQuestionFeedback failed', error); return []; }
  return data || [];
}


// ============================================
// CATEGORY PLAY COUNTS
// ============================================

export async function fetchCategoryPlayCounts() {
  // RPC returns sitewide aggregate counts from game_plays (all players, including guests).
  // Shape: { category, subcategory (null for cat-level), play_count }
  const { data, error } = await supabase.rpc('get_category_play_counts');

  if (error) {
    // null, not {}: an empty map reads as "0 plays" on every card, which is a
    // claim the database never made. The caller leaves the line blank instead.
    logger.error('Supabase', 'fetchCategoryPlayCounts failed', error);
    return null;
  }

  // Build a flat map: 'history' → count, 'history/ancient' → count
  const counts = {};
  for (const row of (data || [])) {
    if (!row.subcategory) {
      // Category-level total
      counts[row.category] = (counts[row.category] || 0) + (row.play_count || 0);
    } else {
      // Subcategory-level: key = 'category/subcategory'
      const key = `${row.category}/${row.subcategory}`;
      counts[key] = (counts[key] || 0) + (row.play_count || 0);
    }
  }
  return counts;
}

/**
 * Record how one player did on one question, for the admin Question Health
 * page. Guests included — this is the only durable, complete source of
 * per-question performance:
 *   - `answers` is deleted when a room is cleaned up
 *   - `question_history` is keyed on user_id, so guests record nothing
 *
 * `overridden` means the host disagreed with the automatic judgement, which is
 * the strongest signal that a question's acceptable_answers list is missing a
 * valid answer.
 *
 * Called by the host only, once per question, so counts are not multiplied by
 * the number of devices in the room.
 */
export async function recordQuestionOutcome(questionId, isCorrect, overridden) {
  if (!questionId) return;
  const { error } = await supabase.rpc('record_question_outcome', {
    p_question_id: questionId,
    p_is_correct: !!isCorrect,
    p_overridden: !!overridden,
  });
  if (error) logger.error('Supabase', 'recordQuestionOutcome failed', error);
}

/**
 * Record WHAT somebody typed, so the common answers to a question can be seen.
 *
 * Deliberately does not record who typed it, or whether it was judged correct.
 * The verdict depends on which host was judging and whether they overrode it,
 * which makes it noise; question_stats already tracks correctness separately.
 * The text and the count are objective.
 *
 * The point is finding bad answer keys without anyone having to notice: eleven
 * people typing "JFK" and being marked wrong is one missing acceptable answer,
 * not eleven wrong people. It also supplies real wrong answers for bots, so
 * none has to be invented.
 *
 * Host only, once per player per question, same as recordQuestionOutcome —
 * otherwise every device in the room would count the same answer again.
 */
export async function recordAnswerText(questionId, answerText) {
  if (!questionId) return;
  const text = (answerText || '').trim();
  // A blank is somebody running out of time. It says nothing about the
  // question, and counting it would bury the real answers under it.
  if (!text) return;
  const { error } = await supabase.rpc('record_answer_text', {
    p_question_id: questionId,
    p_answer: text,
  });
  if (error) logger.error('Supabase', 'recordAnswerText failed', error);
}

/**
 * Every distinct answer given to a question, most common first.
 * Read by the admin page, next to the box for adding acceptable answers.
 */
export async function fetchAnswerTally(questionId, limit = 25) {
  if (!questionId) return [];
  const { data, error } = await supabase
    .from('answer_tally')
    .select('answer_shown, times_given, last_seen')
    .eq('question_id', questionId)
    .order('times_given', { ascending: false })
    .limit(limit);
  if (error) {
    logger.error('Supabase', 'fetchAnswerTally failed', error);
    return [];
  }
  return data || [];
}
