-- ============================================
-- Oracle Party — the server's game rules, run against a real Postgres
--
-- Driven by scripts/verify-sql.mjs against a throwaway database. Every row it
-- emits is `check | got | want`, and the script fails on any row where the two
-- differ. Written as data rather than as assertions so a failure names the rule
-- that broke rather than a line number.
--
-- Everything here is about op_submit_answer and op_fill_blank_answers in
-- migration 046. The rules being pinned are the ones that would silently cost
-- somebody points if they moved.
-- ============================================

CREATE TEMP TABLE result (ord serial, check_name text, got text, want text);

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  alice uuid := gen_random_uuid();
  bob uuid := gen_random_uuid();
  q uuid[] := ARRAY[]::uuid[];
  qid uuid;
  res record;
  n int;
BEGIN
  -- Four questions: three regular rounds (0,1,2) and the final wager at 3.
  FOR i IN 1..4 LOOP
    qid := gen_random_uuid();
    INSERT INTO questions (id, question, correct_answer, acceptable_answers, format)
    VALUES (qid, 'Q' || i, CASE i WHEN 1 THEN 'Napoleon' WHEN 2 THEN 'Tokyo'
                                  WHEN 3 THEN '1969'     ELSE 'Marie Antoinette' END,
            CASE i WHEN 2 THEN ARRAY['Edo'] ELSE ARRAY[]::text[] END, 'open');
    q := q || qid;
  END LOOP;

  INSERT INTO rooms (id, code, question_ids, current_question, questions_per_game,
                     question_timer, question_started_at, game_phase)
  -- A random code, not a fixed one: rooms.code is UNIQUE, so a hardcoded value
  -- made this script runnable exactly once per database. verify-sql.mjs always
  -- starts a fresh one and so never saw it, but running it by hand against an
  -- existing scratch database failed on the second go — and the failure looked
  -- like a broken rule rather than a broken fixture.
  VALUES (rid, lpad((random() * 999999)::int::text, 6, '0'), q, 0, 3, 30, now(), 'question');

  INSERT INTO players (id, room_id, display_name, is_host, joined_at)
  VALUES (alice, rid, 'Alice', true, now() - interval '2 min'),
         (bob,   rid, 'Bob',   false, now() - interval '1 min');

  -- ---- the verdict, and that it is the SERVER's ----------------------------
  SELECT * INTO res FROM op_submit_answer(rid, alice, 0, 'napolean', 3);
  INSERT INTO result (check_name, got, want) VALUES
    ('a typo is still correct', res.is_correct::text, 'true'),
    ('a correct answer earns its wager', res.score_earned::text, '3'),
    ('nothing is rejected', coalesce(res.rejected, '-'), '-');

  SELECT * INTO res FROM op_submit_answer(rid, bob, 0, 'Wellington', 1);
  INSERT INTO result (check_name, got, want) VALUES
    ('a wrong answer is wrong', res.is_correct::text, 'false'),
    ('a wrong REGULAR answer never subtracts', res.score_earned::text, '0');

  -- ---- editing your answer before the timer ends ---------------------------
  SELECT * INTO res FROM op_submit_answer(rid, bob, 0, 'Napoleon', 1);
  INSERT INTO result (check_name, got, want) VALUES
    ('changing your mind in time is allowed', res.is_correct::text, 'true');
  INSERT INTO result (check_name, got, want)
  SELECT 'editing does not add a second row', count(*)::text, '1'
  FROM answers WHERE room_id = rid AND player_id = bob AND question_number = 0;

  -- ...but the WAGER cannot be re-chosen, which is how one value got spent twice
  SELECT * INTO res FROM op_submit_answer(rid, bob, 0, 'Napoleon', 3);
  INSERT INTO result (check_name, got, want) VALUES
    ('the wager cannot be changed by re-editing', res.wager::text, '1');

  -- ---- guards that did not exist before ------------------------------------
  SELECT * INTO res FROM op_submit_answer(rid, alice, 2, 'anything', 2);
  INSERT INTO result (check_name, got, want) VALUES
    ('cannot answer a round that is not on screen', coalesce(res.rejected, '-'), 'not the current question');

  SELECT * INTO res FROM op_submit_answer(rid, gen_random_uuid(), 0, 'Napoleon', 1);
  INSERT INTO result (check_name, got, want) VALUES
    ('cannot answer as somebody not in the room', coalesce(res.rejected, '-'), 'not in this room');

  -- ---- a spent wager is not offered twice ----------------------------------
  UPDATE rooms SET current_question = 1, question_started_at = now() WHERE id = rid;
  SELECT * INTO res FROM op_submit_answer(rid, alice, 1, 'Tokyo', 3);
  INSERT INTO result (check_name, got, want) VALUES
    ('asking for a spent wager gets the lowest unspent one', res.wager::text, '1'),
    ('an accepted alternate still counts', res.is_correct::text, 'true');

  -- ---- blanks ---------------------------------------------------------------
  n := op_fill_blank_answers(rid, 1);
  INSERT INTO result (check_name, got, want) VALUES
    ('the blank fill writes a row for whoever is missing', n::text, '1');
  -- 2, not 1: Bob spent wager 1 on round 0, and this is the rule that makes
  -- missing a round cost exactly what being present and wrong costs. A shared
  -- hardcoded 1 is what let one player spend the same value twice.
  INSERT INTO result (check_name, got, want)
  SELECT 'a missed round burns the player''s own lowest UNSPENT wager', wager::text, '2'
  FROM answers WHERE room_id = rid AND player_id = bob AND question_number = 1;

  n := op_fill_blank_answers(rid, 1);
  INSERT INTO result (check_name, got, want) VALUES
    ('calling it again writes nothing, so any phone may call it', n::text, '0');

  INSERT INTO result (check_name, got, want)
  SELECT 'a blank never overwrites a real answer', submitted_answer, 'Tokyo'
  FROM answers WHERE room_id = rid AND player_id = alice AND question_number = 1;

  -- ---- the timer -----------------------------------------------------------
  UPDATE rooms SET current_question = 2, question_started_at = now() - interval '5 min'
   WHERE id = rid;
  SELECT * INTO res FROM op_submit_answer(rid, alice, 2, '1969', 2);
  INSERT INTO result (check_name, got, want) VALUES
    ('an answer after the timer is refused', coalesce(res.rejected, '-'), 'time is up');

  UPDATE rooms SET question_started_at = now() WHERE id = rid;
  SELECT * INTO res FROM op_submit_answer(rid, alice, 2, '1969', 2);
  INSERT INTO result (check_name, got, want) VALUES
    ('and accepted inside it', res.is_correct::text, 'true');

  -- The digit guard, which is the difference between a near miss and a wrong
  -- year. This is the rule most likely to be quietly lost in a rewrite.
  SELECT * INTO res FROM op_submit_answer(rid, bob, 2, '1968', 1);
  INSERT INTO result (check_name, got, want) VALUES
    ('a wrong year is not a typo', res.is_correct::text, 'false');

  -- ---- the final round is the only one that subtracts -----------------------
  UPDATE rooms SET current_question = 3, question_started_at = now() WHERE id = rid;

  SELECT * INTO res FROM op_submit_answer(rid, alice, 3, 'Antoinette', 20);
  INSERT INTO result (check_name, got, want) VALUES
    ('the final round pays the wager', res.score_earned::text, '20');

  SELECT * INTO res FROM op_submit_answer(rid, bob, 3, 'Napoleon', 20);
  INSERT INTO result (check_name, got, want) VALUES
    ('and the final round TAKES it', res.score_earned::text, '-20');

  -- A wager nobody was offered. The three buttons are 0, 10 and 20.
  UPDATE answers SET wager = NULL WHERE room_id = rid AND question_number = 3;
  SELECT * INTO res FROM op_submit_answer(rid, bob, 3, 'Napoleon', 500);
  INSERT INTO result (check_name, got, want) VALUES
    ('a final wager off the menu becomes 0', res.wager::text, '0');

  -- Somebody who never touched the screen must wager NOTHING, not the 20 the
  -- interface defaults to. That default is there to punish indecision;
  -- committing it on a timeout would punish absence instead.
  DELETE FROM answers WHERE room_id = rid AND question_number = 3;
  n := op_fill_blank_answers(rid, 3);
  INSERT INTO result (check_name, got, want)
  SELECT 'a blank final wager is 0, not the 20 the screen defaults to',
         coalesce(sum(abs(coalesce(score_earned, 0))), 0)::text, '0'
  FROM answers WHERE room_id = rid AND question_number = 3;

  -- ---- the clock is the DATABASE's, not a phone's --------------------------
  -- 046 compares the stamp against now(). If a phone's estimate of the server
  -- clock is slow, every answer in the room is refused as late; if it is fast,
  -- the timer never expires. Stamping from now() removes the disagreement by
  -- construction rather than tolerating it.
  UPDATE rooms SET game_phase = 'question', current_question = 1,
                   question_started_at = now() - interval '10 min' WHERE id = rid;
  DECLARE stamped timestamptz; after timestamptz;
          ancient timestamptz := timestamptz '2020-01-01 00:00:00Z';
  BEGIN
    -- BEWARE: now() IS TRANSACTION TIME in Postgres, frozen for the whole of
    -- this DO block. Two earlier versions of this check compared stamps taken
    -- before and after a call and could not tell a refusal from a restamp,
    -- because both produced the identical value — deleting the guard changed
    -- nothing either could see. An ancient marker is unambiguous: either it is
    -- still there or it is not.
    UPDATE rooms SET game_phase = 'question', current_question = 1,
                     question_started_at = ancient WHERE id = rid;
    stamped := op_start_clock(rid, 'question', 1);
    INSERT INTO result (check_name, got, want) VALUES
      ('starting a round stamps it with the database clock',
       (abs(extract(epoch FROM (now() - stamped))) < 5)::text, 'true');

    -- A host whose screen is behind must not reset a timer everybody else is
    -- already partway through.
    UPDATE rooms SET question_started_at = ancient WHERE id = rid;
    stamped := op_start_clock(rid, 'question', 0);       -- the room is on 1
    SELECT question_started_at INTO after FROM rooms WHERE id = rid;
    INSERT INTO result (check_name, got, want) VALUES
      ('a stale caller cannot restart the round everyone is in',
       (after = ancient)::text, 'true'),
      -- AND IS TOLD NOTHING HAPPENED. Handing back the stamp already on the
      -- room let the caller mistake the LAST round's clock for this round's —
      -- a twenty-second final wager opened already expired and locked the host
      -- at 0 before they could choose. Found in a live game.
      ('and is told nothing was stamped, not handed a stale clock',
       (stamped IS NULL)::text, 'true');

    -- Same for a caller that has the question right but the phase wrong.
    stamped := op_start_clock(rid, 'reveal', 1);
    SELECT question_started_at INTO after FROM rooms WHERE id = rid;
    INSERT INTO result (check_name, got, want) VALUES
      ('nor one that has the phase wrong', (after = ancient)::text, 'true');

    -- THE FINAL ROUND'S PHASE IS 'final_question'. The caller that asks for
    -- 'question' on it is a stale caller and is refused — correctly — so the
    -- client has to ask for the right one. It did not, and the last question of
    -- every game would have opened with the previous round's clock already
    -- most of the way through it.
    UPDATE rooms SET game_phase = 'final_question', current_question = 3,
                     question_started_at = ancient WHERE id = rid;
    stamped := op_start_clock(rid, 'question', 3);
    SELECT question_started_at INTO after FROM rooms WHERE id = rid;
    INSERT INTO result (check_name, got, want) VALUES
      ('asking for the wrong phase on the final round is refused', (after = ancient)::text, 'true'),
      ('and that refusal is NULL too', (stamped IS NULL)::text, 'true');
    stamped := op_start_clock(rid, 'final_question', 3);
    INSERT INTO result (check_name, got, want) VALUES
      ('asking for the right one starts its clock',
       (abs(extract(epoch FROM (now() - stamped))) < 5)::text, 'true');
  END;

  -- ---- a blank final answer keeps the wager it locked -----------------------
  --
  -- "I bet 20 on the final question and it wagered 0." The blank fill converted
  -- the locked placeholder AND zeroed the wager, so an answer arriving a moment
  -- later inherited that 0 — the rule that a locked final wager cannot be
  -- revised read the number the fill had just written. What a blank COSTS is
  -- the score; the wager the player chose is theirs.
  DELETE FROM answers WHERE room_id = rid AND question_number = 3;
  INSERT INTO answers (room_id, player_id, question_number, submitted_answer, wager)
  VALUES (rid, alice, 3, '__WAGER_LOCKED__', 20);
  n := op_fill_blank_answers(rid, 3);
  INSERT INTO result (check_name, got, want)
  SELECT 'a blank final answer keeps the wager the player locked', wager::text, '20'
  FROM answers WHERE room_id = rid AND player_id = alice AND question_number = 3;
  INSERT INTO result (check_name, got, want)
  SELECT 'and LOSES it — a bet is a bet (079, owner 2026-11-02)', score_earned::text, '-20'
  FROM answers WHERE room_id = rid AND player_id = alice AND question_number = 3;
  -- Somebody who never locked a bet has no placeholder, gets a blank at 0,
  -- and loses nothing: absence alone is still free.
  INSERT INTO result (check_name, got, want)
  SELECT 'a final blank with no locked bet still costs nothing',
         score_earned::text || '/' || wager::text, '0/0'
  FROM answers WHERE room_id = rid AND player_id <> alice AND question_number = 3
  ORDER BY player_id LIMIT 1;

  -- ...and an answer that lands just after the fill is judged on 20, not 0.
  UPDATE rooms SET current_question = 3, question_started_at = now() WHERE id = rid;
  SELECT * INTO res FROM op_submit_answer(rid, alice, 3, 'Marie Antoinette', 20);
  INSERT INTO result (check_name, got, want) VALUES
    ('an answer arriving after the fill still wagers what was locked', res.wager::text, '20'),
    ('and is paid on it', res.score_earned::text, '20');

  -- ---- the final question runs 15 seconds longer (080, owner 2026-11-02) ---
  -- 40s into a 30s clock: past a regular round's 33s allowance, inside the
  -- final round's 48s. Both directions, or a clock that ignored the phase
  -- (or extended EVERY round) would pass.
  UPDATE rooms SET game_phase = 'final_question', current_question = 3,
                   question_timer = 30, question_started_at = now() - interval '40 seconds' WHERE id = rid;
  SELECT * INTO res FROM op_submit_answer(rid, alice, 3, 'Marie Antoinette', 20);
  INSERT INTO result (check_name, got, want) VALUES
    ('the final question takes an answer 40s into a 30s clock', coalesce(res.rejected, 'accepted'), 'accepted');
  INSERT INTO result (check_name, got, want) VALUES
    ('and the backstop waits for the longer clock',
     (SELECT op_advance_deadline(r) > now() FROM rooms r WHERE r.id = rid)::text, 'true');
  UPDATE rooms SET game_phase = 'question' WHERE id = rid;
  SELECT * INTO res FROM op_submit_answer(rid, alice, 3, 'Marie Antoinette', 20);
  INSERT INTO result (check_name, got, want) VALUES
    ('a regular round gets no extra time', coalesce(res.rejected, 'accepted'), 'time is up');
  UPDATE rooms SET question_started_at = now() WHERE id = rid;

  -- ---- __WAGER_LOCKED__ is not an answer ------------------------------------
  -- Locking a final wager writes a placeholder row. If the blank fill treated
  -- it as an answer, somebody who locked a wager and then said nothing would
  -- never be given their zero.
  DELETE FROM answers WHERE room_id = rid AND question_number = 3;
  INSERT INTO answers (room_id, player_id, question_number, submitted_answer, wager)
  VALUES (rid, alice, 3, '__WAGER_LOCKED__', 10);
  n := op_fill_blank_answers(rid, 3);
  INSERT INTO result (check_name, got, want) VALUES
    ('a locked wager still needs a blank answer', n::text, '2');

  -- ---- A ROW LEFT OVER FROM A FINISHED GAME --------------------------------
  -- A room survives Play Again, and the clear-out that deletes the last game's
  -- answers is HOST-GATED — so a room that returns to the lobby without its
  -- host keeps them. The client already refuses to count such a row
  -- (answersForCurrentGame filters on question_id), which fixed the score
  -- leaking between games and created a worse hole: the row is invisible AND
  -- it occupies (room, player, round), so the blank fill's ON CONFLICT finds
  -- it, sees it is not a placeholder, and leaves it alone.
  --
  -- The player then has no visible answer for the round, reads "Waiting..."
  -- for ever, and scores nothing. Reported from a live game: "a player's
  -- answer kept saying waiting… even after the time was up and answers
  -- revealed."
  --
  -- A row whose question_id is not the one the room is asking is scratch from
  -- a game that no longer exists. Overwriting it with a blank is exactly what
  -- the client already decided about it, and it is the only way that player
  -- gets a row for THIS round at all.
  DELETE FROM answers WHERE room_id = rid AND question_number = 3;
  INSERT INTO answers (room_id, player_id, question_number, question_id,
                       submitted_answer, wager, score_earned)
  VALUES (rid, alice, 3, gen_random_uuid(), 'last game''s answer', 7, 7);
  n := op_fill_blank_answers(rid, 3);
  INSERT INTO result (check_name, got, want) VALUES
    ('a leftover row from the last game is filled, not skipped', n::text, '2');
  INSERT INTO result (check_name, got, want)
  SELECT 'and the points it was carrying do not survive into this game',
         score_earned::text, '0'
  FROM answers WHERE room_id = rid AND player_id = alice AND question_number = 3;
  INSERT INTO result (check_name, got, want)
  SELECT 'and it now names the question this room is actually asking',
         (question_id = (SELECT question_ids[4] FROM rooms WHERE id = rid))::text, 'true'
  FROM answers WHERE room_id = rid AND player_id = alice AND question_number = 3;

  -- AND A REAL ANSWER TO THIS ROUND IS STILL NEVER TOUCHED, which is the whole
  -- reason the fill is so careful. Without this half the rule above would pass
  -- on a fill that overwrote everything.
  DELETE FROM answers WHERE room_id = rid AND question_number = 3;
  INSERT INTO answers (room_id, player_id, question_number, question_id,
                       submitted_answer, wager, score_earned)
  SELECT rid, alice, 3, question_ids[4], 'a real answer', 10, 10 FROM rooms WHERE id = rid;
  n := op_fill_blank_answers(rid, 3);
  INSERT INTO result (check_name, got, want)
  SELECT 'a real answer to THIS round is still never overwritten',
         submitted_answer, 'a real answer'
  FROM answers WHERE room_id = rid AND player_id = alice AND question_number = 3;
