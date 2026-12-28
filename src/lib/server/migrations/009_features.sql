-- ============================================
-- Migration 009: public profiles, invites, briefs, skipping, match alerts,
-- block/report, held payments and admin tools.
--
-- Run this in the Supabase SQL Editor AFTER 008. Safe to re-run.
-- Run it BEFORE deploying the matching app code.
-- ============================================

-- ------------------------------------------------------------
-- 1. Columns
-- ------------------------------------------------------------
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;

ALTER TABLE queue_entries ADD COLUMN IF NOT EXISTS budget NUMERIC(12, 2);
ALTER TABLE queue_entries ADD COLUMN IF NOT EXISTS deadline DATE;
ALTER TABLE queue_entries ADD COLUMN IF NOT EXISTS brief TEXT NOT NULL DEFAULT '';
ALTER TABLE queue_entries ADD COLUMN IF NOT EXISTS notify BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE matches ADD COLUMN IF NOT EXISTS budget NUMERIC(12, 2);
ALTER TABLE matches ADD COLUMN IF NOT EXISTS deadline DATE;
ALTER TABLE matches ADD COLUMN IF NOT EXISTS brief TEXT NOT NULL DEFAULT '';
ALTER TABLE matches ADD COLUMN IF NOT EXISTS freelancer_note TEXT NOT NULL DEFAULT '';
ALTER TABLE matches ADD COLUMN IF NOT EXISTS cancelled_by UUID REFERENCES profiles(id) ON DELETE SET NULL;

