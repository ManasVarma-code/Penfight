import type { Pool } from 'pg';
import { initialState, type ChallengeMutation, type ChallengeState } from './challenge';

export function challengeTransactions(pool?: Pool): ChallengeMutation {
  let local = initialState();
  return async operation => {
    if (!pool) {
      const copy = structuredClone(local);
      const result = operation(copy);
      local = copy;
      return result;
    }
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query('INSERT INTO pen_fight_ranked.challenge_state VALUES (1, $1) ON CONFLICT DO NOTHING', [initialState()]);
      const row = await db.query<{ data: ChallengeState }>('SELECT data FROM pen_fight_ranked.challenge_state WHERE id = 1 FOR UPDATE');
      const state = row.rows[0].data;
      const result = operation(state);
      await db.query('UPDATE pen_fight_ranked.challenge_state SET data = $1 WHERE id = 1', [state]);
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    } finally { db.release(); }
  };
}