END $$;

-- ============================================
-- 048 — only the rules delete a room
-- ============================================
DO $$
DECLARE
  rid uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  alice uuid := gen_random_uuid();
  bob uuid := gen_random_uuid();
  botid uuid := gen_random_uuid();
  res text;
  n int;
BEGIN
  INSERT INTO rooms (id, code, status, created_at)
  VALUES (rid, lpad((random()*999999)::int::text, 6, '0'), 'playing', now());
  INSERT INTO players (id, room_id, display_name, last_seen_at, is_bot)
  VALUES (alice, rid, 'Alice', now(), false),
         (bob,   rid, 'Bob',   now(), false),
         (botid, rid, 'Bot',   NULL,  true);

  -- One person leaving a room with somebody still in it must not take the room.
  res := op_leave_room(rid, alice);
  INSERT INTO result (check_name, got, want) VALUES
    ('leaving a room somebody else is in just removes you', res, 'left');
  INSERT INTO result (check_name, got, want)
  SELECT 'and the room survives', count(*)::text, '1' FROM rooms WHERE id = rid;

  -- A BOT DOES NOT KEEP A ROOM ALIVE. Bob is the last human; the bot is still
  -- sitting there, and treating it as somebody would leave the room listed
  -- forever with nobody in it.
  res := op_leave_room(rid, bob);
  INSERT INTO result (check_name, got, want) VALUES
    ('the last human out takes the room, and a bot does not count', res, 'room deleted');
  INSERT INTO result (check_name, got, want)
  SELECT 'the room is really gone', count(*)::text, '0' FROM rooms WHERE id = rid;

  -- ---- the sweep --------------------------------------------------------
  -- A live game: everybody present, seconds ago. It must survive every rule.
  INSERT INTO rooms (id, code, status, created_at)
  VALUES (other, lpad((random()*999999)::int::text, 6, '0'), 'playing', now() - interval '5 hours');
  INSERT INTO players (id, room_id, display_name, last_seen_at, is_bot)
  VALUES (gen_random_uuid(), other, 'Playing', now(), false);
  n := op_sweep_rooms();
  INSERT INTO result (check_name, got, want)
  SELECT 'a game in progress survives the sweep however old it is', count(*)::text, '1'
  FROM rooms WHERE id = other;

  -- ...but a room whose people have all gone quiet for twenty minutes goes.
  UPDATE players SET last_seen_at = now() - interval '30 minutes' WHERE room_id = other;
  n := op_sweep_rooms();
  INSERT INTO result (check_name, got, want)
  SELECT 'a room everyone went silent in is swept', count(*)::text, '0'
  FROM rooms WHERE id = other;

  -- CANNOT TELL MEANS LEAVE IT ALONE. A player with no last_seen_at at all is
  -- not evidence of absence, and treating it as such once had hosts kicking
  -- every player seconds after they joined.
  INSERT INTO rooms (id, code, status, created_at)
  VALUES (other, lpad((random()*999999)::int::text, 6, '0'), 'playing', now() - interval '5 hours');
  INSERT INTO players (id, room_id, display_name, last_seen_at, is_bot)
  VALUES (gen_random_uuid(), other, 'Unknown', NULL, false);
  n := op_sweep_rooms();
  INSERT INTO result (check_name, got, want)
  SELECT 'a player we cannot place protects the room', count(*)::text, '1'
  FROM rooms WHERE id = other;

  -- A ROOM WITH ONLY A BOT IN IT IS ABANDONED (migration 067).
  --
  -- Solo practice is one human and one bot. When the human's seat goes without
  -- op_leave_room running — a phone that died before its unload beacon, then
  -- another client's stale sweep removing the row — what is left is a room
  -- holding one bot. Every rule in 048 missed it: rule 1 saw a player row,
  -- rule 2 only touches lobbies, and rule 3 opens with EXISTS(a human) and so
  -- never considered the room at all. It was offered as an active game for
  -- ever. Reported as "the bugged game I left keeps showing in active game
  -- lobbies".
  DELETE FROM rooms WHERE id = other;   -- the previous rule leaves one standing
  INSERT INTO rooms (id, code, status, created_at)
  VALUES (other, lpad((random()*999999)::int::text, 6, '0'), 'playing', now() - interval '5 minutes');
  INSERT INTO players (id, room_id, display_name, last_seen_at, is_bot)
  VALUES (gen_random_uuid(), other, 'Practice Bot', NULL, true);
  n := op_sweep_rooms();
  INSERT INTO result (check_name, got, want)
  SELECT 'a room holding only a bot is swept', count(*)::text, '0'
  FROM rooms WHERE id = other;

  -- AND THE OTHER HALF, or the rule above would pass on a sweep that deletes
  -- every room with a bot in it — which would take a live solo game away from
  -- the person playing it, mid-round.
  DELETE FROM rooms WHERE id = other;
  INSERT INTO rooms (id, code, status, created_at)
  VALUES (other, lpad((random()*999999)::int::text, 6, '0'), 'playing', now() - interval '5 minutes');
  INSERT INTO players (id, room_id, display_name, last_seen_at, is_bot)
  VALUES (gen_random_uuid(), other, 'Practice Bot', NULL, true);
  INSERT INTO players (id, room_id, display_name, last_seen_at, is_bot)
  VALUES (gen_random_uuid(), other, 'Solo human', now(), false);
  n := op_sweep_rooms();
  INSERT INTO result (check_name, got, want)
  SELECT 'a solo game with a bot in it survives the sweep', count(*)::text, '1'
  FROM rooms WHERE id = other;

  DELETE FROM rooms WHERE id = other;
END $$;

-- ============================================
-- 049 — only a host changes a verdict
-- ============================================
DO $$
DECLARE
  rid uuid := gen_random_uuid();
  host uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  stranger uuid := gen_random_uuid();
  q uuid[] := ARRAY[]::uuid[];
  qid uuid;
  aid uuid;
  res text;
  n int;
BEGIN
  FOR i IN 1..3 LOOP
    qid := gen_random_uuid();
    INSERT INTO questions (id, question, correct_answer, format)
    VALUES (qid, 'Q' || i, 'Napoleon', 'open');
    q := q || qid;
  END LOOP;

  INSERT INTO rooms (id, code, question_ids, current_question, questions_per_game,
                     question_timer, question_started_at, game_phase)
  VALUES (rid, lpad((random()*999999)::int::text, 6, '0'), q, 0, 2, 30, now(), 'question');
  INSERT INTO players (id, room_id, display_name, is_host, joined_at)
  VALUES (host,  rid, 'Host',  true,  now()),
         (guest, rid, 'Guest', false, now());

  PERFORM op_submit_answer(rid, guest, 0, 'Wellington', 1);
  SELECT id INTO aid FROM answers
   WHERE room_id = rid AND player_id = guest AND question_number = 0;

  -- A stranger with the room's ids but no seat in it cannot touch a verdict.
  res := op_set_judgement(aid, true, stranger);
  INSERT INTO result (check_name, got, want) VALUES
    ('somebody who is not in the room cannot change a verdict', res, 'not the host');
  INSERT INTO result (check_name, got, want)
  SELECT 'and the score is untouched', score_earned::text, '0' FROM answers WHERE id = aid;

  -- Nor can an ordinary player in the room.
  res := op_set_judgement(aid, true, guest);
  INSERT INTO result (check_name, got, want) VALUES
    ('nor can a player who is not the host', res, 'not the host');

  -- The host can, and the points come from the ANSWER'S OWN wager rather than
  -- from anything the caller sends.
  res := op_set_judgement(aid, true, host);
  INSERT INTO result (check_name, got, want) VALUES ('the host can', res, 'changed');
  INSERT INTO result (check_name, got, want)
  SELECT 'and the points come from the answer''s own wager', score_earned::text, '1'
  FROM answers WHERE id = aid;
  INSERT INTO result (check_name, got, want)
  SELECT 'the machine''s original verdict is kept for spotting bad answer keys',
         auto_correct::text, 'false' FROM answers WHERE id = aid;

  -- ---- disqualifying ------------------------------------------------------
  n := op_disqualify_round(rid, 0, stranger);
  INSERT INTO result (check_name, got, want) VALUES
    ('a stranger cannot disqualify a round', n::text, '-1');

  n := op_disqualify_round(rid, 0, host);
  INSERT INTO result (check_name, got, want) VALUES
    ('the host can disqualify a round', (n > 0)::text, 'true');
  INSERT INTO result (check_name, got, want)
  SELECT 'and it scores nothing for anybody', coalesce(sum(score_earned), 0)::text, '0'
  FROM answers WHERE room_id = rid AND question_number = 0;

  -- DELIBERATELY NOT GUARDED HERE. The first version refused to mark an answer
  -- correct inside a round that "looked" disqualified — every answer scoring
  -- nothing and nobody right — and that is also what a round everybody simply
  -- got wrong looks like. In a two-player game it would have refused the
  -- commonest override there is. The client keeps that guard, where it knows
  -- the difference; this function does permission and arithmetic.
  res := op_set_judgement(aid, true, host);
  INSERT INTO result (check_name, got, want) VALUES
    ('a round that merely went badly is not mistaken for a thrown-out one', res, 'changed');

  -- ---- migration 068: a thrown-out round SAYS SO ---------------------------
  --
  -- Disqualifying used to record nothing at all: it zeroed the scores, and both
  -- readers of "was this round thrown out" inferred it back out of exactly
  -- those zeroes. A round everybody simply got wrong is identical, and in a
  -- two-player game that is ordinary — so an ordinary round's wager was
  -- refunded and handed out a second time. Reported as "it only said he bet 1,
  -- which he had already used".
  INSERT INTO result (check_name, got, want)
  SELECT 'disqualifying a round records that it was thrown out',
         bool_and(disqualified)::text, 'true'
  FROM answers WHERE room_id = rid AND question_number = 0;
END $$;

-- ============================================
-- Migration 068 — the wager rule, on a round nobody got right
--
-- THE WHOLE POINT IS THE PAIR. A rule that only checks the refund passes on a
-- build where nothing is ever refunded; one that only checks the ordinary
-- round passes on the build being replaced. Both, on the same shaped data,
-- with one flag between them.
-- ============================================
DO $$
DECLARE
  rid   uuid := gen_random_uuid();
  host  uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  qid   uuid := gen_random_uuid();
BEGIN
  INSERT INTO rooms (id, code, status, question_ids, current_question, game_phase)
  VALUES (rid, lpad((random()*999999)::int::text, 6, '0'), 'playing',
          ARRAY[qid, qid, qid, qid], 1, 'question');
  INSERT INTO players (id, room_id, display_name, is_host, last_seen_at)
  VALUES (host, rid, 'Host', true, now()),
         (other, rid, 'Friend', false, now());

  -- Round 0: BOTH players answered and BOTH got it wrong. Nobody scored. This
  -- is an ordinary round, and the host spent wager 1 on it.
  INSERT INTO answers (room_id, player_id, question_number, question_id,
                       submitted_answer, wager, is_correct, score_earned)
  VALUES (rid, host,  0, qid, 'wrong', 1, false, 0),
         (rid, other, 0, qid, 'wrong', 1, false, 0);

  INSERT INTO result (check_name, got, want) VALUES
    ('a wager spent on a round everybody got wrong is still spent',
     op_next_wager(rid, host, 3)::text, '2');

  -- Now the host really throws that round out. The wager comes back, because
  -- that is what disqualifying MEANS — and it is the only thing that brings it
  -- back.
  PERFORM op_disqualify_round(rid, 0, host);
  INSERT INTO result (check_name, got, want) VALUES
    ('a round the host threw out gives the wager back',
     op_next_wager(rid, host, 3)::text, '1');

  -- AND IT IS THAT PLAYER'S OWN LEDGER. The friend spent wager 1 on the same
  -- round, so the refund reaches them too — but a wager somebody ELSE spent on
  -- a live round never does.
  INSERT INTO answers (room_id, player_id, question_number, question_id,
                       submitted_answer, wager, is_correct, score_earned)
  VALUES (rid, other, 1, qid, 'right', 2, true, 2);
  INSERT INTO result (check_name, got, want) VALUES
    ('one player''s spent wager is not counted against another',
     op_next_wager(rid, host, 3)::text, '1');

  DELETE FROM rooms WHERE id = rid;
END $$;



-- ============================================
-- Migration 051 — the three writes slice 6 took away
--
-- 049/050 shut the `answers` door on UPDATE and DELETE, which was right, and
-- took three legitimate writes with it. An RLS refusal returns no error, so all
-- three failed in total silence. These rules pin the replacements, and — just
-- as important — pin that each one REFUSES the thing the door was shut against.
-- ============================================
DO $$
DECLARE
  rid uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  host uuid := gen_random_uuid();
  guest uuid := gen_random_uuid();
  bot uuid := gen_random_uuid();
  ghost uuid := gen_random_uuid();
  returner uuid := gen_random_uuid();
  q uuid[] := ARRAY[]::uuid[];
  qid uuid;
  n int;
  ok boolean;
BEGIN
  FOR i IN 1..3 LOOP
    qid := gen_random_uuid();
    INSERT INTO questions (id, question, correct_answer, format)
    VALUES (qid, 'R' || i, 'Answer' || i, 'open');
    q := q || qid;
  END LOOP;

  INSERT INTO rooms (id, code, question_ids, current_question, questions_per_game,
                     question_timer, question_started_at, game_phase)
  VALUES (rid, lpad((random()*999999)::int::text, 6, '0'), q, 0, 2, 30, now(), 'question');
  INSERT INTO rooms (id, code, question_ids, questions_per_game, question_timer)
  VALUES (other, lpad((random()*999999)::int::text, 6, '0'), q, 2, 30);

  INSERT INTO players (id, room_id, display_name, is_host, is_bot, joined_at)
  VALUES (host,  rid, 'Host',  true,  false, now()),
         (guest, rid, 'Guest', false, false, now()),
         (bot,   rid, 'Bot',   false, true,  now());

  -- ---- 1. Play Again clears the room ---------------------------------------
  PERFORM op_submit_answer(rid, host,  0, 'Answer1', 1);
  PERFORM op_submit_answer(rid, guest, 0, 'nope',    1);

  n := op_reset_answers(rid, guest);
  INSERT INTO result (check_name, got, want) VALUES
    ('a player who is not the host cannot wipe a game', n::text, '-1');
  INSERT INTO result (check_name, got, want)
  SELECT 'and the answers are all still there', count(*)::text, '2' FROM answers WHERE room_id = rid;

  n := op_reset_answers(rid, host);
  INSERT INTO result (check_name, got, want) VALUES
    ('the host clears the last game on Play Again', (n = 2)::text, 'true');
  INSERT INTO result (check_name, got, want)
  SELECT 'and nothing from it survives into the next one', count(*)::text, '0'
  FROM answers WHERE room_id = rid;

  -- ---- 2. A returning player gets their own answers back -------------------
  --
  -- WRITING THIS FOUND A REAL BUG, and it took a live measurement to settle.
  -- The first version could not be made to pass: the scratch schema gave
  -- answers.player_id an ON DELETE CASCADE, so deleting the abandoned seat took
  -- its answers with it and there was never anything to reassign.
  --
  -- That FK was inferred here, but the live database really had one — measured
  -- 2026-08-25 by asking PostgREST to embed `answers?select=id,players(id)`,
  -- which only resolves when a relationship exists. So a released seat took the
  -- score with it, and "rejoining restores your score" had never been true on
  -- the live site, long before migration 049 revoked anything.
  --
  -- Migration 052 drops the key, and the scratch schema no longer declares it,
  -- so the rules below now run in the world the app actually ships in.
  INSERT INTO players (id, room_id, display_name, joined_at)
  VALUES (ghost, rid, 'Ghost', now());
  -- op_submit_answer refuses any round that is not the room's current one — the
  -- whole point of migration 046 — so the room has to be walked forward rather
  -- than answered out of order. Getting this wrong is what made the first run
  -- of this block report the reassignment as broken when it was the FIXTURE
  -- that never wrote the second answer.
  PERFORM op_submit_answer(rid, ghost, 0, 'ghost typed this', 2);
  UPDATE rooms SET current_question = 1, question_started_at = now() WHERE id = rid;
  PERFORM op_submit_answer(rid, ghost, 1, 'Answer2', 1);

  INSERT INTO players (id, room_id, display_name, joined_at)
  VALUES (returner, rid, 'Ghost', now());

  DELETE FROM players WHERE id = ghost;

  -- The returner already wrote an answer for round 0 as themselves — they came
  -- back mid-round and typed something. Both rows now exist on the same
  -- (room, question) key, which is what would raise 23505 and lose the whole
  -- reassignment if the function moved them blindly.
  INSERT INTO answers (room_id, player_id, question_number, question_id, wager,
                       submitted_answer, is_correct, score_earned)
  VALUES (rid, returner, 0, q[1], 2, 'Answer1', true, 2);

  n := op_reassign_answers(rid, ghost, returner);
  INSERT INTO result (check_name, got, want) VALUES
    ('a returning player gets their orphaned answers back', n::text, '1');
  INSERT INTO result (check_name, got, want)
  SELECT 'and their score comes with them', coalesce(sum(score_earned),0)::text, '3'
  FROM answers WHERE room_id = rid AND player_id = returner;
  INSERT INTO result (check_name, got, want)
  SELECT 'a clash on one round does not lose the whole rejoin', count(*)::text, '2'
  FROM answers WHERE room_id = rid AND player_id = returner;
  INSERT INTO result (check_name, got, want)
  SELECT 'and the answer they gave as themselves is the one kept',
         submitted_answer, 'Answer1'
  FROM answers WHERE room_id = rid AND player_id = returner AND question_number = 0;
  INSERT INTO result (check_name, got, want)
  SELECT 'nothing is left behind on the old seat', count(*)::text, '0'
  FROM answers WHERE room_id = rid AND player_id = ghost;

  -- Answers can never be moved into a room they were not played in.
  n := op_reassign_answers(other, gen_random_uuid(), returner);
  INSERT INTO result (check_name, got, want) VALUES
    ('answers cannot be moved into another room', n::text, '-1');

  -- A LIVE player's answers are not up for grabs. Deliberately on its own
  -- victim, at a round number nothing else uses: the first version attempted
  -- this on the fixture's own rows, so removing the guard did not report a
  -- broken RULE, it collided on the unique key and killed the whole script with
  -- a duplicate-key error. A guard whose failure is a crash is a guard nobody
  -- can read the failure of.
  INSERT INTO answers (room_id, player_id, question_number, question_id, wager,
                       submitted_answer, is_correct, score_earned)
  VALUES (rid, guest, 99, q[1], 1, 'guest keeps this', true, 1);
  n := op_reassign_answers(rid, guest, returner);
  INSERT INTO result (check_name, got, want) VALUES
    ('answers cannot be taken off a player who is still in the room', n::text, '-1');
  INSERT INTO result (check_name, got, want)
  SELECT 'and the live player still has them', count(*)::text, '1'
  FROM answers WHERE room_id = rid AND player_id = guest AND question_number = 99;
  DELETE FROM answers WHERE room_id = rid AND question_number = 99;


  -- ---- 3. Only a bot can be answered for ----------------------------------
  PERFORM op_reset_answers(rid, host);

  ok := op_bot_answer(rid, guest, 0, q[1], 3, 'Answer1', true);
  INSERT INTO result (check_name, got, want) VALUES
    ('nobody can write an answer for a real player', ok::text, 'false');
  INSERT INTO result (check_name, got, want)
  SELECT 'and no row was written for them', count(*)::text, '0'
  FROM answers WHERE room_id = rid AND player_id = guest;

  ok := op_bot_answer(rid, bot, 0, q[1], 3, 'Answer1', true);
  INSERT INTO result (check_name, got, want) VALUES
    ('the host answers for a bot', ok::text, 'true');
  INSERT INTO result (check_name, got, want)
  SELECT 'and the score is computed here, not sent', score_earned::text, '3'
  FROM answers WHERE room_id = rid AND player_id = bot AND question_number = 0;

  -- The final round is number 2 here (3 questions: 0, 1, final at 2), and it is
  -- the only one that subtracts. A bot holding a locked wager gets merged over.
  INSERT INTO answers (room_id, player_id, question_number, question_id, wager, submitted_answer)
  VALUES (rid, bot, 2, q[3], 20, '__WAGER_LOCKED__');
  ok := op_bot_answer(rid, bot, 2, q[3], 20, 'wrong', false);
  INSERT INTO result (check_name, got, want) VALUES
    ('a locked wager placeholder is merged over, not skipped', ok::text, 'true');
  INSERT INTO result (check_name, got, want)
  SELECT 'a wrong FINAL answer subtracts the wager', score_earned::text, '-20'
  FROM answers WHERE room_id = rid AND player_id = bot AND question_number = 2;

  -- A real answer the bot already gave is never overwritten.
  PERFORM op_bot_answer(rid, bot, 0, q[1], 3, 'something else', false);
  INSERT INTO result (check_name, got, want)
  SELECT 'an answer already given is not overwritten', submitted_answer, 'Answer1'
  FROM answers WHERE room_id = rid AND player_id = bot AND question_number = 0;