-- ------------------------------------------------------------
-- 2. Blocks and reports
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS blocks (
  blocker_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  blocked_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
ALTER TABLE blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own blocks" ON blocks;
CREATE POLICY "Users manage own blocks"
  ON blocks FOR ALL
  USING (auth.uid() = blocker_id)
  WITH CHECK (auth.uid() = blocker_id);

CREATE TABLE IF NOT EXISTS reports (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  reported_id UUID REFERENCES profiles(id) ON DELETE CASCADE NOT NULL,
  match_id    UUID REFERENCES matches(id) ON DELETE SET NULL,
  reason      TEXT NOT NULL CHECK (reason IN ('spam', 'abuse', 'scam', 'other')),
  details     TEXT NOT NULL DEFAULT '' CHECK (char_length(details) <= 1000),
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  CHECK (reporter_id <> reported_id)
);
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can file reports" ON reports;
CREATE POLICY "Users can file reports"
  ON reports FOR INSERT
  WITH CHECK (auth.uid() = reporter_id AND status = 'open');

DROP POLICY IF EXISTS "Reporters and admins can read reports" ON reports;
CREATE POLICY "Reporters and admins can read reports"
  ON reports FOR SELECT
  USING (auth.uid() = reporter_id OR public.is_admin());

DROP POLICY IF EXISTS "Admins can update reports" ON reports;
CREATE POLICY "Admins can update reports"
  ON reports FOR UPDATE
  USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.is_suspended(p_user uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM profiles WHERE id = p_user AND suspended_at IS NOT NULL);
$$;

-- True when either of the two has blocked the other.
CREATE OR REPLACE FUNCTION public.is_blocked(p_a uuid, p_b uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM blocks
     WHERE (blocker_id = p_a AND blocked_id = p_b)
        OR (blocker_id = p_b AND blocked_id = p_a)
  );
$$;

-- Blocking closes any conversation that has not been agreed yet.
CREATE OR REPLACE FUNCTION public.on_block_created()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE matches
     SET status = 'cancelled', cancelled_by = NEW.blocker_id
   WHERE status = 'chatting'
     AND ((client_id = NEW.blocker_id AND freelancer_id = NEW.blocked_id)
       OR (client_id = NEW.blocked_id AND freelancer_id = NEW.blocker_id));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_block_created ON blocks;
CREATE TRIGGER on_block_created
  AFTER INSERT ON blocks
  FOR EACH ROW EXECUTE FUNCTION public.on_block_created();

-- No messages in closed, blocked or suspended conversations.
DROP POLICY IF EXISTS "Users can insert messages in their matches" ON chat_messages;
CREATE POLICY "Users can insert messages in their matches"
  ON chat_messages FOR INSERT
  WITH CHECK (
    sender_id = auth.uid()
    AND NOT public.is_suspended(auth.uid())
    AND EXISTS (
      SELECT 1 FROM matches m
       WHERE m.id = chat_messages.match_id
         AND m.status <> 'cancelled'
         AND (m.client_id = auth.uid() OR m.freelancer_id = auth.uid())
         AND NOT public.is_blocked(m.client_id, m.freelancer_id)
    )
  );

-- ------------------------------------------------------------
-- 3. Payments. Rows are written only by the server with the service-role key;
--    users can read their own.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS payments (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id              UUID REFERENCES matches(id) ON DELETE RESTRICT NOT NULL,
  payer_id              UUID REFERENCES profiles(id) ON DELETE RESTRICT NOT NULL,
  payee_id              UUID REFERENCES profiles(id) ON DELETE RESTRICT NOT NULL,
  amount_cents          BIGINT NOT NULL CHECK (amount_cents > 0),
  fee_cents             BIGINT NOT NULL DEFAULT 0 CHECK (fee_cents >= 0),
  currency              TEXT NOT NULL DEFAULT 'usd',
  status                TEXT NOT NULL DEFAULT 'pending'
                          CHECK (status IN ('pending', 'held', 'releasing', 'released', 'refunding', 'refunded')),
  stripe_session_id     TEXT UNIQUE,
  stripe_payment_intent TEXT,
  stripe_transfer_id    TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One live payment per match.
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_live
  ON payments (match_id) WHERE status <> 'refunded';

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Participants and admins can read payments" ON payments;
CREATE POLICY "Participants and admins can read payments"
  ON payments FOR SELECT
  USING (auth.uid() IN (payer_id, payee_id) OR public.is_admin());

CREATE TABLE IF NOT EXISTS payout_accounts (
  user_id           UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  stripe_account_id TEXT NOT NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE payout_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own payout account" ON payout_accounts;
CREATE POLICY "Users can read own payout account"
  ON payout_accounts FOR SELECT
  USING (auth.uid() = user_id);

-- Terms are frozen once money is involved.
CREATE OR REPLACE FUNCTION public.guard_paid_engagement()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF (NEW.scope, NEW.amount, NEW.currency, NEW.status)
       IS DISTINCT FROM (OLD.scope, OLD.amount, OLD.currency, OLD.status)
     AND EXISTS (
       SELECT 1 FROM payments p
        WHERE p.match_id = NEW.match_id AND p.status IN ('held', 'releasing', 'released', 'refunding')
     ) THEN
    RAISE EXCEPTION 'These terms are already paid for and cannot change';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_paid_engagement ON engagements;
CREATE TRIGGER guard_paid_engagement
  BEFORE UPDATE ON engagements
  FOR EACH ROW EXECUTE FUNCTION public.guard_paid_engagement();

-- ------------------------------------------------------------
-- 4. Users cannot lift their own suspension.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_fields()
RETURNS trigger
LANGUAGE plpgsql SET search_path = public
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
    NEW.suspended_at := NULL;
  ELSE
    NEW.is_admin := OLD.is_admin;
    NEW.verified := OLD.verified;
    NEW.jobs_done := OLD.jobs_done;
    NEW.success_rate := OLD.success_rate;
    NEW.response_time := OLD.response_time;
    NEW.suspended_at := OLD.suspended_at;
  END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------
-- 5. Public profile data (read-only views)
-- ------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_profiles AS
SELECT id, name, role, title, bio, location, hourly_rate, availability, verified,
       jobs_done, success_rate, response_time, avatar_url, created_at
  FROM profiles
 WHERE suspended_at IS NULL;

CREATE OR REPLACE VIEW public.public_portfolio AS
SELECT profile_id, title, category, icon, year, blurb, gradient, sort_order
  FROM profile_portfolio;

CREATE OR REPLACE VIEW public.public_languages AS
SELECT profile_id, name, sort_order
  FROM profile_languages;

-- Only reviews that came from a real confirmed match.
CREATE OR REPLACE VIEW public.public_reviews AS
SELECT r.subject_id AS profile_id,
       COALESCE(p.name, 'Anonymous') AS reviewer_name,
       r.rating,
       r.text,
       r.created_at
  FROM match_reviews r
  LEFT JOIN profiles p ON p.id = r.author_id;

REVOKE ALL ON public.public_profiles, public.public_portfolio, public.public_languages,
              public.public_reviews FROM public, anon, authenticated;
GRANT SELECT ON public.public_profiles, public.public_portfolio, public.public_languages,
                public.public_reviews TO authenticated;

-- ------------------------------------------------------------
-- 6. Matching: briefs, blocks, suspensions, skipped pairs
-- ------------------------------------------------------------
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
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_me          queue_entries%ROWTYPE;
  v_entry       queue_entries%ROWTYPE;
  v_client      queue_entries%ROWTYPE;
  v_free        queue_entries%ROWTYPE;
  v_match_id    uuid;
  v_category_id uuid;
BEGIN
  IF p_user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'You can only search for yourself';
  END IF;
  IF public.is_suspended(p_user_id) THEN
    RAISE EXCEPTION 'Your account is suspended';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('jobfinder.try_match'));

  UPDATE queue_entries
     SET status = 'cancelled'
   WHERE status = 'waiting' AND expires_at IS NOT NULL AND expires_at < now();

  SELECT * INTO v_me
    FROM queue_entries qe
   WHERE qe.user_id = p_user_id AND qe.status = 'waiting'
   ORDER BY qe.created_at DESC
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT qe.* INTO v_entry
    FROM queue_entries qe
   WHERE qe.status = 'waiting'
     AND qe.user_id <> p_user_id
     AND qe.role <> v_me.role
     AND qe.category_ids && v_me.category_ids
     AND NOT public.is_suspended(qe.user_id)
     AND NOT public.is_blocked(p_user_id, qe.user_id)
     -- A skipped pair is not offered to each other again.
     AND NOT EXISTS (
       SELECT 1 FROM matches m
        WHERE m.status = 'cancelled'
          AND ((m.client_id = p_user_id AND m.freelancer_id = qe.user_id)
            OR (m.freelancer_id = p_user_id AND m.client_id = qe.user_id))
     )
   ORDER BY
     -- New faces first, then compatible budgets, then the longest wait.
     EXISTS (
       SELECT 1 FROM matches m
        WHERE (m.client_id = p_user_id AND m.freelancer_id = qe.user_id)
           OR (m.freelancer_id = p_user_id AND m.client_id = qe.user_id)
     ),
     COALESCE(
       CASE WHEN v_me.role = 'client' THEN v_me.budget < qe.budget ELSE qe.budget < v_me.budget END,
       false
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

  IF v_me.role = 'client' THEN
    v_client := v_me;
    v_free := v_entry;
  ELSE
    v_client := v_entry;
    v_free := v_me;
  END IF;

  INSERT INTO matches (client_id, freelancer_id, category_id, budget, deadline, brief, freelancer_note)
  VALUES (v_client.user_id, v_free.user_id, v_category_id,
          v_client.budget, v_client.deadline, v_client.brief, v_free.brief)
  ON CONFLICT (client_id, freelancer_id, category_id)
  DO UPDATE SET
    created_at = now(),
    budget = EXCLUDED.budget,
    deadline = EXCLUDED.deadline,
    brief = EXCLUDED.brief,
    freelancer_note = EXCLUDED.freelancer_note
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

-- ------------------------------------------------------------
-- 7. Skip a match / invite a freelancer
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.skip_match(p_match_id uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE matches
     SET status = 'cancelled', cancelled_by = auth.uid()
   WHERE id = p_match_id
     AND status = 'chatting'
     AND auth.uid() IN (client_id, freelancer_id)
     AND NOT EXISTS (
       SELECT 1 FROM payments p WHERE p.match_id = p_match_id AND p.status <> 'refunded'
     );
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This match can no longer be skipped';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.invite_freelancer(
  p_freelancer_id uuid,
  p_category_id uuid,
  p_brief text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_match matches%ROWTYPE;
BEGIN
  IF v_me IS NULL OR v_me = p_freelancer_id THEN
    RAISE EXCEPTION 'You cannot invite this person';
  END IF;
  IF public.is_suspended(v_me) OR public.is_suspended(p_freelancer_id)
     OR public.is_blocked(v_me, p_freelancer_id) THEN
    RAISE EXCEPTION 'You cannot invite this person';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = p_freelancer_id AND role = 'freelancer') THEN
    RAISE EXCEPTION 'You can only invite freelancers';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM categories WHERE id = p_category_id AND status = 'approved') THEN
    RAISE EXCEPTION 'Pick a category';
  END IF;

  SELECT * INTO v_match FROM matches
   WHERE client_id = v_me AND freelancer_id = p_freelancer_id AND category_id = p_category_id;

  IF FOUND THEN
    IF v_match.status = 'cancelled' THEN
      RAISE EXCEPTION 'This conversation was closed';
    END IF;
    RETURN v_match.id;
  END IF;

  IF (SELECT count(*) FROM matches
       WHERE client_id = v_me AND created_at > now() - interval '1 day') >= 10 THEN
    RAISE EXCEPTION 'Daily invite limit reached. Try again tomorrow.';
  END IF;

  INSERT INTO matches (client_id, freelancer_id, category_id, brief)
  VALUES (v_me, p_freelancer_id, p_category_id, left(COALESCE(p_brief, ''), 300))
  RETURNING * INTO v_match;

  RETURN v_match.id;
END;
$$;

REVOKE ALL ON FUNCTION public.skip_match(uuid) FROM public, anon;
REVOKE ALL ON FUNCTION public.invite_freelancer(uuid, uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.skip_match(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.invite_freelancer(uuid, uuid, text) TO authenticated;

-- ------------------------------------------------------------
-- 8. Admin tools
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_user(
  p_user_id uuid,
  p_suspended boolean DEFAULT NULL,
  p_verified boolean DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF p_suspended AND EXISTS (SELECT 1 FROM profiles WHERE id = p_user_id AND is_admin) THEN
    RAISE EXCEPTION 'Admins cannot be suspended';
  END IF;

  UPDATE profiles
     SET suspended_at = CASE
           WHEN p_suspended IS NULL THEN suspended_at
           WHEN p_suspended THEN COALESCE(suspended_at, now())
           ELSE NULL
         END,
         verified = COALESCE(p_verified, verified)
   WHERE id = p_user_id;

  IF p_suspended THEN
    UPDATE queue_entries SET status = 'cancelled' WHERE user_id = p_user_id AND status = 'waiting';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_user(uuid, boolean, boolean) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_user(uuid, boolean, boolean) TO authenticated;

-- ------------------------------------------------------------
-- 9. A closed match stays closed, and the brief can't be rewritten.
--    (Direct API calls only; the functions above run as the owner.)
-- ------------------------------------------------------------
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

  IF OLD.status = 'cancelled' AND NEW.status <> 'cancelled' THEN
    RAISE EXCEPTION 'This conversation was closed';
  END IF;

  IF NEW.status = 'confirmed' AND OLD.status <> 'confirmed' AND NOT EXISTS (
    SELECT 1 FROM engagements e WHERE e.match_id = NEW.id AND e.status = 'agreed'
  ) THEN
    RAISE EXCEPTION 'Both sides must agree to the terms first';
  END IF;

  NEW.budget := OLD.budget;
  NEW.deadline := OLD.deadline;
  NEW.brief := OLD.brief;
  NEW.freelancer_note := OLD.freelancer_note;
  NEW.cancelled_by := OLD.cancelled_by;
  RETURN NEW;
END;
$$;
