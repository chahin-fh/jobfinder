-- ============================================
-- Migration 008: close permission holes + fix matching
--
-- Run this in the Supabase SQL Editor AFTER 007. Safe to re-run.
--
-- Fixes
--   1. public_profiles / public_skills were writable (Supabase grants ALL on new
--      views by default, and simple views bypass the table's RLS).
--   2. Users could set is_admin / verified on their own profile.
--   3. Users could write reviews on their own profile, or review a stranger.
--   4. Messages could be sent under someone else's sender_id.
--   5. Matches could be created by hand and confirmed by one side only.
--   6. One side could sign the agreement on behalf of the other.
--   7. try_match() accepted any user id, and a repeat match between the same two
--      people was invisible to the side that was waiting.
-- ============================================

-- 1. Views are read-only, and only for signed-in users.
REVOKE ALL ON public.public_profiles FROM anon, authenticated;
REVOKE ALL ON public.public_skills FROM anon, authenticated;
GRANT SELECT ON public.public_profiles TO authenticated;
GRANT SELECT ON public.public_skills TO authenticated;

-- 2. Trust fields cannot be written by the user themselves.
CREATE OR REPLACE FUNCTION public.guard_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') OR public.is_admin() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.is_admin := false;
    NEW.verified := false;
    NEW.jobs_done := 0;
    NEW.success_rate := 0;
  ELSE
    NEW.is_admin := OLD.is_admin;
    NEW.verified := OLD.verified;
    NEW.jobs_done := OLD.jobs_done;
    NEW.success_rate := OLD.success_rate;
    NEW.response_time := OLD.response_time;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_profile_fields ON profiles;
CREATE TRIGGER guard_profile_fields
  BEFORE INSERT OR UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_fields();

-- jobs_done is derived from confirmed matches.
CREATE OR REPLACE FUNCTION public.sync_jobs_done()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE profiles p
     SET jobs_done = (
       SELECT count(*) FROM matches m
        WHERE m.status = 'confirmed' AND (m.client_id = p.id OR m.freelancer_id = p.id)
     )
   WHERE p.id IN (NEW.client_id, NEW.freelancer_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_match_status_changed ON matches;
CREATE TRIGGER on_match_status_changed
  AFTER UPDATE OF status ON matches
  FOR EACH ROW EXECUTE FUNCTION public.sync_jobs_done();

UPDATE profiles p
   SET jobs_done = (
     SELECT count(*) FROM matches m
      WHERE m.status = 'confirmed' AND (m.client_id = p.id OR m.freelancer_id = p.id)
   );

-- 3. Reviews: the profile owner can read them, never write them.
DROP POLICY IF EXISTS "Users manage own reviews" ON profile_reviews;
DROP POLICY IF EXISTS "Users can view own reviews" ON profile_reviews;
CREATE POLICY "Users can view own reviews"
  ON profile_reviews FOR SELECT
  USING (auth.uid() = profile_id);

DROP POLICY IF EXISTS "Counterparties can leave a review" ON match_reviews;
CREATE POLICY "Counterparties can leave a review"
  ON match_reviews FOR INSERT
  WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM matches m
       WHERE m.id = match_reviews.match_id
         AND m.status = 'confirmed'
         AND (
           (m.client_id = auth.uid() AND m.freelancer_id = match_reviews.subject_id)
           OR (m.freelancer_id = auth.uid() AND m.client_id = match_reviews.subject_id)
         )
    )
  );

-- 4. You can only send messages as yourself.
DROP POLICY IF EXISTS "Users can insert messages in their matches" ON chat_messages;
CREATE POLICY "Users can insert messages in their matches"
  ON chat_messages FOR INSERT
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM matches m
       WHERE m.id = chat_messages.match_id
         AND (m.client_id = auth.uid() OR m.freelancer_id = auth.uid())
    )
  );

-- 5. Matches come only from try_match(); "confirmed" needs an agreed engagement.
DROP POLICY IF EXISTS "Users can insert matches" ON matches;

CREATE OR REPLACE FUNCTION public.guard_match_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  IF NEW.client_id <> OLD.client_id
     OR NEW.freelancer_id <> OLD.freelancer_id
     OR NEW.category_id <> OLD.category_id THEN
    RAISE EXCEPTION 'Match participants cannot be changed';
  END IF;

  IF NEW.status = 'confirmed' AND OLD.status <> 'confirmed' AND NOT EXISTS (
    SELECT 1 FROM engagements e WHERE e.match_id = NEW.id AND e.status = 'agreed'
  ) THEN
    RAISE EXCEPTION 'Both sides must agree to the terms first';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_match_update ON matches;
CREATE TRIGGER guard_match_update
  BEFORE UPDATE ON matches
  FOR EACH ROW EXECUTE FUNCTION public.guard_match_update();