END $$;


-- ============================================
-- Migration 053 — the leaderboard ranks what you KNOW
--
-- The board moved off "points" (correct_answers, a count of ATTEMPTS) and onto
-- mastery and proficiency, which count QUESTIONS. Every rule below is one that
-- would silently change somebody's ranking if the SQL moved.
-- ============================================

DO $$
DECLARE
  alice uuid := gen_random_uuid();
  bob   uuid := gen_random_uuid();
  carol uuid := gen_random_uuid();
  ids   uuid[];
  qa uuid; qb uuid; qc uuid; qd uuid;
  r record;
BEGIN
  ids := ARRAY[alice, bob, carol];
  -- question_history.user_id is a foreign key to auth.users (migration 011), so
  -- these have to be real users. The scratch schema was missing that key until
  -- migration 072's break test exposed it, and these rows minted ids that never
  -- existed anywhere — which the harness happily allowed and the live database
  -- never would.
  INSERT INTO auth.users (id) VALUES (alice), (bob), (carol) ON CONFLICT DO NOTHING;

  -- qa is filed under TWO categories, which is the case that made the old
  -- global board double count: 11% of the real bank carries more than one.
  INSERT INTO questions (question, correct_answer, categories, subcategory)
    VALUES ('Q A', 'a', ARRAY['history','culture-society'], 'ancient') RETURNING id INTO qa;
  INSERT INTO questions (question, correct_answer, categories, subcategory)
    VALUES ('Q B', 'b', ARRAY['history'], 'medieval') RETURNING id INTO qb;
  INSERT INTO questions (question, correct_answer, categories, subcategory)
    VALUES ('Q C', 'c', ARRAY['science'], NULL) RETURNING id INTO qc;
  -- A nested subcategory: 'human-countries' must be found by a 'human' filter,
  -- the same LIKE 'key%' rule question selection uses.
  INSERT INTO questions (question, correct_answer, categories, subcategory)
    VALUES ('Q D', 'd', ARRAY['world-geography'], 'human-countries') RETURNING id INTO qd;

  -- Alice: knows qa and qb; met qc and currently gets it WRONG; knows qd but
  -- has not seen it in over a year.
  INSERT INTO question_history (user_id, question_id, times_seen, times_correct, last_correct, last_seen_at)
  VALUES (alice, qa, 3, 2, true,  now() - interval '2 days'),
         (alice, qb, 1, 1, true,  now() - interval '2 days'),
         (alice, qc, 5, 4, false, now() - interval '2 days'),
         (alice, qd, 1, 1, true,  now() - interval '400 days');
  -- Bob: ONE question, nine attempts, and last_correct NULL — a row from before
  -- migration 016. He must read as having mastered 1, not 0 and not 9.
  INSERT INTO question_history (user_id, question_id, times_seen, times_correct, last_correct, last_seen_at)
  VALUES (bob, qa, 9, 9, NULL, now() - interval '1 day');
  -- Carol is on the friends list and has never played.

  SELECT * INTO r FROM get_leaderboard(ids) WHERE user_id = alice;
  INSERT INTO result (check_name, got, want) VALUES
    ('met counts QUESTIONS, not attempts', r.questions_met::text, '4'),
    ('mastered is the CURRENT verdict, not ever-correct', r.questions_mastered::text, '3');

  SELECT * INTO r FROM get_leaderboard(ids) WHERE user_id = bob;
  INSERT INTO result (check_name, got, want) VALUES
    ('a two-category question is counted ONCE', r.questions_met::text, '1'),
    ('a null last_correct falls back to times_correct', r.questions_mastered::text, '1');

  INSERT INTO result (check_name, got, want)
  SELECT 'a friend who has never played is absent, not zero',
         count(*)::text, '0'
  FROM get_leaderboard(ids) WHERE user_id = carol;

  SELECT * INTO r FROM get_leaderboard(ids, 'history') WHERE user_id = alice;
  INSERT INTO result (check_name, got, want) VALUES
    ('a category filter counts only that category', r.questions_met::text, '2');

  SELECT * INTO r FROM get_leaderboard(ids, 'culture-society') WHERE user_id = alice;
  INSERT INTO result (check_name, got, want) VALUES
    ('the second category of a question still finds it', r.questions_met::text, '1');

  SELECT * INTO r FROM get_leaderboard(ids, 'world-geography', 'human') WHERE user_id = alice;
  INSERT INTO result (check_name, got, want) VALUES
    ('a subcategory filter matches its whole branch', r.questions_met::text, '1');

  -- The owner's definition of a window: questions you CURRENTLY get right, last
  -- seen inside it. qd was last seen 400 days ago, so it leaves.
  SELECT * INTO r FROM get_leaderboard(ids, NULL, NULL, now() - interval '30 days')
   WHERE user_id = alice;
  INSERT INTO result (check_name, got, want) VALUES
    ('a window drops what has not been seen inside it', r.questions_met::text, '3'),
    ('a window still reports mastery of what is left', r.questions_mastered::text, '2');

  -- And the property that makes the window design work at all: take the window
  -- away and it IS mastery, with no special case anywhere.
  SELECT * INTO r FROM get_leaderboard(ids, NULL, NULL, NULL) WHERE user_id = alice;
  INSERT INTO result (check_name, got, want) VALUES
    ('no window collapses to plain all-time mastery', r.questions_mastered::text, '3');
END $$;



-- ============================================
-- Migration 054 — would you play with this host again?
--
-- The rules that matter are the ones that decide who may write a rating at all.
-- A reputation anybody can move from outside the room is worse than none.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  other uuid := gen_random_uuid();
  hostU uuid := gen_random_uuid();
  aliceU uuid := gen_random_uuid();
  hostP uuid; aliceP uuid; bobP uuid; strangerP uuid;
  res text;
BEGIN
  INSERT INTO auth.users VALUES (hostU), (aliceU);
  -- A ONE-QUESTION GAME, ALREADY ON ITS LAST ROUND. Since migration 059 a
  -- RATING needs the whole game, so a room with no question list at all would
  -- refuse every rating here and these checks would be testing 059's rule
  -- instead of the privacy and standing rules they are about. One question
  -- means one round, so "played a round" and "played it all" coincide and each
  -- check still tests the thing it was written for.
  -- A TWO-ROUND GAME, ALREADY ON ITS LAST ROUND. Since migration 059 a RATING
  -- needs the whole game, so a room with no question list would refuse every
  -- rating here and these checks would be testing 059's rule instead of the
  -- privacy and standing rules they are about. Note op_room_total_questions is
  -- GREATEST(1, ...), so even a one-question room reports two rounds — reading
  -- it as one is how this seeding was wrong on the first attempt.
  INSERT INTO rooms (code, host_name, question_ids, current_question)
    VALUES ('054001', 'Hosty', ARRAY[gen_random_uuid(), gen_random_uuid()], 1)
    RETURNING id INTO rid;
  INSERT INTO rooms (code, host_name) VALUES ('054002', 'Elsewhere') RETURNING id INTO other;
  INSERT INTO players (room_id, user_id, display_name, is_host)
    VALUES (rid, hostU, 'Hosty', true) RETURNING id INTO hostP;
  INSERT INTO players (room_id, user_id, display_name)
    VALUES (rid, aliceU, 'Alice') RETURNING id INTO aliceP;
  INSERT INTO players (room_id, display_name) VALUES (rid, 'Bob') RETURNING id INTO bobP;
  INSERT INTO players (room_id, display_name) VALUES (other, 'Stranger') RETURNING id INTO strangerP;

  -- Nobody has answered anything yet, so nobody has standing to rate.
  res := op_rate_host(rid, aliceP, 'user:' || aliceU, 1::smallint);
  INSERT INTO result (check_name, got, want) VALUES
    ('somebody who has not played a round cannot rate', res, 'you have not played a round yet');

  -- Now they play. A BLANK answer counts: running out of time is still having
  -- been in the round and seen how it was judged.
  INSERT INTO answers (room_id, player_id, question_number, wager, submitted_answer)
  VALUES (rid, aliceP, 0, 1, 'something'), (rid, bobP, 0, 1, ''),
         (rid, aliceP, 1, 2, 'something'), (rid, bobP, 1, 2, '');

  res := op_rate_host(rid, aliceP, 'user:' || aliceU, 1::smallint);
  INSERT INTO result (check_name, got, want) VALUES ('a player who has played may rate the host', res, 'ok');

  -- Guests vote. Requiring an account would leave most games unrated, which
  -- defeats the point of a signal you read BEFORE joining a stranger's room.
  res := op_rate_host(rid, bobP, 'device:abc', 1::smallint);
  INSERT INTO result (check_name, got, want) VALUES ('a guest in the room may rate', res, 'ok');

  res := op_rate_host(rid, strangerP, 'device:xyz', -1::smallint);
  INSERT INTO result (check_name, got, want) VALUES
    ('somebody who was not in the game cannot rate it', res, 'not in this room');

  -- The host has answered nothing here, so this ALSO proves the ordering: a
  -- host who has not played must be told the reason they can act on, not
  -- "you have not played a round yet".
  res := op_rate_host(rid, hostP, 'user:' || hostU, 1::smallint);
  INSERT INTO result (check_name, got, want) VALUES
    ('the host cannot rate themselves, whatever else is wrong', res, 'cannot rate yourself');

  INSERT INTO result (check_name, got, want)
  SELECT 'two votes are two votes', ratings::text, '2'
  FROM host_reputation WHERE host_user_id = hostU;

  -- One vote per player per game: changing your mind must replace it, not add.
  res := op_rate_host(rid, aliceP, 'user:' || aliceU, -1::smallint);
  INSERT INTO result (check_name, got, want)
  SELECT 'changing a vote does not add another', ratings::text, '2'
  FROM host_reputation WHERE host_user_id = hostU;
  INSERT INTO result (check_name, got, want)
  SELECT 'and the percentage moves with it', pct_positive::text, '50'
  FROM host_reputation WHERE host_user_id = hostU;

  -- A flag is a report of misconduct. Changing your rating afterwards must not
  -- quietly withdraw it.
  PERFORM op_rate_host(rid, bobP, 'device:abc', NULL, 'unfair judging', 'marked me wrong twice');
  PERFORM op_rate_host(rid, bobP, 'device:abc', 1::smallint);
  INSERT INTO result (check_name, got, want)
  SELECT 'a later thumbs-up does not withdraw a flag', flags::text, '1'
  FROM host_reputation WHERE host_user_id = hostU;

  res := op_rate_host(rid, aliceP, 'user:' || aliceU, NULL, NULL);
  INSERT INTO result (check_name, got, want) VALUES
    ('a vote that says nothing is not recorded', res, 'nothing to record');

  -- A guest host has no account to attach a reputation to. That is the ordinary
  -- case in a game among friends and must not read as a failure.
  UPDATE players SET user_id = NULL WHERE id = hostP;
  res := op_rate_host(rid, aliceP, 'user:' || aliceU, 1::smallint);
  INSERT INTO result (check_name, got, want) VALUES
    ('a guest host cannot be rated, and says why', res, 'host has no account');
END $$;

-- ============================================
-- Migration 054 — who may READ a rating
--
-- A PRIVACY PROPERTY, and the one most worth pinning: the rows carry voter_id
-- and voter_name, so a public SELECT would let a host look up exactly who
-- thumbs-downed them and retaliate in the next game they share. A rating that
-- is unsafe to give is worse than no rating at all.
--
-- What must be public is the AGGREGATE. host_reputation is an ordinary
-- (definer-rights) view, so it reads the locked table with its owner's rights
-- rather than the caller's — the same arrangement question_health already uses
-- over question_stats.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  hostU uuid := gen_random_uuid();
  adminU uuid := gen_random_uuid();
  hostP uuid; aliceP uuid;
  n int; agg int;
BEGIN
  INSERT INTO auth.users VALUES (hostU), (adminU);
  INSERT INTO profiles (user_id, display_name, is_admin) VALUES (adminU, 'Admin', true);
  INSERT INTO rooms (code, host_name, question_ids, current_question)
    VALUES ('054900', 'Hosty', ARRAY[gen_random_uuid(), gen_random_uuid()], 1)
    RETURNING id INTO rid;
  INSERT INTO players (room_id, user_id, display_name, is_host)
    VALUES (rid, hostU, 'Hosty', true) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name) VALUES (rid, 'Alice') RETURNING id INTO aliceP;
  INSERT INTO answers (room_id, player_id, question_number, wager, submitted_answer)
    VALUES (rid, aliceP, 0, 1, 'played'), (rid, aliceP, 1, 2, 'played');
  PERFORM op_rate_host(rid, aliceP, 'device:alice', (-1)::smallint, 'unfair_judging', 'a note');

  -- A visitor: no rows from the table, but the aggregate still answers.
  SET LOCAL ROLE anon;
  SELECT count(*) INTO n FROM host_ratings WHERE host_user_id = hostU;
  SELECT ratings INTO agg FROM host_reputation WHERE host_user_id = hostU;
  RESET ROLE;
  INSERT INTO result (check_name, got, want) VALUES
    ('a visitor cannot see WHO voted', n::text, '0'),
    ('but the aggregate is still public', agg::text, '1');

  -- A signed-in ordinary player: also nothing. Being logged in is not standing.
  PERFORM set_config('request.jwt.claim.sub', hostU::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM host_ratings WHERE host_user_id = hostU;
  RESET ROLE;
  INSERT INTO result (check_name, got, want) VALUES
    ('the HOST cannot see who reported them', n::text, '0');

  -- An admin: the whole row, because the flag panel has to show who said what.
  -- Scoped to THIS host — an earlier block in this file leaves ratings behind,
  -- and a bare count would pin a number that moves whenever anything above it
  -- changes.
  PERFORM set_config('request.jwt.claim.sub', adminU::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM host_ratings WHERE host_user_id = hostU;
  RESET ROLE;
  INSERT INTO result (check_name, got, want) VALUES
    ('an admin CAN read the reports', n::text, '1');
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $$;



-- ============================================
-- MIGRATION 055 — QUESTION HISTORY IS WRITTEN BY THE SERVER
--
-- Every number the app shows about a player derives from question_history, and
-- migration 011 let a signed-in client write their own rows directly. So the
-- leaderboard, the tiers and the titles could all be set to anything in one
-- request, without playing.
--
-- The danger in closing it is the one migration 049 already caused once: shut a
-- door, break something nobody was watching, and pass every test. So this pins
-- BOTH halves — the client is refused, AND the three SECURITY DEFINER writers
-- still get through. A check for only the first would go green on a change that
-- stopped anybody's history being recorded at all.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  u uuid := gen_random_uuid();
  pid uuid;
  qid uuid := gen_random_uuid();
  refused text;
  n int;
  seen int;
BEGIN
  INSERT INTO auth.users VALUES (u);
  INSERT INTO questions (id, question, correct_answer, format)
    VALUES (qid, 'Locked?', 'yes', 'open');
  INSERT INTO rooms (code, host_name, question_ids, current_question)
    VALUES ('055900', 'Hosty', ARRAY[qid], 0) RETURNING id INTO rid;
  INSERT INTO players (room_id, user_id, display_name, is_host)
    VALUES (rid, u, 'Hosty', true) RETURNING id INTO pid;
  INSERT INTO answers (room_id, player_id, question_number, question_id,
                       wager, submitted_answer, is_correct)
    VALUES (rid, pid, 0, qid, 1, 'yes', true);

  -- A SIGNED-IN PLAYER CANNOT INVENT A ROW FOR THEMSELVES.
  -- Refused by WITH CHECK, which raises 42501 — loud, and nothing written.
  PERFORM set_config('request.jwt.claim.sub', u::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    INSERT INTO question_history (user_id, question_id, times_seen, times_correct,
                                  last_correct)
      VALUES (u, gen_random_uuid(), 9999, 9999, true);
    refused := 'no — the row was written';
  EXCEPTION WHEN insufficient_privilege THEN
    refused := 'refused';
  END;
  RESET ROLE;
  INSERT INTO result (check_name, got, want) VALUES
    ('a player cannot write their own history', refused, 'refused');

  -- THE SERVER STILL WRITES IT. record_round_history is SECURITY DEFINER, so it
  -- runs with the table owner's rights and the policies do not apply to it.
  -- Without this half, deleting every policy on the table would look like a fix.
  SELECT record_round_history(rid, qid) INTO n;
  SELECT count(*) INTO seen FROM question_history
   WHERE user_id = u AND question_id = qid;
  INSERT INTO result (check_name, got, want) VALUES
    ('the server records the round for everybody', n::text, '1'),
    ('and the row really landed', seen::text, '1');

  -- A PLAYER CANNOT EDIT THE ROW THE SERVER JUST WROTE FOR THEM.
  -- A refused UPDATE is SILENT — zero rows, no error — which is the single most
  -- misleading thing this database does and the reason #4 and #5 exist. So it is
  -- checked by counting what changed, never by catching an exception.
  PERFORM set_config('request.jwt.claim.sub', u::text, true);
  SET LOCAL ROLE authenticated;
  UPDATE question_history SET times_correct = 9999, last_correct = true
   WHERE user_id = u AND question_id = qid;
  GET DIAGNOSTICS n = ROW_COUNT;
  RESET ROLE;
  SELECT times_correct INTO seen FROM question_history
   WHERE user_id = u AND question_id = qid;
  INSERT INTO result (check_name, got, want) VALUES
    ('a player cannot edit their own history', n::text, '0'),
    ('the count they tried to forge is untouched', seen::text, '1');

  -- READING STAYS OPEN. The host's browser reads every player's history to shape
  -- question selection; a restrictive read policy would revert every room to a
  -- plain shuffle, silently, and nothing on any screen would say so.
  SET LOCAL ROLE anon;
  SELECT count(*) INTO n FROM question_history WHERE user_id = u;
  RESET ROLE;
  INSERT INTO result (check_name, got, want) VALUES
    ('question selection can still read history', n::text, '1');

  -- A HOST'S CORRECTION STILL REACHES THE PLAYER IT IS ABOUT. amend_ and
  -- revoke_ are the other two definer-rights writers, and 041 exists precisely
  -- because a host is very often a guest with no auth.uid() to grant anything to.
  PERFORM amend_question_history(u, qid, rid, false);
  SELECT times_correct INTO seen FROM question_history
   WHERE user_id = u AND question_id = qid;
  INSERT INTO result (check_name, got, want) VALUES
    ('a host can still correct a verdict', seen::text, '0');

  PERFORM revoke_question_history(u, qid, rid);
  SELECT count(*) INTO n FROM question_history
   WHERE user_id = u AND question_id = qid;
  INSERT INTO result (check_name, got, want) VALUES
    ('a disqualified round can still be taken back out', n::text, '0');

  PERFORM set_config('request.jwt.claim.sub', '', true);
END $$;


-- ============================================
-- MIGRATION 056 — A ROUND ENDS WITHOUT THE HOST
--
-- The stall this fixes: every phase change is a write from one phone, and the
-- timer-expiry path is behind canControlGame(). Host's screen locks mid-round
-- and the question never ends for anybody.
--
-- The dangerous half is NOT "does it advance" — it is "does it advance TOO
-- EARLY". op_submit_answer accepts an answer until started + timer + 3s. If
-- this closed the round inside that window it would turn an answer the same
-- database would have accepted into a blank, and no screen anywhere would say
-- so. Both directions are pinned, and the early one first.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  q uuid[] := ARRAY[]::uuid[];
  qid uuid;
  hostP uuid; aliceP uuid; strangerP uuid;
  other_room uuid;
  verdict text;
  ph text;
  n int;
  late_ok boolean;
BEGIN
  FOR i IN 1..3 LOOP
    qid := gen_random_uuid();
    INSERT INTO questions (id, question, correct_answer, format)
      VALUES (qid, 'Q' || i, 'yes', 'open');
    q := q || qid;
  END LOOP;

  INSERT INTO rooms (code, host_name, question_ids, questions_per_game,
                     question_timer, current_question, game_phase,
                     question_started_at)
    VALUES ('056900', 'Hosty', q, 2, 30, 0, 'question', now())
    RETURNING id INTO rid;
  INSERT INTO players (room_id, display_name, is_host)
    VALUES (rid, 'Hosty', true) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name) VALUES (rid, 'Alice')
    RETURNING id INTO aliceP;

  -- NOT DUE: the round has only just started. The most important rule here.
  SELECT op_advance_phase(rid, aliceP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a fresh round is not advanced', verdict, 'not due');

  -- THE RULE THAT MATTERS MOST, and it is stated BEHAVIOURALLY rather than by
  -- comparing two numbers.
  --
  -- op_submit_answer accepts an answer until started + timer + 3s, deliberately
  -- generous because that clock belongs to a person on a phone with a bad
  -- connection. If op_advance_phase ever closed a round INSIDE that window, an
  -- answer the same database would have accepted becomes a blank, and no screen
  -- anywhere says so.
  --
  -- So the check picks a moment when the server DEMONSTRABLY still takes an
  -- answer — it submits one and requires it to land — and then requires the
  -- advance to refuse at that same moment. Both real implementations, not a
  -- restatement of either one's arithmetic: asserting `advance_deadline >
  -- started + timer + 3s` would pass just as happily if 046 changed its own
  -- allowance, which is the shape of a check that cannot fail.
  UPDATE rooms SET question_started_at = now() - interval '32 seconds' WHERE id = rid;
  -- `rejected` is null when the answer landed; it names the reason when it did
  -- not. A rejection is not an error here, deliberately — the app has to tell
  -- "the timer beat you" from "the network died".
  SELECT (rejected IS NULL) INTO late_ok
    FROM op_submit_answer(rid, aliceP, 0, 'yes') LIMIT 1;
  SELECT op_advance_phase(rid, aliceP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('the server still takes an answer at this moment', late_ok::text, 'true'),
    ('and refuses to end the round in that same window', verdict, 'not due');

  -- A STRANGER CANNOT POKE SOMEBODY ELSE'S GAME. Checked while the room IS due,
  -- so a refusal here is about the caller and not about the clock — with the
  -- room not yet due this rule would pass for the wrong reason.
  UPDATE rooms SET question_started_at = now() - interval '60 seconds' WHERE id = rid;
  INSERT INTO rooms (code, host_name) VALUES ('056901', 'Elsewhere')
    RETURNING id INTO other_room;
  INSERT INTO players (room_id, display_name) VALUES (other_room, 'Stranger')
    RETURNING id INTO strangerP;
  SELECT op_advance_phase(rid, strangerP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a stranger cannot advance a game they are not in', verdict, 'not in this room');

  -- DUE, AND ANYBODY IN THE ROOM MAY DO IT — Alice is not the host.
  SELECT op_advance_phase(rid, aliceP) INTO verdict;
  SELECT game_phase INTO ph FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('a non-host can end a round the host slept through', verdict, 'question -> reveal'),
    ('and the room really moved', ph, 'reveal');

  -- EVERYBODY WAS CLOSED OUT BEFORE THE PHASE MOVED. Without this the reveal
  -- renders "No answer" for people whose rows had not been written yet — and
  -- the reveal is exactly where a blank stops meaning "still typing".
  SELECT count(*) INTO n FROM answers
   WHERE room_id = rid AND question_number = 0;
  INSERT INTO result (check_name, got, want) VALUES
    ('every player was given a row before the reveal', n::text, '2');

  -- IDEMPOTENT. Every phone polls, so two at once is the normal case.
  SELECT op_advance_phase(rid, hostP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a second caller changes nothing', verdict, 'nothing to do');

  -- A HUMAN DECISION IS NOT A CLOCK'S. The reveal -> scores -> next question
  -- steps are somebody deciding the room is ready, and moving them onto a timer
  -- would change the game rather than repair it.
  UPDATE rooms SET game_phase = 'reveal' WHERE id = rid;
  SELECT op_advance_phase(rid, aliceP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('the reveal is never advanced by the clock', verdict, 'nothing to do');

  -- THE COUNTDOWN, which strands a whole room before anybody has played a note.
  UPDATE rooms SET game_phase = 'countdown',
                   countdown_started_at = now() - interval '2 seconds'
   WHERE id = rid;
  SELECT op_advance_phase(rid, aliceP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a countdown still running is left alone', verdict, 'not due');

  UPDATE rooms SET countdown_started_at = now() - interval '30 seconds' WHERE id = rid;
  SELECT op_advance_phase(rid, aliceP) INTO verdict;
  SELECT game_phase INTO ph FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('a stranded countdown starts the game', verdict, 'countdown -> question'),
    ('and lands on the first question', ph, 'question');

  -- A QUESTION ANNOUNCED BUT NEVER STAMPED — the worse stall, found by the
  -- scenario written for the one above. Announcing the question and stamping
  -- its clock are two separate writes from the host's phone; die in the few
  -- hundred milliseconds between them and getServerTimeLeft returns the FULL
  -- duration on every phone, so no bar moves and nothing ever expires. Forever.
  --
  -- BOTH HALVES ARE PINNED, and the first is the one that matters: the round
  -- must NOT be ended. A round with no stamp has not begun, so ending it takes
  -- a question away from people who never saw the clock move. Starting it hands
  -- everybody a full, fair round and cannot shorten anyone's time, which is what
  -- makes it safe for any phone to ask for.
  UPDATE rooms SET game_phase = 'question', question_started_at = NULL,
                   current_question = 1
   WHERE id = rid;
  SELECT op_advance_phase(rid, aliceP) INTO verdict;
  SELECT game_phase INTO ph FROM rooms WHERE id = rid;
  SELECT count(*) INTO n FROM answers WHERE room_id = rid AND question_number = 1;
  INSERT INTO result (check_name, got, want) VALUES
    ('an unstamped round is started, not ended', verdict, 'clock started'),
    ('and the question is still being asked', ph, 'question'),
    ('with nobody closed out of it', n::text, '0');

  -- And it really is running now, so the ordinary expiry path can reach it.
  UPDATE rooms SET question_started_at = now() - interval '60 seconds' WHERE id = rid;
  SELECT op_advance_phase(rid, aliceP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a repaired round then ends on the clock like any other', verdict, 'question -> reveal');

  -- THE FINAL QUESTION IS A QUESTION. Its phase is `final_question`, not
  -- `question` — the client passed the wrong one to op_start_clock once and the
  -- last round of every game would have opened with its clock already spent.
  UPDATE rooms SET game_phase = 'final_question', current_question = 2,
                   question_started_at = now() - interval '60 seconds'
   WHERE id = rid;
  SELECT op_advance_phase(rid, aliceP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('the final question ends on the clock too', verdict, 'question -> reveal');
END $$;

-- ============================================
-- MIGRATION 057 — ONLY THE RULES REMOVE A PLAYER
--
-- `players` had FOR DELETE USING (true), so anyone who could reach the site
-- could remove any player from any live game, mid-round, with their score, in
-- one request.
--
-- Both halves are pinned. A check for only the refusals would go green on a
-- version where nobody can leave a room at all, and a check for only the
-- allowances would go green on the open door this replaces.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  hostP uuid; aliceP uuid; bobP uuid; botP uuid; ghostP uuid; twinP uuid;
  strangerRoom uuid; strangerP uuid;
  sharedUser uuid := gen_random_uuid();
  verdict text;
  n int;
BEGIN
  INSERT INTO rooms (code, host_name) VALUES ('057900', 'Hosty') RETURNING id INTO rid;
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (rid, 'Hosty', true, now()) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name, last_seen_at, user_id)
    VALUES (rid, 'Alice', now(), sharedUser) RETURNING id INTO aliceP;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Bob', now()) RETURNING id INTO bobP;
  INSERT INTO players (room_id, display_name, is_bot, last_seen_at)
    VALUES (rid, 'Practice Bot', true, NULL) RETURNING id INTO botP;

  -- THE HOLE ITSELF: a live player, present a moment ago, removed by somebody
  -- else in the room. This is what the open policy allowed in one request.
  SELECT op_remove_player(rid, aliceP, bobP) INTO verdict;
  SELECT count(*) INTO n FROM players WHERE id = bobP;
  INSERT INTO result (check_name, got, want) VALUES
    ('a live player cannot be removed by another player', verdict, 'not allowed'),
    ('and Bob is still in the room', n::text, '1');

  -- A STRANGER WITH THE ROOM CODE, who is not in the room at all.
  INSERT INTO rooms (code, host_name) VALUES ('057901', 'Elsewhere')
    RETURNING id INTO strangerRoom;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (strangerRoom, 'Stranger', now()) RETURNING id INTO strangerP;
  SELECT op_remove_player(rid, strangerP, bobP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a stranger cannot remove anybody', verdict, 'not allowed');

  -- LEAVING MUST STILL WORK. Without this half the lock would strand every
  -- player in every room forever, which is far worse than the hole.
  SELECT op_remove_player(rid, bobP, bobP) INTO verdict;
  SELECT count(*) INTO n FROM players WHERE id = bobP;
  INSERT INTO result (check_name, got, want) VALUES
    ('you can always leave', verdict, 'removed'),
    ('and the seat really goes', n::text, '0');

  -- A BOT IS THE HOST'S TO REMOVE, and ONLY the host's.
  SELECT op_remove_player(rid, aliceP, botP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a non-host cannot remove the bot', verdict, 'not allowed');
  SELECT op_remove_player(rid, hostP, botP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('the host can remove the bot', verdict, 'removed');

  -- A BOT IS NEVER SWEPT AS STALE. It sends no heartbeat, so by the timestamp
  -- rule it is stale the moment it is added — without this guard anybody in the
  -- room could delete the host's bot mid-game by calling the sweep path.
  INSERT INTO players (room_id, display_name, is_bot, last_seen_at)
    VALUES (rid, 'Practice Bot', true, now() - interval '10 minutes')
    RETURNING id INTO botP;
  SELECT op_remove_player(rid, aliceP, botP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a long-silent bot is still not sweepable', verdict, 'not allowed');

  -- THE STALE SWEEP MUST STILL WORK, or every abandoned seat stays forever and
  -- the room never empties.
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Ghost', now() - interval '10 minutes') RETURNING id INTO ghostP;
  SELECT op_remove_player(rid, aliceP, ghostP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a seat that has gone quiet can be swept', verdict, 'removed');

  -- CANNOT TELL MEANS HERE. A row with no timestamps at all is protected --
  -- treating absence of evidence as evidence of absence once had hosts kicking
  -- every player in the room seconds after they joined.
  INSERT INTO players (room_id, display_name, last_seen_at, joined_at)
    VALUES (rid, 'Unknown', NULL, NULL) RETURNING id INTO ghostP;
  SELECT op_remove_player(rid, aliceP, ghostP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a seat with no timestamp at all is protected', verdict, 'not allowed');

  -- A DUPLICATE OF YOUR OWN SEAT. claimSeat clears these, and since invisible
  -- accounts a guest carries a user id too, so it covers them.
  INSERT INTO players (room_id, display_name, last_seen_at, user_id)
    VALUES (rid, 'Alice', now(), sharedUser) RETURNING id INTO twinP;
  SELECT op_remove_player(rid, aliceP, twinP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('you can clear a duplicate of your own seat', verdict, 'removed');

  -- ...AND TWO GUESTS WITH NO ID ARE NOT "THE SAME PERSON". If a null user_id
  -- matched a null user_id, every guest could remove every other guest and this
  -- migration would have closed nothing at all.
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Carol', now()) RETURNING id INTO twinP;
  SELECT op_remove_player(rid, bobP, twinP) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('two players with no account are not the same person', verdict, 'not allowed');

  -- Removing somebody already gone is not an error: Realtime re-delivers, and
  -- both sweeps can fire for the same row.
  SELECT op_remove_player(rid, aliceP, gen_random_uuid()) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('removing a seat that is already gone is harmless', verdict, 'already gone');
END $$;

-- ============================================
-- MIGRATION 058 — ONLY THE RULES MAKE YOU HOST
--
-- `players` had FOR UPDATE USING (true), so anyone could set is_host on their
-- own row in any live game. A host overrides the machine's verdict on any
-- answer, and migration 041 makes that amend the PERMANENT question_history of
-- every player it touches. One request took over somebody's game and let the
-- taker rewrite other people's records.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  hostP uuid; aliceP uuid; botP uuid; ghostRoom uuid; ghostHost uuid; bystander uuid;
  verdict text; n int; seized text;
BEGIN
  INSERT INTO rooms (code, host_name) VALUES ('058900', 'Hosty') RETURNING id INTO rid;
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (rid, 'Hosty', true, now()) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Alice', now()) RETURNING id INTO aliceP;
  INSERT INTO players (room_id, display_name, is_bot, last_seen_at)
    VALUES (rid, 'Practice Bot', true, now()) RETURNING id INTO botP;

  -- THE HOLE ITSELF: an ordinary player takes the room while the host is here.
  SELECT op_set_host_role(rid, aliceP, aliceP, 'host', true) INTO verdict;
  SELECT count(*) INTO n FROM players WHERE room_id = rid AND is_host AND id = aliceP;
  INSERT INTO result (check_name, got, want) VALUES
    ('a player cannot make themselves host', verdict, 'not allowed'),
    ('and they did not get the crown', n::text, '0');

  -- COLUMN PRIVILEGE, which is the mechanism the whole slice rests on. RLS is
  -- not what stops this: the UPDATE policy is still USING (true), and it is the
  -- GRANT that was narrowed. Asserting the policy would prove nothing.
  seized := CASE WHEN has_column_privilege('anon', 'public.players', 'is_host', 'UPDATE')
                 THEN 'writable' ELSE 'refused' END;
  INSERT INTO result (check_name, got, want) VALUES
    ('is_host is not a column a client may write', seized, 'refused');

  -- AND THE THREE THAT MUST STAY WRITABLE. Revoking last_seen_at would sweep
  -- every player in every room as stale within two minutes -- far worse than
  -- the hole being closed.
  INSERT INTO result (check_name, got, want) VALUES
    ('the heartbeat column stays writable',
      CASE WHEN has_column_privilege('anon', 'public.players', 'last_seen_at', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'writable'),
    ('the unload beacon column stays writable',
      CASE WHEN has_column_privilege('anon', 'public.players', 'disconnected_at', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'writable'),
    ('the ready toggle stays writable',
      CASE WHEN has_column_privilege('anon', 'public.players', 'is_ready', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'writable');

  -- THE HOST MAY HAND IT OVER DELIBERATELY, and doing so must leave exactly one
  -- host. promoteToHost used to set the new one without clearing the old, so
  -- every promotion ADDED a host -- the photographed "two copies both flagged
  -- HOST" this project spent a session on.
  SELECT op_set_host_role(rid, hostP, aliceP, 'host', true) INTO verdict;
  SELECT count(*) INTO n FROM players WHERE room_id = rid AND is_host;
  INSERT INTO result (check_name, got, want) VALUES
    ('the host can hand the room over', verdict, 'ok'),
    ('and the room has exactly one host afterwards', n::text, '1');

  -- A BOT IS NEVER HOST OR CO-HOST. A room whose host is a bot is a room
  -- nobody can start, advance or judge.
  SELECT op_set_host_role(rid, aliceP, botP, 'host', true) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a bot can never be made host', verdict, 'not allowed');
  SELECT op_set_host_role(rid, aliceP, botP, 'cohost', true) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('nor co-host', verdict, 'not allowed');

  -- CO-HOST IS THE HOST'S TO GRANT.
  SELECT op_set_host_role(rid, aliceP, hostP, 'cohost', true) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('the host can appoint a co-host', verdict, 'ok');

  -- PROMOTION AFTER THE HOST HAS GONE MUST STILL WORK, or a room whose host
  -- left is a room nobody can ever start again.
  INSERT INTO rooms (code, host_name) VALUES ('058901', 'Ghosty') RETURNING id INTO ghostRoom;
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (ghostRoom, 'Ghosty', true, now() - interval '10 minutes') RETURNING id INTO ghostHost;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (ghostRoom, 'Bystander', now()) RETURNING id INTO bystander;
  SELECT op_set_host_role(ghostRoom, bystander, bystander, 'host', true) INTO verdict;
  SELECT count(*) INTO n FROM players WHERE room_id = ghostRoom AND is_host;
  INSERT INTO result (check_name, got, want) VALUES
    ('a leaderless room can promote somebody', verdict, 'ok'),
    ('and still ends up with exactly one host', n::text, '1');

  -- CANNOT TELL MEANS HERE. A host row with no timestamps at all counts as
  -- present, so a room is not declared leaderless just because nobody has
  -- heartbeated yet -- which would let the first person through the door take
  -- a room whose host is simply new.
  UPDATE players SET is_host = true, last_seen_at = NULL, joined_at = NULL
   WHERE id = ghostHost;
  UPDATE players SET is_host = false WHERE id = bystander;
  SELECT op_set_host_role(ghostRoom, bystander, bystander, 'host', true) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a host with no timestamp still counts as present', verdict, 'not allowed');
END $$;

-- ============================================
-- MIGRATION 059 — RATE THE HOST ONLY IF YOU PLAYED IT ALL
--
-- The owner's rule. The danger is not that it refuses too much — that is the
-- point — but that it refuses the FLAG too, which is the one thing a player who
-- left in disgust must still be able to do. Both directions are pinned.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  q uuid[] := ARRAY[]::uuid[];
  qid uuid;
  hostU uuid := gen_random_uuid();
  hostP uuid; fullP uuid; lateP uuid; awayP uuid;
  verdict text; n int;
BEGIN
  INSERT INTO auth.users VALUES (hostU);
  FOR i IN 1..3 LOOP
    qid := gen_random_uuid();
    INSERT INTO questions (id, question, correct_answer, format)
      VALUES (qid, 'Q' || i, 'yes', 'open');
    q := q || qid;
  END LOOP;
  -- Three questions => op_room_total_questions is 2, rounds are 0,1,2.
  INSERT INTO rooms (code, host_name, question_ids, current_question, game_phase)
    VALUES ('059900', 'Hosty', q, 2, 'reveal') RETURNING id INTO rid;
  INSERT INTO players (room_id, user_id, display_name, is_host)
    VALUES (rid, hostU, 'Hosty', true) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name) VALUES (rid, 'Full') RETURNING id INTO fullP;
  INSERT INTO players (room_id, display_name) VALUES (rid, 'Late') RETURNING id INTO lateP;
  INSERT INTO players (room_id, display_name) VALUES (rid, 'Away') RETURNING id INTO awayP;

  -- Full played every round. Away kept her SEAT throughout, so the blank fill
  -- wrote her a row every round even while her screen was off — that is exactly
  -- the case the owner wanted to keep eligible. Late joined at round 2.
  FOR i IN 0..2 LOOP
    INSERT INTO answers (room_id, player_id, question_number, wager, submitted_answer)
      VALUES (rid, fullP, i, 1, 'yes');
    INSERT INTO answers (room_id, player_id, question_number, wager, submitted_answer)
      VALUES (rid, awayP, i, 1, '');
  END LOOP;
  INSERT INTO answers (room_id, player_id, question_number, wager, submitted_answer)
    VALUES (rid, lateP, 2, 1, 'yes');

  SELECT op_rate_host(rid, fullP, 'device:full', (1)::smallint) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('somebody who played the whole game can rate', verdict, 'ok');

  -- AWAY BUT STILL SEATED IS ELIGIBLE. This is the owner's line, and getting it
  -- wrong would punish somebody for putting their phone down.
  SELECT op_rate_host(rid, awayP, 'device:away', (1)::smallint) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('away with the seat kept still counts as playing it all', verdict, 'ok');

  -- The rule itself.
  SELECT op_rate_host(rid, lateP, 'device:late', (-1)::smallint) INTO verdict;
  SELECT count(*) INTO n FROM host_ratings
   WHERE room_id = rid AND voter_id = 'device:late';
  INSERT INTO result (check_name, got, want) VALUES
    ('somebody who joined midway cannot rate', verdict, 'you did not play the whole game'),
    ('and nothing was recorded for them', n::text, '0');

  -- THE FLAG IS NOT GATED BY IT. Somebody who left because the host was
  -- improper must still be able to report them — that is what made the
  -- stricter rating rule defensible in the first place.
  SELECT op_rate_host(rid, lateP, 'device:late', NULL, 'unfair_judging', 'left because of this')
    INTO verdict;
  SELECT count(*) INTO n FROM host_ratings
   WHERE room_id = rid AND voter_id = 'device:late' AND flag_reason IS NOT NULL;
  INSERT INTO result (check_name, got, want) VALUES
    ('but they can still FLAG the host', verdict, 'ok'),
    ('and the report is recorded', n::text, '1');

  -- A flag sent WITH a refused rating must still land, or the one thing a
  -- leaver can do is lost to the rule that stops the other.
  SELECT op_rate_host(rid, lateP, 'device:late2', (-1)::smallint, 'rude', 'note') INTO verdict;
  SELECT count(*) INTO n FROM host_ratings
   WHERE room_id = rid AND voter_id = 'device:late2'
     AND flag_reason IS NOT NULL AND rating IS NULL;
  INSERT INTO result (check_name, got, want) VALUES
    ('a flag riding with a refused rating still lands', verdict, 'ok'),
    ('with the report kept and the rating dropped', n::text, '1');

  -- NOT ON THE LAST ROUND YET. Before that, "present for every round so far" is
  -- not "played the whole game" — otherwise somebody rates at round one and
  -- leaves.
  UPDATE rooms SET current_question = 1 WHERE id = rid;
  SELECT op_rate_host(rid, fullP, 'device:early', (1)::smallint) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('nobody can rate before the final round', verdict, 'you did not play the whole game');
END $$;

-- ============================================
-- MIGRATION 060 — THE SERVER MOVES THE GAME ON
--
-- The phase is the most damaging column on `rooms`: with UPDATE open, anyone
-- could shove a live game to `results`, back to `lobby`, or on to a question
-- nobody has been asked. This is the guard that makes locking it possible.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  ghostRoom uuid;
  hostP uuid; aliceP uuid; botP uuid; strangerP uuid; ghostHost uuid; bystander uuid;
  verdict text; ph text; qn int;
BEGIN
  INSERT INTO rooms (code, host_name, game_phase, current_question)
    VALUES ('060900', 'Hosty', 'reveal', 2) RETURNING id INTO rid;
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (rid, 'Hosty', true, now()) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Alice', now()) RETURNING id INTO aliceP;
  INSERT INTO players (room_id, display_name, is_bot, last_seen_at)
    VALUES (rid, 'Practice Bot', true, now()) RETURNING id INTO botP;

  -- THE HOLE: an ordinary player ends somebody else's game.
  SELECT op_set_phase(rid, aliceP, 'reveal', 'results') INTO verdict;
  SELECT game_phase INTO ph FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('an ordinary player cannot end the game', verdict, 'not allowed'),
    ('and the room is still on the reveal', ph, 'reveal');

  -- A STRANGER WITH THE ROOM CODE, who is not in the room at all.
  INSERT INTO rooms (code, host_name) VALUES ('060901', 'Elsewhere') RETURNING id INTO ghostRoom;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (ghostRoom, 'Stranger', now()) RETURNING id INTO strangerP;
  SELECT op_set_phase(rid, strangerP, 'reveal', 'lobby') INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a stranger cannot move a game they are not in', verdict, 'not allowed');

  -- A BOT NEVER DRIVES. It cannot press anything, but it is a row in `players`
  -- like any other and would otherwise satisfy "present in the room".
  SELECT op_set_phase(rid, botP, 'reveal', 'results') INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a bot cannot move the game on', verdict, 'not allowed');

  -- THE HOST CAN, which is the half that must not be broken by the half above.
  SELECT op_set_phase(rid, hostP, 'reveal', 'answer_reveal') INTO verdict;
  SELECT game_phase INTO ph FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('the host can move the game on', verdict, 'ok'),
    ('and the room really moved', ph, 'answer_reveal');

  -- A CO-HOST CAN TOO. That is the entire point of the role.
  UPDATE players SET is_cohost = true WHERE id = aliceP;
  SELECT op_set_phase(rid, aliceP, 'answer_reveal', 'scores_reveal') INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a co-host can move the game on', verdict, 'ok');
  UPDATE players SET is_cohost = false WHERE id = aliceP;

  -- COMPARE-AND-SET. A stale click must not rewind a game, and two phones
  -- pressing at once must move it exactly one step.
  SELECT op_set_phase(rid, hostP, 'reveal', 'results') INTO verdict;
  SELECT game_phase INTO ph FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('a click from a phase the room has left does nothing', verdict, 'already moved'),
    ('and it did not rewind the game', ph, 'scores_reveal');

  -- THE QUESTION NUMBER MOVES WITH THE PHASE, and only when asked. Passing
  -- null must leave it alone rather than blanking it.
  SELECT op_set_phase(rid, hostP, 'scores_reveal', 'question', 3) INTO verdict;
  SELECT current_question INTO qn FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('the next question number is set with the phase', qn::text, '3');
  SELECT op_set_phase(rid, hostP, 'question', 'reveal') INTO verdict;
  SELECT current_question INTO qn FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('and is left alone when none is given', qn::text, '3');

  -- NOT A PHASE AT ALL.
  SELECT op_set_phase(rid, hostP, 'reveal', 'wherever') INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('an unknown phase is refused', verdict, 'not a phase');

  -- A LEADERLESS ROOM IS NOT FROZEN. The game must not sit stuck behind one
  -- phone: with no live host, anybody still here may move it on. This is the
  -- deputy rule, and without it every abandoned-host room is unplayable.
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (ghostRoom, 'Ghosty', true, now() - interval '10 minutes') RETURNING id INTO ghostHost;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (ghostRoom, 'Bystander', now()) RETURNING id INTO bystander;
  UPDATE rooms SET game_phase = 'reveal' WHERE id = ghostRoom;
  SELECT op_set_phase(ghostRoom, bystander, 'reveal', 'answer_reveal') INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a room whose host has gone is not frozen', verdict, 'ok');

  -- ...BUT ONLY WHEN THE HOST HAS REALLY GONE. A host who is simply present
  -- must not be overridable by anybody in the room, or the guard means nothing.
  UPDATE players SET last_seen_at = now() WHERE id = ghostHost;
  SELECT op_set_phase(ghostRoom, bystander, 'answer_reveal', 'results') INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a live host cannot be overridden by a bystander', verdict, 'not allowed');
END $$;

-- ============================================
-- MIGRATION 070 — A DISQUALIFICATION CAN BE UNDONE
--
-- One unconfirmed tap set every answer in a round to wrong and worth nothing,
-- and there was no way back from it on any screen. The verdicts come back from
-- auto_correct — which 049 deliberately never touches — and the scores are
-- recomputed from the wager by op_set_judgement's own rule.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  hostP uuid; aliceP uuid; bobP uuid; strangerP uuid; otherRoom uuid;
  qA uuid := gen_random_uuid(); qB uuid := gen_random_uuid();
  n int; ic boolean; sc int; dq boolean; hr boolean;
BEGIN
  -- Two questions, so op_room_total_questions() reports 1 and round 0 is a
  -- REGULAR round while round 1 is the final one that subtracts.
  INSERT INTO rooms (code, host_name, game_phase, current_question, question_ids)
    VALUES ('070900', 'Hosty', 'reveal', 0, ARRAY[qA, qB]) RETURNING id INTO rid;
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (rid, 'Hosty', true, now()) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Alice', now()) RETURNING id INTO aliceP;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Bob', now()) RETURNING id INTO bobP;

  -- Alice got it right, Bob did not. Both rounds recorded.
  INSERT INTO answers (room_id, player_id, question_number, question_id,
                       submitted_answer, wager, is_correct, auto_correct,
                       score_earned, history_recorded)
    VALUES (rid, aliceP, 0, qA, 'Paris', 4, true,  true,  4, true),
           (rid, bobP,   0, qA, 'Lyon',  3, false, false, 0, true);

  PERFORM op_disqualify_round(rid, 0, hostP);
  SELECT is_correct, score_earned, coalesce(disqualified, false)
    INTO ic, sc, dq FROM answers WHERE room_id = rid AND player_id = aliceP;
  INSERT INTO result (check_name, got, want) VALUES
    ('disqualifying still throws the round out', dq::text, 'true'),
    ('and takes the points with it', sc::text, '0');

  -- AND IT COMES BACK.
  SELECT op_undisqualify_round(rid, 0, hostP) INTO n;
  INSERT INTO result (check_name, got, want) VALUES
    ('undoing touches every answer in the round', n::text, '2');

  SELECT is_correct, score_earned, coalesce(disqualified, false), coalesce(history_recorded, true)
    INTO ic, sc, dq, hr FROM answers WHERE room_id = rid AND player_id = aliceP;
  INSERT INTO result (check_name, got, want) VALUES
    ('a right answer is right again', ic::text, 'true'),
    ('and is paid its wager again', sc::text, '4'),
    ('and the round is no longer thrown out', dq::text, 'false'),
    ('and its mastery can be recorded again', hr::text, 'false');

  SELECT is_correct, score_earned INTO ic, sc
    FROM answers WHERE room_id = rid AND player_id = bobP;
  INSERT INTO result (check_name, got, want) VALUES
    ('a wrong answer is wrong again', ic::text, 'false'),
    ('and a regular round never subtracts', sc::text, '0');

  -- THE WAGER IS SPENT AGAIN. This is the half a player feels: 068 hands the
  -- wager back while the round is thrown out, so undoing must take it away.
  INSERT INTO result (check_name, got, want) VALUES
    ('the wager is spent again', op_next_wager(rid, aliceP, 1)::text, '1');

  -- ONLY A ROUND THAT WAS ACTUALLY THROWN OUT. Calling it on a live round must
  -- not quietly rewrite the host's own overrides back to the machine's verdict.
  UPDATE answers SET is_correct = true, score_earned = 3
   WHERE room_id = rid AND player_id = bobP;
  SELECT op_undisqualify_round(rid, 0, hostP) INTO n;
  SELECT is_correct, score_earned INTO ic, sc
    FROM answers WHERE room_id = rid AND player_id = bobP;
  INSERT INTO result (check_name, got, want) VALUES
    ('a round that was never thrown out is left alone', n::text, '0'),
    ('so a host override survives it', ic::text, 'true'),
    ('with its points intact', sc::text, '3');

  -- THE FINAL ROUND IS THE ONE THAT SUBTRACTS, and the undo has to know that.
  INSERT INTO answers (room_id, player_id, question_number, question_id,
                       submitted_answer, wager, is_correct, auto_correct, score_earned)
    VALUES (rid, aliceP, 1, qB, 'wrong', 20, false, false, -20);
  PERFORM op_disqualify_round(rid, 1, hostP);
  PERFORM op_undisqualify_round(rid, 1, hostP);
  SELECT score_earned INTO sc
    FROM answers WHERE room_id = rid AND player_id = aliceP AND question_number = 1;
  INSERT INTO result (check_name, got, want) VALUES
    ('a wrong final answer loses its wager again', sc::text, '-20');

  -- NOT ANYBODY'S BUTTON. Throwing a round out and putting it back are one
  -- power, so they carry one guard.
  PERFORM op_disqualify_round(rid, 0, hostP);
  SELECT op_undisqualify_round(rid, 0, aliceP) INTO n;
  INSERT INTO result (check_name, got, want) VALUES
    ('an ordinary player cannot put a round back', n::text, '-1');

  INSERT INTO rooms (code, host_name) VALUES ('070901', 'Elsewhere') RETURNING id INTO otherRoom;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (otherRoom, 'Stranger', now()) RETURNING id INTO strangerP;
  SELECT op_undisqualify_round(rid, 0, strangerP) INTO n;
  SELECT coalesce(disqualified, false) INTO dq
    FROM answers WHERE room_id = rid AND player_id = aliceP AND question_number = 0;
  INSERT INTO result (check_name, got, want) VALUES
    ('nor can a stranger with the room code', n::text, '-1'),
    ('and the round is still thrown out', dq::text, 'true');
END $$;

-- ============================================
-- MIGRATION 069 — A ROUND'S CLOCK BELONGS TO THAT ROUND, AND NO ROUND IS SKIPPED
--
-- Both rules come from one live game. A room that announced round N+1 while
-- still holding round N's stamp had a deadline already in the past, so the
-- first phone to poll ended the round before anybody could type; and a second
-- tap on "Next Question" inside the screen fade announced N+2, a round nobody
-- was ever asked.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  hostP uuid;
  verdict text; ts timestamptz; qn int; ph text;
BEGIN
  INSERT INTO rooms (code, host_name, game_phase, current_question,
                     question_started_at, question_timer)
    VALUES ('069900', 'Hosty', 'scores_reveal', 2, now() - interval '90 seconds', 30)
    RETURNING id INTO rid;
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (rid, 'Hosty', true, now()) RETURNING id INTO hostP;

  -- ENTERING A NEW ROUND DROPS THE OLD ROUND'S CLOCK, in the same statement.
  SELECT op_set_phase(rid, hostP, NULL, 'question', 3) INTO verdict;
  SELECT question_started_at INTO ts FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('the next round is announced', verdict, 'ok'),
    ('and it does not open on the last round''s clock',
     CASE WHEN ts IS NULL THEN 'cleared' ELSE 'STALE' END, 'cleared');

  -- A CLOCK THAT IS RUNNING IS LEFT ALONE. Re-announcing the round the room is
  -- already on is ordinary — Realtime re-delivers, and two controllers press —
  -- and wiping a live clock there would restart everybody's timer mid-round.
  UPDATE rooms SET question_started_at = now() - interval '5 seconds' WHERE id = rid;
  SELECT op_set_phase(rid, hostP, NULL, 'question', 3) INTO verdict;
  SELECT question_started_at INTO ts FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('re-announcing the round the room is on keeps its running clock',
     CASE WHEN ts IS NULL THEN 'WIPED' ELSE 'kept' END, 'kept');

  -- AND SO IS EVERY OTHER PHASE'S. The reveal reads the same stamp to decide
  -- what to show, so clearing it on the way out of a question would be worse
  -- than the bug.
  SELECT op_set_phase(rid, hostP, NULL, 'reveal') INTO verdict;
  SELECT question_started_at INTO ts FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('moving to the reveal leaves the clock alone',
     CASE WHEN ts IS NULL THEN 'WIPED' ELSE 'kept' END, 'kept');

  -- A GAME NEVER JUMPS A ROUND. The room is on 3; 5 is two away.
  SELECT op_set_phase(rid, hostP, NULL, 'question', 5) INTO verdict;
  SELECT current_question INTO qn FROM rooms WHERE id = rid;
  SELECT game_phase INTO ph FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('a call that skips a round is refused', verdict, 'skips a round'),
    ('and the room stays on the round it was on', qn::text, '3'),
    ('and the phase does not move either', ph, 'reveal');

  -- ONE STEP STILL WORKS, which is the half the guard must not break.
  SELECT op_set_phase(rid, hostP, NULL, 'question', 4) INTO verdict;
  SELECT current_question INTO qn FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('advancing by exactly one still works', verdict, 'ok'),
    ('and the room really moved', qn::text, '4');

  -- GOING BACK IS NOT A SKIP. Play Again and Start Game both send question 0
  -- from wherever the game ended, and refusing that would stop a room ever
  -- playing twice.
  SELECT op_set_phase(rid, hostP, NULL, 'lobby', 0) INTO verdict;
  SELECT current_question INTO qn FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('resetting the room to question 0 is not a skip', verdict, 'ok'),
    ('and the room is back at the start', qn::text, '0');
END $$;

-- ============================================
-- MIGRATION 061 — ONLY THE RULES CHANGE THE ROOM
--
-- game_phase and current_question are the two most damaging columns in this
-- database: anyone could shove a live game to `results`, back to `lobby`, or on
-- to a question nobody has been asked. RLS is NOT what stops it — the UPDATE
-- policy is still USING (true) — so these assert column privilege, and a check
-- on the policy would prove nothing.
-- ============================================

DO $$
DECLARE
  rid uuid := gen_random_uuid();
  hostP uuid;
  verdict text; ph text; qn int;
BEGIN
  INSERT INTO result (check_name, got, want) VALUES
    ('the game phase is not a column a client may write',
      CASE WHEN has_column_privilege('anon', 'public.rooms', 'game_phase', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'refused'),
    ('nor the question number',
      CASE WHEN has_column_privilege('anon', 'public.rooms', 'current_question', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'refused');

  -- AND THE ONES THAT MUST STAY. Revoking any of these breaks the game far
  -- worse than the hole being closed: no questions could be chosen, no timer
  -- could start, no game could be started or ended, no host setting saved.
  INSERT INTO result (check_name, got, want) VALUES
    ('question selection still works',
      CASE WHEN has_column_privilege('anon', 'public.rooms', 'question_ids', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'writable'),
    ('the round clock still works',
      CASE WHEN has_column_privilege('anon', 'public.rooms', 'question_started_at', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'writable'),
    ('the countdown still works',
      CASE WHEN has_column_privilege('anon', 'public.rooms', 'countdown_started_at', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'writable'),
    ('lobby / playing still works',
      CASE WHEN has_column_privilege('anon', 'public.rooms', 'status', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'writable'),
    ('host settings still work',
      CASE WHEN has_column_privilege('anon', 'public.rooms', 'question_timer', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'writable'),
    ('the room tally still works',
      CASE WHEN has_column_privilege('anon', 'public.rooms', 'room_scores', 'UPDATE')
           THEN 'writable' ELSE 'refused' END, 'writable');

  -- A PHASE CAN BE CLEARED, which is a real state this app uses: the lobby's
  -- pre-start reset writes NULL so the room is never simultaneously "playing"
  -- and phase "lobby". NULL is not interchangeable with 'lobby' —
  -- syncToCurrentState returns early on a falsy phase — so the function has to
  -- be able to say it rather than the app substituting something.
  INSERT INTO rooms (code, host_name, game_phase, current_question)
    VALUES ('061900', 'Hosty', 'results', 7) RETURNING id INTO rid;
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (rid, 'Hosty', true, now()) RETURNING id INTO hostP;

  SELECT op_set_phase(rid, hostP, NULL, NULL, 0) INTO verdict;
  SELECT game_phase, current_question INTO ph, qn FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('the phase can be cleared', verdict, 'ok'),
    ('and it really is null', COALESCE(ph, '(null)'), '(null)'),
    ('with the question number reset alongside it', qn::text, '0');

  -- Clearing is still a privileged move: it is how a game is reset.
  UPDATE rooms SET game_phase = 'question' WHERE id = rid;
  INSERT INTO players (room_id, display_name, last_seen_at) VALUES (rid, 'Alice', now());
  SELECT op_set_phase(rid, (SELECT id FROM players WHERE room_id = rid AND display_name = 'Alice'),
                      NULL, NULL, 0) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('an ordinary player cannot clear the phase', verdict, 'not allowed');
END $$;


-- ============================================
-- MIGRATION 062 — A DEPUTY CAN ACTUALLY ADVANCE
--
-- Two questions about an absent host, two deliberately different answers, and
-- 060 gave them one window:
--
--   may I take the crown?    120s (STALE_TIMEOUT_MS)   hard to undo
--   may I move the game on?   30s (HOST_HANDOVER_MS)   the game must not stall
--
-- Between 30 and 120 seconds the client deputised somebody, activated their
-- buttons and announced it in the chat, and the server refused every press
-- without telling anyone.
--
-- THE RULES BELOW STATE THE BEHAVIOUR, NEVER THE NUMBER. Asserting
-- "the window is 25 seconds" would pass just as happily if the client's
-- HOST_HANDOVER_MS moved and the two drifted apart again — which is the whole
-- fault. What has to hold is that a deputy the CLIENT would have deputised is
-- allowed, and that a present host still cannot be overridden.
--
-- The 45-second sample is the point: every earlier rule about a leaderless room
-- used "10 minutes ago" against "now", so both sides were far outside the
-- window and the gap between them was never tested at all.
-- ============================================
DO $$
DECLARE
  rid uuid;
  hostP uuid;
  deputyP uuid;
  verdict text;
BEGIN
  INSERT INTO rooms (code, host_name, category, status, game_phase, current_question)
    VALUES ('062001', 'Hosty', 'history', 'playing', 'reveal', 2) RETURNING id INTO rid;
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (rid, 'Hosty', true, now() - interval '45 seconds') RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Deputy', now()) RETURNING id INTO deputyP;

  -- THE BUG ITSELF. 45 seconds is past HOST_HANDOVER_MS and short of
  -- STALE_TIMEOUT_MS: the client has deputised, so the server must agree.
  SELECT op_set_phase(rid, deputyP, NULL, 'answer_reveal') INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a deputy may advance while the host is merely away', verdict, 'ok');

  -- ...AND THE CROWN DOES NOT MOVE WITH IT. This is the half that makes the
  -- split correct rather than just permissive: the host glanced at a
  -- notification, and must not come back to find they no longer run their game.
  INSERT INTO result (check_name, got, want) VALUES
    ('but the host still holds the crown at 45s',
     CASE WHEN op_room_has_live_host(rid) THEN 'held' ELSE 'lost' END, 'held');
  SELECT op_set_host_role(rid, deputyP, deputyP, 'host', true) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('so a deputy cannot crown themselves at 45s', verdict, 'not allowed');

  -- A PRESENT HOST IS STILL UNTOUCHABLE, or the guard means nothing. Removing
  -- the liveness test entirely would pass every rule above this one.
  UPDATE players SET last_seen_at = now() WHERE id = hostP;
  SELECT op_set_phase(rid, deputyP, NULL, 'results') INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a present host cannot be overridden', verdict, 'not allowed');

  -- The two windows must not be collapsed the other way either: a host really
  -- gone stops holding the crown.
  UPDATE players SET last_seen_at = now() - interval '10 minutes' WHERE id = hostP;
  INSERT INTO result (check_name, got, want) VALUES
    ('a host gone ten minutes has lost the crown',
     CASE WHEN op_room_has_live_host(rid) THEN 'held' ELSE 'lost' END, 'lost');
END $$;


-- ============================================
-- 065 — THE HOST CAN REMOVE A PLAYER, AND OPTIONALLY KEEP THEM OUT
--
-- BOTH HALVES OF EVERY RULE. A check that only asserts a refusal goes green on
-- a build where nobody can be removed at all, and a check that only asserts a
-- removal goes green on one where anybody can remove anybody. Each pair below
-- pins the allowed case AND the refused one.
-- ============================================
DO $$
DECLARE
  rid uuid := gen_random_uuid();
  otherRid uuid := gen_random_uuid();
  hostU uuid := gen_random_uuid();
  bobU uuid := gen_random_uuid();
  hostP uuid; bobP uuid; carolP uuid; botP uuid; guestP uuid;
  verdict text;
  n int;
BEGIN
  INSERT INTO auth.users (id) VALUES (hostU), (bobU) ON CONFLICT DO NOTHING;
  INSERT INTO rooms (id, code, host_name) VALUES (rid, '065A', 'Alice');
  INSERT INTO rooms (id, code, host_name) VALUES (otherRid, '065B', 'Alice');

  INSERT INTO players (room_id, display_name, is_host, user_id, last_seen_at)
    VALUES (rid, 'Alice', true, hostU, now()) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name, user_id, last_seen_at)
    VALUES (rid, 'Bob', bobU, now()) RETURNING id INTO bobP;
  INSERT INTO players (room_id, display_name, user_id, last_seen_at)
    VALUES (rid, 'Carol', gen_random_uuid(), now()) RETURNING id INTO carolP;
  INSERT INTO players (room_id, display_name, is_bot)
    VALUES (rid, 'Practice Bot', true) RETURNING id INTO botP;
  -- A guest whose anonymous sign-in never landed: no identity to ban.
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Nameless', now()) RETURNING id INTO guestP;

  -- WHO MAY ASK. Only the host, never on themselves, and never on a bot —
  -- a bot goes through op_remove_player, which has allowed it since 057.
  SELECT op_kick_player(rid, bobP, carolP, false) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a player who is not the host cannot remove anybody', verdict, 'not allowed');
  SELECT op_kick_player(rid, hostP, hostP, false) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('the host cannot remove themselves through this', verdict, 'not allowed');
  SELECT op_kick_player(rid, hostP, botP, true) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a bot is not kicked through this function', verdict, 'not allowed');
  SELECT count(*) INTO n FROM players WHERE id = botP;
  INSERT INTO result (check_name, got, want) VALUES
    ('and the bot is still sitting there', n::text, '1');

  -- EJECT: gone from the room, and NOT banned.
  SELECT op_kick_player(rid, hostP, carolP, false) INTO verdict;
  SELECT count(*) INTO n FROM players WHERE id = carolP;
  INSERT INTO result (check_name, got, want) VALUES
    ('the host can eject a player', verdict, 'removed'),
    ('and the seat really goes', n::text, '0');
  SELECT count(*) INTO n FROM room_bans WHERE room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('ejecting does NOT ban them', n::text, '0');

  -- KICK: gone, and recorded.
  SELECT op_kick_player(rid, hostP, bobP, true) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('the host can kick a player', verdict, 'removed');
  INSERT INTO result (check_name, got, want) VALUES
    ('and a kick is recorded against that room',
     CASE WHEN op_is_banned(rid, bobU) THEN 'banned' ELSE 'free' END, 'banned');

  -- ONE ROOM, NOT THE GAME. A kick that leaked to every room would be a ban,
  -- which is not what this is and not what any screen says it is.
  INSERT INTO result (check_name, got, want) VALUES
    ('a kick does not follow them to another room',
     CASE WHEN op_is_banned(otherRid, bobU) THEN 'banned' ELSE 'free' END, 'free');

  -- AND NOBODY ELSE IS CAUGHT BY IT.
  INSERT INTO result (check_name, got, want) VALUES
    ('the host is not banned from their own room',
     CASE WHEN op_is_banned(rid, hostU) THEN 'banned' ELSE 'free' END, 'free');

  -- CANNOT TELL IS NOT BANNED. A guest with no auth identity must never be
  -- locked out of every room in the game by a NULL comparison.
  INSERT INTO result (check_name, got, want) VALUES
    ('a player with no identity is not banned everywhere',
     CASE WHEN op_is_banned(rid, NULL) THEN 'banned' ELSE 'free' END, 'free');

  -- AND THE HOST IS TOLD SO. "Kicked" and "removed, but we could not keep them
  -- out" are different facts, and collapsing them would let the app promise
  -- something it did not do.
  SELECT op_kick_player(rid, hostP, guestP, true) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('kicking somebody with no identity says so', verdict, 'removed_no_ban');

  -- ALREADY GONE IS ITS OWN ANSWER, not a refusal.
  SELECT op_kick_player(rid, hostP, bobP, true) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('removing somebody twice is not an error', verdict, 'already gone');
END $$;


-- ============================================
-- 071 — A FAVOURITE ANSWER
--
-- The rules that decide whether this mechanic works, rather than whether it is
-- installed. The two that matter most are the ones nobody would think to write:
-- a SECOND GAME IN THE SAME ROOM must accept a clap on a round number the first
-- game already used, and the DENOMINATOR must be counted per round or a player
-- who joined late is measured against rounds they were never in.
-- ============================================

DO $$
DECLARE
  rid uuid; hostP uuid; bobP uuid; carolP uuid; lateP uuid; ghostP uuid;
  hostU uuid; bobU uuid; carolU uuid; lateU uuid;
  qid uuid;
  aHost uuid; aBob uuid; aCarol uuid; aLate uuid; aBlank uuid; aLocked uuid;
  verdict text; n int; got int;
BEGIN
  INSERT INTO questions (question, correct_answer)
    VALUES ('What is a centaur?', 'half horse half man') RETURNING id INTO qid;

  INSERT INTO rooms (code, status, game_phase, current_question,
                     countdown_started_at, question_ids)
    VALUES ('CLP1', 'playing', 'reveal', 1, now(), ARRAY[qid, qid, qid])
    RETURNING id INTO rid;

  hostU := gen_random_uuid(); bobU := gen_random_uuid();
  carolU := gen_random_uuid(); lateU := gen_random_uuid();

  INSERT INTO players (room_id, display_name, is_host, user_id)
    VALUES (rid, 'Alice', true, hostU) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name, user_id)
    VALUES (rid, 'Bob', bobU) RETURNING id INTO bobP;
  INSERT INTO players (room_id, display_name, user_id)
    VALUES (rid, 'Carol', carolU) RETURNING id INTO carolP;
  -- Joins at round 1, so rounds 0 and 1 are not theirs.
  INSERT INTO players (room_id, display_name, user_id)
    VALUES (rid, 'Latecomer', lateU) RETURNING id INTO lateP;
  -- A guest whose anonymous sign-in never landed: a seat, no durable id.
  INSERT INTO players (room_id, display_name, user_id)
    VALUES (rid, 'Ghost', NULL) RETURNING id INTO ghostP;

  -- ROUND 0 — four seated (host, bob, carol, ghost), the latecomer absent.
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, hostP, 0, qid, 'a horse with ideas', 1) RETURNING id INTO aHost;
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, bobP, 0, qid, 'a very confused horse', 2) RETURNING id INTO aBob;
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, carolP, 0, qid, 'half man half horse', 3) RETURNING id INTO aCarol;
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, ghostP, 0, qid, '', 4) RETURNING id INTO aBlank;

  -- A CLAP LANDS.
  SELECT op_clap_answer(rid, hostP, 0, aBob) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a player can clap somebody else''s answer', verdict, 'clapped');

  -- NOT YOUR OWN. The award is about an answer you liked, and clapping yourself
  -- is the one thing that makes a popularity count meaningless on its own.
  SELECT op_clap_answer(rid, bobP, 0, aBob) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('nobody can clap their own answer', verdict, 'not_your_own');

  -- NOTHING TO CLAP. A blank is a round somebody missed.
  SELECT op_clap_answer(rid, hostP, 0, aBlank) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a blank answer cannot be clapped', verdict, 'nothing_to_clap');

  -- AND THE PLACEHOLDER IS NOT AN ANSWER AT ALL. __WAGER_LOCKED__ must never
  -- reach a player in any form, a clappable control included.
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, bobP, 2, qid, '__WAGER_LOCKED__', 20) RETURNING id INTO aLocked;
  SELECT op_clap_answer(rid, hostP, 2, aLocked) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a locked wager placeholder cannot be clapped', verdict, 'nothing_to_clap');

  -- A STRANGER CANNOT CLAP. Every browser carries the publishable key because
  -- guests play, so without this anybody could stuff a room they were never in
  -- — the same guard op_rate_host needs and for the same reason.
  SELECT op_clap_answer(rid, gen_random_uuid(), 0, aBob) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('somebody not in the room cannot clap', verdict, 'not_in_room');

  -- ONE PER ROUND, AND TAPPING ANOTHER MOVES IT.
  SELECT op_clap_answer(rid, hostP, 0, aCarol) INTO verdict;
  SELECT count(*) INTO n FROM answer_claps
   WHERE room_id = rid AND question_number = 0 AND voter_player_id = hostP;
  INSERT INTO result (check_name, got, want) VALUES
    ('clapping a second answer moves the clap', verdict, 'moved'),
    ('and leaves exactly one clap for that round', n::text, '1');
  SELECT count(*) INTO n FROM answer_claps
   WHERE room_id = rid AND answer_id = aCarol;
  INSERT INTO result (check_name, got, want) VALUES
    ('the clap is on the answer just tapped', n::text, '1');

  -- TAPPING THE SAME ONE AGAIN TAKES IT BACK.
  SELECT op_clap_answer(rid, hostP, 0, aCarol) INTO verdict;
  SELECT count(*) INTO n FROM answer_claps
   WHERE room_id = rid AND question_number = 0 AND voter_player_id = hostP;
  INSERT INTO result (check_name, got, want) VALUES
    ('tapping the same answer again withdraws it', verdict, 'withdrawn'),
    ('and the round is left with no clap from them', n::text, '0');

  -- Put a real spread of claps on round 0: Bob's answer takes two.
  PERFORM op_clap_answer(rid, hostP, 0, aBob);
  PERFORM op_clap_answer(rid, carolP, 0, aBob);
  PERFORM op_clap_answer(rid, bobP, 0, aCarol);

  -- ROUND 1 — five seated, the latecomer now has a row.
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, hostP, 1, qid, 'x', 5);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, bobP, 1, qid, 'y', 6);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, carolP, 1, qid, 'z', 7);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, ghostP, 1, qid, 'w', 8);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, lateP, 1, qid, 'late but keen', 9) RETURNING id INTO aLate;

  PERFORM op_clap_answer(rid, hostP, 1, aLate);

  -- THE ROLLUP.
  SELECT op_record_claps(rid) INTO n;
  INSERT INTO result (check_name, got, want) VALUES
    ('the end of game records one row per player with an identity', n::text, '4');

  SELECT claps_received INTO got FROM clap_history WHERE user_id = bobU AND room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('Bob collected both claps on his answer', got::text, '2');

  -- THE DENOMINATOR IS PER ROUND, AND THIS IS THE RULE THAT PROVES IT.
  -- Bob sat in round 0 (4 seated -> 3 others) and round 1 (5 seated -> 4
  -- others) = 7. Counted per GAME instead, he would be measured against every
  -- round at the final room size, which is 8 — so a per-game count cannot pass
  -- this and a per-round one cannot fail it.
  SELECT claps_available INTO got FROM clap_history WHERE user_id = bobU AND room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('claps available counts the people actually there each round', got::text, '7');

  -- A LATECOMER IS MEASURED ONLY ON THE ROUNDS THEY PLAYED. Round 1 only, with
  -- five seated, so four others. Nothing about rounds they never saw.
  SELECT claps_available INTO got FROM clap_history WHERE user_id = lateU AND room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('somebody who joined late is not measured against rounds they missed', got::text, '4');
  SELECT claps_received INTO got FROM clap_history WHERE user_id = lateU AND room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('and they keep the clap they did get', got::text, '1');

  -- A PLAYER WITH NO DURABLE ID IS SKIPPED RATHER THAN LOST NOISILY.
  SELECT count(*) INTO n FROM clap_history
   WHERE room_id = rid AND user_id IS NULL;
  INSERT INTO result (check_name, got, want) VALUES
    ('a seat with no identity writes no lifetime row', n::text, '0');

  -- IDEMPOTENT, WHICH IS WHAT LETS EVERY DEVICE CALL IT. Host-gating this would
  -- mean a host whose phone died took the room's claps with them; a per-device
  -- call that was not idempotent would multiply every total by the room size.
  SELECT op_record_claps(rid) INTO n;
  INSERT INTO result (check_name, got, want) VALUES
    ('calling it again from another phone writes nothing', n::text, '0');
  SELECT claps_received INTO got FROM clap_history WHERE user_id = bobU AND room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('and Bob''s total is not doubled', got::text, '2');

  -- PLAY AGAIN. A room survives it and round numbers start over, so this is the
  -- collision the game key exists to prevent. Without it the clap below is
  -- refused by the unique constraint and the second game silently collects
  -- nothing — the shape migration 066 had to unpick for answers.
  UPDATE rooms SET countdown_started_at = now() + interval '1 hour' WHERE id = rid;
  DELETE FROM answers WHERE room_id = rid;
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, bobP, 0, qid, 'a second game answer', 1) RETURNING id INTO aBob;
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, carolP, 0, qid, 'and another', 2) RETURNING id INTO aCarol;
  SELECT op_clap_answer(rid, hostP, 0, aBob) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('a new game in the same room accepts a clap on round 0 again', verdict, 'clapped');

  -- And the first game's claps are still there, unharmed, because nothing had
  -- to be cleared to make that work.
  SELECT count(*) INTO n FROM answer_claps WHERE room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('the first game''s claps survive the second starting', n::text, '5');

  -- THE SECOND GAME GETS ITS OWN LIFETIME ROW rather than being folded into the
  -- first, so an evening of Play Again accumulates instead of overwriting.
  SELECT op_record_claps(rid) INTO n;
  INSERT INTO result (check_name, got, want) VALUES
    ('a second game records its own rows', n::text, '2');

  -- ...and ONLY for people who actually played it. The host clapped in game two
  -- but answered nothing, so they could receive nothing and are not in it. A
  -- row of 0 out of 0 would drag their lifetime rate toward nothing for a game
  -- they sat out.
  SELECT count(*) INTO n FROM clap_history
   WHERE user_id = hostU AND room_id = rid AND game_key = (
     SELECT countdown_started_at::text FROM rooms WHERE id = rid);
  INSERT INTO result (check_name, got, want) VALUES
    ('somebody who answered nothing that game gets no row', n::text, '0');
  SELECT count(*) INTO n FROM clap_history WHERE user_id = bobU AND room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('so Bob now has two games of clap history in one room', n::text, '2');
END $$;


-- ============================================
-- 071 — A BOT IS NOT A CLAP AVAILABLE
--
-- Its own block because it needs its own room: a solo practice game, which is
-- the shape a bot exists for and the one that breaks a naive denominator. The
-- bot holds an answer row in every round exactly as a person does, so counting
-- SEATS would hand the human one clap available per round from something that
-- has no screen and can never tap anything — and every practice game would then
-- drag their lifetime rate towards zero for ever.
--
-- Two rounds, so a per-round count and a per-game one cannot coincide at 1.
-- ============================================

DO $$
DECLARE
  rid uuid; humanP uuid; botP uuid; humanU uuid; friendP uuid; friendU uuid;
  qid uuid; aHuman uuid; n int; got int;
BEGIN
  INSERT INTO questions (question, correct_answer, categories)
    VALUES ('Clap bot q', 'yes', ARRAY['logic']) RETURNING id INTO qid;
  INSERT INTO rooms (code, status, game_phase, current_question, question_ids,
                     countdown_started_at)
    VALUES ('CLB1', 'playing', 'reveal', 1, ARRAY[qid, qid], now()) RETURNING id INTO rid;

  humanU := gen_random_uuid();
  INSERT INTO auth.users (id) VALUES (humanU);
  INSERT INTO players (room_id, display_name, is_host, user_id)
    VALUES (rid, 'Solo', true, humanU) RETURNING id INTO humanP;
  INSERT INTO players (room_id, display_name, is_bot)
    VALUES (rid, 'Practice Bot', true) RETURNING id INTO botP;

  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, humanP, 0, qid, 'mine', 1) RETURNING id INTO aHuman;
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, botP, 0, qid, 'beep', 2);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, humanP, 1, qid, 'mine again', 3);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, botP, 1, qid, 'boop', 4);

  PERFORM op_record_claps(rid);

  -- COUNTED BY SEATS THIS IS 2 (one bot beside them in each of two rounds).
  -- Counted by people who could actually clap, it is 0.
  SELECT claps_available INTO got FROM clap_history WHERE user_id = humanU AND room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('a bot is not a clap available', got::text, '0');

  -- AND THE ROW IS STILL WRITTEN. Dropping it instead would be a different bug
  -- with the same symptom — a practice game leaving no record at all — and a
  -- check on the number alone would pass on that.
  SELECT count(*) INTO n FROM clap_history WHERE user_id = humanU AND room_id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('and a solo practice game still records a row, at zero', n::text, '1');

  -- A REAL PERSON IN THE SAME ROOM STILL COUNTS, which is what says the rule is
  -- about bots rather than a denominator quietly switched off. A second game in
  -- this room: one round, one human beside them, so exactly one clap available.
  friendU := gen_random_uuid();
  INSERT INTO auth.users (id) VALUES (friendU);
  INSERT INTO players (room_id, display_name, user_id)
    VALUES (rid, 'Friend', friendU) RETURNING id INTO friendP;

  UPDATE rooms SET countdown_started_at = now() + interval '1 hour' WHERE id = rid;
  DELETE FROM answers WHERE room_id = rid;
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, humanP, 0, qid, 'mine', 1);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, friendP, 0, qid, 'theirs', 2);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, wager)
    VALUES (rid, botP, 0, qid, 'beep', 3);

  PERFORM op_record_claps(rid);

  SELECT claps_available INTO got FROM clap_history
   WHERE user_id = humanU AND room_id = rid
     AND game_key = (SELECT countdown_started_at::text FROM rooms WHERE id = rid);
  INSERT INTO result (check_name, got, want) VALUES
    ('a person in the room is a clap available, bot beside them or not', got::text, '1');

  -- THE BOT'S OWN DENOMINATOR IS NOT ONE TOO HIGH EITHER. It has no user_id so
  -- it writes no row, and asserting that here is what stops the CASE that
  -- subtracts self being quietly wrong the day a bot gains one.
  SELECT count(*) INTO n FROM clap_history WHERE room_id = rid
     AND game_key = (SELECT countdown_started_at::text FROM rooms WHERE id = rid);
  INSERT INTO result (check_name, got, want) VALUES
    ('the bot itself writes no lifetime row', n::text, '2');
END $$;



-- ============================================
-- 072 — A BOT KEEPS ITS OWN RECORD
--
-- The rule that matters most is not that the bot is recorded. It is that
-- RECORDING IT DOES NOT DESTROY THE HUMANS' ROUND. question_history.user_id is
-- a foreign key to auth.users, so a bot written there raises 23503 and rolls
-- back the single statement that records everybody — every round, for every
-- player, reaching nothing but a log.
-- ============================================

DO $$
DECLARE
  rid uuid; hostP uuid; botP uuid; bot2P uuid; hostU uuid;
  q1 uuid; q2 uuid; rid2 uuid; hostP2 uuid; botP2 uuid;
  n int; got int; verdict text;
BEGIN
  INSERT INTO questions (question, correct_answer, categories)
    VALUES ('Bot q one', 'yes', ARRAY['science','logic']) RETURNING id INTO q1;
  INSERT INTO questions (question, correct_answer, categories)
    VALUES ('Bot q two', 'yes', ARRAY['science']) RETURNING id INTO q2;

  INSERT INTO rooms (code, status, game_phase, current_question, question_ids)
    VALUES ('BOT1', 'playing', 'reveal', 0, ARRAY[q1, q2]) RETURNING id INTO rid;

  hostU := gen_random_uuid();
  INSERT INTO auth.users (id) VALUES (hostU);
  INSERT INTO players (room_id, display_name, is_host, user_id)
    VALUES (rid, 'Alice', true, hostU) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name, is_bot)
    VALUES (rid, 'Practice Bot', true) RETURNING id INTO botP;
  INSERT INTO players (room_id, display_name, is_bot)
    VALUES (rid, 'Second Bot', true) RETURNING id INTO bot2P;

  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, is_correct, wager)
    VALUES (rid, hostP, 0, q1, 'yes', true, 1);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, is_correct, wager)
    VALUES (rid, botP, 0, q1, 'no', false, 2);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, is_correct, wager)
    VALUES (rid, bot2P, 0, q1, 'yes', true, 3);

  SELECT record_round_history(rid, q1) INTO n;

  -- THE ONE THAT MATTERS. A bot in the room must not cost the human their round.
  SELECT count(*) INTO got FROM question_history WHERE user_id = hostU AND question_id = q1;
  INSERT INTO result (check_name, got, want) VALUES
    ('a bot in the room does not stop a human''s round being recorded', got::text, '1');
  INSERT INTO result (check_name, got, want) VALUES
    ('and the count returned still counts people, not bots', n::text, '1');

  -- ...AND NO BOT REACHED question_history, which is what would raise 23503.
  SELECT count(*) INTO got FROM question_history WHERE question_id = q1;
  INSERT INTO result (check_name, got, want) VALUES
    ('only the human is in question_history', got::text, '1');

  -- THE BOT IS RECORDED, in its own table.
  SELECT count(*) INTO got FROM bot_history WHERE bot_key = 'Practice Bot';
  INSERT INTO result (check_name, got, want) VALUES
    ('the bot''s round is recorded', got::text, '1');
  SELECT last_correct::text INTO verdict FROM bot_history
   WHERE bot_key = 'Practice Bot' AND question_id = q1;
  INSERT INTO result (check_name, got, want) VALUES
    ('with the verdict it actually got', verdict, 'false');

  -- TWO BOTS KEEP SEPARATE RECORDS, which is what makes the key the name.
  SELECT last_correct::text INTO verdict FROM bot_history
   WHERE bot_key = 'Second Bot' AND question_id = q1;
  INSERT INTO result (check_name, got, want) VALUES
    ('a second bot keeps its own record', verdict, 'true');

  -- EXACTLY ONCE. A host and a deputy can both advance; the marker is shared
  -- with the human path, so the bot inherits exactly-once rather than needing
  -- its own guard.
  SELECT record_round_history(rid, q1) INTO n;
  SELECT times_seen INTO got FROM bot_history
   WHERE bot_key = 'Practice Bot' AND question_id = q1;
  INSERT INTO result (check_name, got, want) VALUES
    ('a second phone advancing does not count the bot twice', got::text, '1');

  -- ACROSS ROOMS. "Recorded" has to mean the bot's play accumulates, or its
  -- chart resets every game and the whole exercise is pointless.
  INSERT INTO rooms (code, status, game_phase, current_question, question_ids)
    VALUES ('BOT2', 'playing', 'reveal', 0, ARRAY[q1, q2]) RETURNING id INTO rid2;
  INSERT INTO players (room_id, display_name, is_host, user_id)
    VALUES (rid2, 'Alice', true, hostU) RETURNING id INTO hostP2;
  INSERT INTO players (room_id, display_name, is_bot)
    VALUES (rid2, 'Practice Bot', true) RETURNING id INTO botP2;
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, is_correct, wager)
    VALUES (rid2, botP2, 0, q1, 'yes', true, 1);
  PERFORM record_round_history(rid2, q1);

  SELECT times_seen INTO got FROM bot_history
   WHERE bot_key = 'Practice Bot' AND question_id = q1;
  INSERT INTO result (check_name, got, want) VALUES
    ('the same bot in another room adds to the same record', got::text, '2');

  -- THE MOST RECENT VERDICT WINS, exactly as it does for a human since 040 —
  -- so the bot's chart and a player's mean the same thing rather than two
  -- numbers that merely look alike.
  SELECT last_correct::text INTO verdict FROM bot_history
   WHERE bot_key = 'Practice Bot' AND question_id = q1;
  INSERT INTO result (check_name, got, want) VALUES
    ('getting it right this time replaces the earlier miss', verdict, 'true');
  SELECT times_correct INTO got FROM bot_history
   WHERE bot_key = 'Practice Bot' AND question_id = q1;
  INSERT INTO result (check_name, got, want) VALUES
    ('while the attempt counters still add up', got::text, '1');

  -- THE CHART. One row per category the question is filed under, so a question
  -- in two categories is evidence about both — correct for a per-topic number.
  SELECT questions_met INTO got FROM bot_proficiency
   WHERE bot_key = 'Practice Bot' AND category = 'science';
  INSERT INTO result (check_name, got, want) VALUES
    ('the bot''s chart counts a question it met', got::text, '1');
  SELECT questions_mastered INTO got FROM bot_proficiency
   WHERE bot_key = 'Practice Bot' AND category = 'logic';
  INSERT INTO result (check_name, got, want) VALUES
    ('and counts it under every category it is filed in', got::text, '1');

  -- A BOT CARRYING A USER ID IS STILL KEPT OUT OF question_history.
  --
  -- This is the case the is_bot guard actually defends, and without it the rule
  -- below does not merely fail — the whole statement raises 23503 and NOBODY's
  -- round is recorded. Giving a bot a user id is the obvious way to make it
  -- "recorded" and is exactly the wrong one; the seat below is what a future
  -- session reaching for that would create.
  UPDATE players SET user_id = gen_random_uuid() WHERE id = botP;
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, is_correct, wager)
    VALUES (rid, botP, 1, q2, 'no', false, 4);
  INSERT INTO answers (room_id, player_id, question_number, question_id, submitted_answer, is_correct, wager)
    VALUES (rid, hostP, 1, q2, 'yes', true, 5);
  -- Caught rather than left to abort, so the break test REPORTS instead of
  -- crashing psql. Without the guard this raises 23503 and the whole statement
  -- rolls back — which is precisely the failure, so it is worth reading as a
  -- sentence rather than as an exit code.
  BEGIN
    SELECT record_round_history(rid, q2) INTO n;
  EXCEPTION WHEN foreign_key_violation THEN
    n := -1;
  END;
  INSERT INTO result (check_name, got, want) VALUES
    ('a bot with a user id does not take everyone''s round down with it', n::text, '1');
  SELECT count(*) INTO got FROM bot_history WHERE bot_key = 'Practice Bot' AND question_id = q2;
  INSERT INTO result (check_name, got, want) VALUES
    ('and it is still recorded in its own table', got::text, '1');

  -- A BOT'S ANSWER IS STILL NOT EVIDENCE ABOUT A QUESTION, and the owner drew
  -- that line themselves: the reveal says "18% get this right", and a flat coin
  -- flip drags every question it touches toward 50% for real players.
  --
  -- NOT ASSERTED HERE, deliberately. `question_stats` is not in the scratch
  -- schema and this function never touches it, so a check would be asserting
  -- that a table nobody writes to stayed empty — true whatever the code does,
  -- which is the kind of check this project deletes. The guard that matters is
  -- client-side, in recordCurrentQuestionOutcomes, and scenario-bots fails by
  -- name when it is removed.
END $$;



-- ============================================
-- MIGRATION 073 — THE FINAL QUESTION IN ONE TRIP
--
-- One call writes the swapped question list and moves the room to the final
-- question. Both halves are pinned: the move happens AND a refused caller
-- changes nothing — including the list, which is written first and must be
-- rolled back when op_set_phase declines.
-- ============================================

DO $$
DECLARE
  rid uuid;
  otherRoom uuid;
  hostP uuid; aliceP uuid; botP uuid; strangerP uuid;
  oldList uuid[] := ARRAY[gen_random_uuid(), gen_random_uuid(), gen_random_uuid()];
  newList uuid[];
  verdict text; ph text; qn int; ids uuid[]; stamp timestamptz;
BEGIN
  newList := ARRAY[oldList[1], oldList[2], gen_random_uuid()];
  INSERT INTO rooms (code, host_name, game_phase, current_question, question_ids, question_started_at)
    VALUES ('073900', 'Hosty', 'final_wager', 2, oldList, now() - interval '30 seconds')
    RETURNING id INTO rid;
  INSERT INTO players (room_id, display_name, is_host, last_seen_at)
    VALUES (rid, 'Hosty', true, now()) RETURNING id INTO hostP;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (rid, 'Alice', now()) RETURNING id INTO aliceP;
  INSERT INTO players (room_id, display_name, is_bot, last_seen_at)
    VALUES (rid, 'Practice Bot', true, now()) RETURNING id INTO botP;
  INSERT INTO rooms (code, host_name) VALUES ('073901', 'Elsewhere') RETURNING id INTO otherRoom;
  INSERT INTO players (room_id, display_name, last_seen_at)
    VALUES (otherRoom, 'Stranger', now()) RETURNING id INTO strangerP;

  -- AN ORDINARY PLAYER, A STRANGER AND A BOT ARE ALL REFUSED, and the list is
  -- untouched by any of them.
  SELECT op_reveal_final_question(rid, aliceP, 2, newList) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('073: an ordinary player cannot reveal the final question', verdict, 'not allowed');
  SELECT op_reveal_final_question(rid, strangerP, 2, newList) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('073: a stranger cannot reveal the final question', verdict, 'not allowed');
  SELECT op_reveal_final_question(rid, botP, 2, newList) INTO verdict;
  INSERT INTO result (check_name, got, want) VALUES
    ('073: a bot cannot reveal the final question', verdict, 'not allowed');
  SELECT question_ids, game_phase INTO ids, ph FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('073: a refused reveal leaves the question list alone', (ids = oldList)::text, 'true'),
    ('073: and the room is still on the final wager', ph, 'final_wager');

  -- A REVEAL THAT op_set_phase DECLINES PUTS THE LIST BACK. The host may
  -- advance, so op_may_advance passes and the list IS written — then a skipped
  -- round is refused, and the sub-transaction must take the list with it.
  SELECT op_reveal_final_question(rid, hostP, 7, newList) INTO verdict;
  SELECT question_ids, game_phase INTO ids, ph FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('073: a reveal that skips a round is refused', verdict, 'skips a round'),
    ('073: and the list it wrote first is rolled back', (ids = oldList)::text, 'true'),
    ('073: and the room did not move', ph, 'final_wager');

  -- THE HOST CAN, in one call: list, phase, round number and a cleared clock.
  SELECT op_reveal_final_question(rid, hostP, 3, newList) INTO verdict;
  SELECT question_ids, game_phase, current_question, question_started_at
    INTO ids, ph, qn, stamp FROM rooms WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('073: the host reveals the final question in one call', verdict, 'ok'),
    ('073: the room asks the swapped question', (ids = newList)::text, 'true'),
    ('073: the room is on the final question', ph, 'final_question'),
    ('073: at the final round number', qn::text, '3'),
    ('073: with the last round''s clock cleared', coalesce(stamp::text, 'null'), 'null');
END $$;


-- 078: topic sizes count what the game can ASK, per category a question carries.
DO $$
DECLARE body bigint; elem bigint;
BEGIN
  INSERT INTO questions (question, correct_answer, categories, subcategory, format) VALUES
    ('t78 a', 'x', ARRAY['science'], 'human-body', 'open'),
    ('t78 b', 'x', ARRAY['science','nature'], 'human-body', 'open'),
    ('t78 c', 'x', ARRAY['science'], 'human-body', 'multiple-choice'),
    ('t78 d', 'x', ARRAY['science'], 'elements', 'open');
  SELECT n INTO body FROM get_topic_sizes() WHERE category = 'science' AND subcategory = 'human-body';
  SELECT n INTO elem FROM get_topic_sizes() WHERE category = 'nature' AND subcategory = 'human-body';
  INSERT INTO result (check_name, got, want) VALUES
    ('078: a topic counts only questions the game can ask', body::text, '2'),
    ('078: a question in two categories counts in both', elem::text, '1');
  DELETE FROM questions WHERE question LIKE 't78 %';
END $$;


-- 081: what somebody typed is kept as a draft, and the fill uses it.
DO $$
DECLARE
  rid uuid := gen_random_uuid();
  alice uuid := gen_random_uuid();
  bob uuid := gen_random_uuid();
  carol uuid := gen_random_uuid();
  q uuid[] := ARRAY[]::uuid[];
  qid uuid;
  verdict text;
  row answers;
  n int;
BEGIN
  FOR i IN 1..4 LOOP
    qid := gen_random_uuid();
    INSERT INTO questions (id, question, correct_answer, acceptable_answers, format)
    VALUES (qid, 't81 Q' || i, CASE i WHEN 1 THEN 'Napoleon' WHEN 2 THEN 'Tokyo'
                                     WHEN 3 THEN '1969' ELSE 'Paris' END,
            ARRAY[]::text[], 'open');
    q := q || qid;
  END LOOP;
  INSERT INTO rooms (id, code, question_ids, current_question, questions_per_game,
                     question_timer, question_started_at, game_phase)
  VALUES (rid, lpad((random() * 999999)::int::text, 6, '0'), q, 0, 3, 30, now(), 'question');
  INSERT INTO players (id, room_id, display_name, is_host, joined_at)
  VALUES (alice, rid, 'Alice', true,  now() - interval '3 min'),
         (bob,   rid, 'Bob',   false, now() - interval '2 min'),
         (carol, rid, 'Carol', false, now() - interval '1 min');

  -- Bob typed the right answer and picked 3; it never got submitted.
  verdict := op_save_draft(rid, bob, 0, 'napolean', 3);
  INSERT INTO result (check_name, got, want) VALUES ('081: a draft is saved', verdict, 'saved');
  -- Alice submitted for real AND has an older draft; the real answer must stand.
  PERFORM op_save_draft(rid, alice, 0, 'Wellington', 2);
  PERFORM op_submit_answer(rid, alice, 0, 'Napoleon', 1);

  n := op_fill_blank_answers(rid, 0);
  SELECT * INTO row FROM answers WHERE room_id = rid AND player_id = bob AND question_number = 0;
  INSERT INTO result (check_name, got, want) VALUES
    ('081: an unsubmitted draft becomes the answer', row.submitted_answer, 'napolean'),
    ('081: and is judged like a submitted one', row.is_correct::text, 'true'),
    ('081: with the bet the screen had picked', row.wager::text, '3'),
    ('081: and earns it', row.score_earned::text, '3');
  SELECT * INTO row FROM answers WHERE room_id = rid AND player_id = alice AND question_number = 0;
  INSERT INTO result (check_name, got, want) VALUES
    ('081: a real answer still beats a draft', row.submitted_answer, 'Napoleon');
  SELECT * INTO row FROM answers WHERE room_id = rid AND player_id = carol AND question_number = 0;
  INSERT INTO result (check_name, got, want) VALUES
    ('081: no draft is still a blank', row.submitted_answer || '/' || row.score_earned::text, '/0');

  -- A draft whose bet is already spent takes the lowest one left (046's rule).
  UPDATE rooms SET current_question = 1, question_started_at = now() WHERE id = rid;
  PERFORM op_save_draft(rid, bob, 1, 'Osaka', 3);
  n := op_fill_blank_answers(rid, 1);
  SELECT * INTO row FROM answers WHERE room_id = rid AND player_id = bob AND question_number = 1;
  INSERT INTO result (check_name, got, want) VALUES
    ('081: a spent bet is not spent twice', row.wager::text, '1'),
    ('081: a wrong draft scores nothing on a regular round', row.score_earned::text, '0');

  -- A draft from the LAST round cannot answer this one.
  UPDATE rooms SET current_question = 2, question_started_at = now() WHERE id = rid;
  verdict := op_save_draft(rid, bob, 1, 'late', 2);
  INSERT INTO result (check_name, got, want) VALUES
    ('081: a draft for a round that is not on is refused', verdict, 'not the current question');
  -- Nor once the clock has run out.
  UPDATE rooms SET question_started_at = now() - interval '5 min' WHERE id = rid;
  verdict := op_save_draft(rid, bob, 2, '1969', 2);
  INSERT INTO result (check_name, got, want) VALUES
    ('081: a draft after the deadline is refused', verdict, 'time is up');

  -- The final round uses the LOCKED bet, and a wrong draft loses it.
  UPDATE rooms SET current_question = 3, question_started_at = now(), game_phase = 'final_question'
   WHERE id = rid;
  INSERT INTO answers (room_id, player_id, question_number, submitted_answer, wager)
  VALUES (rid, bob, 3, '__WAGER_LOCKED__', 20), (rid, carol, 3, '__WAGER_LOCKED__', 10);
  PERFORM op_save_draft(rid, bob, 3, 'Lyon', 0);
  PERFORM op_save_draft(rid, carol, 3, 'paris', 0);
  n := op_fill_blank_answers(rid, 3);
  SELECT * INTO row FROM answers WHERE room_id = rid AND player_id = bob AND question_number = 3;
  INSERT INTO result (check_name, got, want) VALUES
    ('081: a final draft keeps the locked bet', row.wager::text, '20'),
    ('081: and a wrong one loses it', row.score_earned::text, '-20');
  SELECT * INTO row FROM answers WHERE room_id = rid AND player_id = carol AND question_number = 3;
  INSERT INTO result (check_name, got, want) VALUES
    ('081: a right final draft wins the locked bet', row.score_earned::text, '10');

  -- Nobody reads drafts directly.
  INSERT INTO result (check_name, got, want) VALUES
    ('081: drafts are not readable by players',
     has_table_privilege('anon', 'answer_drafts', 'SELECT')::text, 'false');

  DELETE FROM questions WHERE question LIKE 't81 %';
END $$;


-- ---------------------------------------------------------------------------
-- 082 — Draft and Random: a seat holds one move, a room holds the spin's pick.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  rid uuid := gen_random_uuid();
  pid uuid := gen_random_uuid();
  verdict text;
BEGIN
  INSERT INTO rooms (id, code, status, created_at) VALUES (rid, 'DRFT', 'lobby', now());
  INSERT INTO players (id, room_id, display_name) VALUES (pid, rid, 't82 mover');

  UPDATE players SET draft_move = 'want:science' WHERE id = pid;
  INSERT INTO result (check_name, got, want) VALUES
    ('082: a want is stored on the seat', (SELECT draft_move FROM players WHERE id = pid), 'want:science');

  UPDATE players SET draft_move = 'ban:arts-literature' WHERE id = pid;
  INSERT INTO result (check_name, got, want) VALUES
    ('082: a ban replaces it (one move each)', (SELECT draft_move FROM players WHERE id = pid), 'ban:arts-literature');

  BEGIN
    UPDATE players SET draft_move = 'steal:science' WHERE id = pid;
    verdict := 'stored';
  EXCEPTION WHEN check_violation THEN verdict := 'refused';
  END;
  INSERT INTO result (check_name, got, want) VALUES
    ('082: a move that is neither want nor ban is refused', verdict, 'refused');

  BEGIN
    UPDATE players SET draft_move = 'want:<script>' WHERE id = pid;
    verdict := 'stored';
  EXCEPTION WHEN check_violation THEN verdict := 'refused';
  END;
  INSERT INTO result (check_name, got, want) VALUES
    ('082: a move cannot carry markup', verdict, 'refused');

  UPDATE players SET draft_move = NULL WHERE id = pid;
  INSERT INTO result (check_name, got, want) VALUES
    ('082: a move can be cleared', COALESCE((SELECT draft_move FROM players WHERE id = pid), 'none'), 'none'),
    ('082: a client may write its move',
     has_column_privilege('anon', 'players', 'draft_move', 'UPDATE')::text, 'true'),
    ('082: and still may not write the host flag',
     has_column_privilege('anon', 'players', 'is_host', 'UPDATE')::text, 'false');

  -- The spin's result lives on the room.
  UPDATE rooms SET draft_pick = 'world-geography' WHERE id = rid;
  INSERT INTO result (check_name, got, want) VALUES
    ('082: the spin''s pick is stored on the room', (SELECT draft_pick FROM rooms WHERE id = rid), 'world-geography');
  BEGIN
    UPDATE rooms SET draft_pick = 'Not A Subject!' WHERE id = rid;
    verdict := 'stored';
  EXCEPTION WHEN check_violation THEN verdict := 'refused';
  END;
  INSERT INTO result (check_name, got, want) VALUES
    ('082: a pick that is not a category key is refused', verdict, 'refused'),
    ('082: a client may write the pick',
     has_column_privilege('anon', 'rooms', 'draft_pick', 'UPDATE')::text, 'true'),
    ('082: and still may not write the phase',
     has_column_privilege('anon', 'rooms', 'game_phase', 'UPDATE')::text, 'false');

  DELETE FROM rooms WHERE id = rid;
END $$;


-- ============================================
-- 083: a resolved flag is archived, not deleted
-- ============================================

DO $$
DECLARE
  adminU uuid := gen_random_uuid();
  plainU uuid := gen_random_uuid();
  qid uuid; other uuid;
  n int; verdict text;
BEGIN
  INSERT INTO auth.users VALUES (adminU), (plainU);
  INSERT INTO profiles (user_id, display_name, is_admin) VALUES
    (adminU, 't83 admin', true), (plainU, 't83 player', false);
  INSERT INTO questions (question, correct_answer, acceptable_answers)
    VALUES ('t83 old wording', 'Old', ARRAY['Olde']) RETURNING id INTO qid;
  INSERT INTO questions (question, correct_answer) VALUES ('t83 untouched', 'X') RETURNING id INTO other;
  INSERT INTO question_feedback (question_id, voter_id, player_name, feedback_type, flag_reason, flag_note) VALUES
    (qid,   'device:a', 'Ann', 'flag', 'too_obscure', NULL),
    (qid,   'device:b', 'Bea', 'flag', 'other', 'nobody knows this'),
    (qid,   'device:c', 'Cat', 'thumbs_up', NULL, NULL),
    (other, 'device:a', 'Ann', 'flag', 'outdated', NULL);
  INSERT INTO result (check_name, got, want) VALUES
    ('083: a player can flag as too obscure or outdated',
     (SELECT count(*)::text FROM question_feedback WHERE flag_reason IN ('too_obscure', 'outdated')), '2');

  BEGIN
    UPDATE question_feedback SET flag_reason = 'nonsense' WHERE question_id = other;
    verdict := 'stored';
  EXCEPTION WHEN check_violation THEN verdict := 'refused';
  END;
  INSERT INTO result (check_name, got, want) VALUES
    ('083: a reason nobody defined is still refused', verdict, 'refused');

  -- Signed in and not an admin: refused, and the flags are still there.
  PERFORM set_config('request.jwt.claim.sub', plainU::text, true);
  SET LOCAL ROLE authenticated;
  n := op_admin_archive_flags(qid, 'fixed');
  RESET ROLE;
  INSERT INTO result (check_name, got, want) VALUES
    ('083: a player who is not an admin is refused', COALESCE(n::text, 'refused'), 'refused'),
    ('083: and the refusal leaves the flags alone',
     (SELECT count(*)::text FROM question_feedback WHERE question_id = qid AND feedback_type = 'flag'), '2');

  PERFORM set_config('request.jwt.claim.sub', adminU::text, true);
  SET LOCAL ROLE authenticated;
  n := op_admin_archive_flags(qid, 'fixed');
  RESET ROLE;
  INSERT INTO result (check_name, got, want) VALUES
    ('083: an admin archives both flags', n::text, '2'),
    ('083: they leave the live queue',
     (SELECT count(*)::text FROM question_feedback WHERE question_id = qid AND feedback_type = 'flag'), '0'),
    ('083: a thumbs-up on the same question is untouched',
     (SELECT count(*)::text FROM question_feedback WHERE question_id = qid AND feedback_type = 'thumbs_up'), '1'),
    ('083: another question''s flag is untouched',
     (SELECT count(*)::text FROM question_feedback WHERE question_id = other AND feedback_type = 'flag'), '1'),
    ('083: the archive keeps the reason, the note and the wording',
     (SELECT string_agg(flag_reason || '/' || COALESCE(flag_note, '-') || '/' || question_text || '/' || correct_answer || '/' || acceptable_answers, ' ; ' ORDER BY flag_reason DESC)
        FROM flag_archive WHERE question_id = qid),
     'too_obscure/-/t83 old wording/Old/{Olde} ; other/nobody knows this/t83 old wording/Old/{Olde}'),
    ('083: and how and when it was resolved',
     (SELECT string_agg(DISTINCT resolution || '/' || (resolved_at IS NOT NULL AND flagged_at IS NOT NULL)::text, ',')
        FROM flag_archive WHERE question_id = qid), 'fixed/true'),
    ('083: the archive never says who flagged it',
     (SELECT count(*)::text FROM information_schema.columns
       WHERE table_name = 'flag_archive' AND column_name IN ('voter_id', 'player_name', 'room_id')), '0');

  -- The same person flags it again after the fix: a new live flag, and the old
  -- one still on record. One row per person per question is why the archive is
  -- its own table.
  INSERT INTO question_feedback (question_id, voter_id, player_name, feedback_type, flag_reason)
    VALUES (qid, 'device:a', 'Ann', 'flag', 'wrong_answer');
  INSERT INTO result (check_name, got, want) VALUES
    ('083: flagging again after a fix is a new live flag',
     (SELECT count(*)::text FROM question_feedback WHERE question_id = qid AND feedback_type = 'flag'), '1'),
    ('083: and the old flags are still on record',
     (SELECT count(*)::text FROM flag_archive WHERE question_id = qid), '2');

  -- Deleting the question must not take its record along.
  DELETE FROM questions WHERE id = qid;
  INSERT INTO result (check_name, got, want) VALUES
    ('083: the record outlives the question',
     (SELECT count(*)::text FROM flag_archive WHERE question_id = qid), '2');

  -- Who can read it: admins only.
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM flag_archive WHERE question_id = qid;
  RESET ROLE;
  INSERT INTO result (check_name, got, want) VALUES ('083: an admin can read the archive', n::text, '2');
  PERFORM set_config('request.jwt.claim.sub', plainU::text, true);
  SET LOCAL ROLE authenticated;
  SELECT count(*) INTO n FROM flag_archive WHERE question_id = qid;
  RESET ROLE;
  INSERT INTO result (check_name, got, want) VALUES
    ('083: a player cannot', n::text, '0'),
    ('083: and nobody may write to it directly',
     (has_table_privilege('authenticated', 'flag_archive', 'INSERT')
      OR has_table_privilege('anon', 'flag_archive', 'INSERT')
      OR has_table_privilege('authenticated', 'flag_archive', 'DELETE'))::text, 'false');
  PERFORM set_config('request.jwt.claim.sub', '', true);
END $$;


SELECT check_name, got, want FROM result ORDER BY ord;