-- 6. Each side can only add its own signature.
CREATE OR REPLACE FUNCTION public.guard_engagement()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_is_client boolean;
  v_old_other timestamptz;
  v_new_other timestamptz;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN
    RETURN NEW;
  END IF;

  SELECT m.client_id = auth.uid() INTO v_is_client FROM matches m WHERE m.id = NEW.match_id;
  v_new_other := CASE WHEN v_is_client THEN NEW.agreed_by_freelancer_at ELSE NEW.agreed_by_client_at END;

  IF TG_OP = 'INSERT' THEN
    IF v_new_other IS NOT NULL OR NEW.status = 'agreed' OR NEW.created_by IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'A new proposal can only carry your own signature';
    END IF;
    RETURN NEW;
  END IF;

  v_old_other := CASE WHEN v_is_client THEN OLD.agreed_by_freelancer_at ELSE OLD.agreed_by_client_at END;

  IF v_new_other IS NOT NULL AND v_new_other IS DISTINCT FROM v_old_other THEN
    RAISE EXCEPTION 'You cannot sign for the other side';
  END IF;

  IF (NEW.scope, NEW.amount, NEW.currency) IS DISTINCT FROM (OLD.scope, OLD.amount, OLD.currency)
     AND (v_new_other IS NOT NULL OR NEW.created_by IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'Changing the terms resets the other signature';
  END IF;

  IF NEW.status = 'agreed'
     AND (NEW.agreed_by_client_at IS NULL OR NEW.agreed_by_freelancer_at IS NULL) THEN
    RAISE EXCEPTION 'Both signatures are required';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_engagement ON engagements;
CREATE TRIGGER guard_engagement
  BEFORE INSERT OR UPDATE ON engagements
  FOR EACH ROW EXECUTE FUNCTION public.guard_engagement();

-- 7. Matching.
CREATE OR REPLACE FUNCTION public.try_match(
  p_user_id uuid,
  p_role text,
  p_category_ids uuid[]
)
RETURNS TABLE (
  match_id uuid,
  counterpart_id uuid,
  counterpart_name text,
  category_id uuid,
  category_name text,
  category_icon text,
  category_description text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_me          queue_entries%ROWTYPE;
  v_entry       queue_entries%ROWTYPE;
  v_match_id    uuid;
  v_category_id uuid;
BEGIN
  IF p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only search for yourself';
  END IF;

  -- One matcher at a time, so two searchers can never skip past each other.
  PERFORM pg_advisory_xact_lock(hashtext('jobfinder.try_match'));

  UPDATE queue_entries
     SET status = 'cancelled'
   WHERE status = 'waiting'
     AND expires_at IS NOT NULL
     AND expires_at < now();

  -- The stored entry is the source of truth for role and categories.
  SELECT * INTO v_me
    FROM queue_entries qe
   WHERE qe.user_id = p_user_id AND qe.status = 'waiting'
   ORDER BY qe.created_at DESC
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- People you have never been matched with come first.
  SELECT qe.* INTO v_entry
    FROM queue_entries qe
   WHERE qe.status = 'waiting'
     AND qe.user_id <> p_user_id
     AND qe.role <> v_me.role
     AND qe.category_ids && v_me.category_ids
   ORDER BY EXISTS (
              SELECT 1 FROM matches m
               WHERE (m.client_id = p_user_id AND m.freelancer_id = qe.user_id)
                  OR (m.freelancer_id = p_user_id AND m.client_id = qe.user_id)
            ),
            qe.created_at
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT c INTO v_category_id
    FROM unnest(v_entry.category_ids) c
   WHERE c = ANY(v_me.category_ids)
   LIMIT 1;

  -- A repeat match reopens the existing thread; created_at moves forward so the
  -- waiting side notices it too.
  INSERT INTO matches (client_id, freelancer_id, category_id)
  VALUES (
    CASE WHEN v_me.role = 'client' THEN p_user_id ELSE v_entry.user_id END,
    CASE WHEN v_me.role = 'freelancer' THEN p_user_id ELSE v_entry.user_id END,
    v_category_id
  )
  ON CONFLICT (client_id, freelancer_id, category_id)
  DO UPDATE SET
    created_at = now(),
    status = CASE WHEN matches.status = 'cancelled' THEN 'chatting' ELSE matches.status END
  RETURNING id INTO v_match_id;

  UPDATE queue_entries
     SET status = 'matched', matched_at = now()
   WHERE id IN (v_entry.id, v_me.id);

  RETURN QUERY
    SELECT v_match_id,
           v_entry.user_id,
           COALESCE(p.name, 'User'),
           v_category_id,
           COALESCE(c.name, 'General'),
           COALESCE(c.icon, '💬'),
           COALESCE(c.description, '')
      FROM profiles p
      LEFT JOIN categories c ON c.id = v_category_id
     WHERE p.id = v_entry.user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.try_match(uuid, text, uuid[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.try_match(uuid, text, uuid[]) TO authenticated;
REVOKE ALL ON FUNCTION public.counterpart_contact(uuid) FROM public, anon;

-- 8. Message notifications open the right conversation.
CREATE OR REPLACE FUNCTION public.notify_on_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_other uuid;
  v_name  text;
BEGIN
  SELECT CASE WHEN m.client_id = NEW.sender_id THEN m.freelancer_id ELSE m.client_id END
    INTO v_other
    FROM matches m
   WHERE m.id = NEW.match_id;

  IF v_other IS NULL OR v_other = NEW.sender_id THEN
    RETURN NEW;
  END IF;

  SELECT name INTO v_name FROM profiles WHERE id = NEW.sender_id;

  INSERT INTO notifications (user_id, kind, title, body, link)
  VALUES (
    v_other,
    'message',
    COALESCE(v_name, 'Someone') || ' sent you a message',
    left(NEW.text, 120),
    '/messages?match=' || NEW.match_id::text
  );

  RETURN NEW;
END;
$$;
