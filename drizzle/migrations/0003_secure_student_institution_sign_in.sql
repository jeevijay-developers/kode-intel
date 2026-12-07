ALTER TABLE public.students ADD COLUMN IF NOT EXISTS auth_user_id uuid UNIQUE;
ALTER TABLE public.institution_accounts ADD COLUMN IF NOT EXISTS auth_user_id uuid UNIQUE;
COMMENT ON COLUMN public.students.temp_password IS 'DEPRECATED: cleared automatically; hashed copy lives in student_credentials';

CREATE TABLE public.student_credentials (
  student_id uuid PRIMARY KEY REFERENCES public.students(id) ON DELETE CASCADE,
  password_hash text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.student_credentials TO service_role;
ALTER TABLE public.student_credentials ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.store_student_password()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
BEGIN
  IF NEW.temp_password IS NOT NULL AND NEW.temp_password <> '' THEN
    INSERT INTO public.student_credentials (student_id, password_hash, updated_at)
    VALUES (NEW.id, extensions.crypt(NEW.temp_password, extensions.gen_salt('bf')), now())
    ON CONFLICT (student_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, updated_at = now();
    UPDATE public.students SET temp_password = '' WHERE id = NEW.id;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER students_store_password AFTER INSERT OR UPDATE OF temp_password ON public.students
FOR EACH ROW WHEN (NEW.temp_password IS NOT NULL AND NEW.temp_password <> '')
EXECUTE FUNCTION public.store_student_password();

-- Move existing readable passwords into private storage
UPDATE public.students SET temp_password = temp_password WHERE temp_password <> '';

CREATE OR REPLACE FUNCTION public.verify_student_password(_student_id uuid, _password text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT EXISTS (SELECT 1 FROM public.student_credentials c
    WHERE c.student_id = _student_id AND c.password_hash = extensions.crypt(_password, c.password_hash))
$$;
REVOKE EXECUTE ON FUNCTION public.verify_student_password(uuid, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_student_password(uuid, text) TO service_role;
REVOKE EXECUTE ON FUNCTION public.store_student_password() FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.current_student_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.students WHERE auth_user_id = auth.uid() LIMIT 1
$$;
CREATE OR REPLACE FUNCTION public.current_institution_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM public.institution_accounts WHERE auth_user_id = auth.uid() AND is_active LIMIT 1
$$;
CREATE OR REPLACE FUNCTION public.institution_student_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.student_id FROM public.institution_students s
  JOIN public.institution_accounts i ON i.id = s.institution_id
  WHERE i.auth_user_id = auth.uid() AND i.is_active
$$;
REVOKE EXECUTE ON FUNCTION public.current_student_id() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.current_institution_id() FROM public, anon;
REVOKE EXECUTE ON FUNCTION public.institution_student_ids() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.current_student_id(), public.current_institution_id(), public.institution_student_ids() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.get_my_institution()
RETURNS TABLE (id uuid, institution_name text, institution_type public.institution_type, contact_person text, email text, phone text, city text, state text, is_active boolean, expected_student_count integer, logo_url text, address text, created_at timestamptz, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id, institution_name, institution_type, contact_person, email, phone, city, state, is_active, expected_student_count, logo_url, address, created_at, updated_at
  FROM public.institution_accounts WHERE auth_user_id = auth.uid() AND is_active LIMIT 1
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_institution() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_my_institution() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_leaderboard()
RETURNS TABLE (id uuid, display_name text, class text, section text, total_points integer, current_level integer, streak_days integer, badge_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.id,
    split_part(trim(s.student_name), ' ', 1) || CASE WHEN position(' ' IN trim(s.student_name)) > 0
      THEN ' ' || left(split_part(trim(s.student_name), ' ', 2), 1) || '.' ELSE '' END,
    s.class, s.section,
    COALESCE(p.total_points, 0), COALESCE(p.current_level, 1), COALESCE(p.streak_days, 0),
    (SELECT count(*)::int FROM public.student_badges b WHERE b.student_id = s.id)
  FROM public.students s LEFT JOIN public.student_points p ON p.student_id = s.id
  WHERE s.is_active
$$;
GRANT EXECUTE ON FUNCTION public.get_leaderboard() TO anon, authenticated;

CREATE INDEX IF NOT EXISTS institution_students_student_id_idx ON public.institution_students (student_id);
CREATE INDEX IF NOT EXISTS institution_students_institution_id_idx ON public.institution_students (institution_id);

-- Students table
CREATE POLICY "Students and institutions read own students" ON public.students FOR SELECT TO authenticated
  USING (auth_user_id = (select auth.uid()) OR id IN (select public.institution_student_ids()));
CREATE POLICY "Institutions update own students" ON public.students FOR UPDATE TO authenticated
  USING (id IN (select public.institution_student_ids())) WITH CHECK (id IN (select public.institution_student_ids()));
CREATE POLICY "Institutions delete own students" ON public.students FOR DELETE TO authenticated
  USING (id IN (select public.institution_student_ids()));

-- Student-owned progress
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['student_course_progress','student_quiz_attempts','student_video_progress','book_reading_progress','worksheet_progress','coding_progress','coding_projects'] LOOP
    EXECUTE format('CREATE POLICY "Students manage own %1$s" ON public.%1$I FOR ALL TO authenticated USING (student_id = (select public.current_student_id())) WITH CHECK (student_id = (select public.current_student_id()))', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['student_course_progress','student_quiz_attempts','student_video_progress','book_reading_progress','worksheet_progress','coding_progress','coding_projects','student_points','student_badges','student_achievements'] LOOP
    EXECUTE format('CREATE POLICY "Students and institutions read %1$s" ON public.%1$I FOR SELECT TO authenticated USING (student_id = (select public.current_student_id()) OR student_id IN (select public.institution_student_ids()))', t);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Students can create their own progress" ON public.coding_progress;
DROP POLICY IF EXISTS "Students can update their own progress" ON public.coding_progress;
DROP POLICY IF EXISTS "Students can view their own progress" ON public.coding_progress;
DROP POLICY IF EXISTS "Students can create their own projects" ON public.coding_projects;
DROP POLICY IF EXISTS "Students can delete their own projects" ON public.coding_projects;
DROP POLICY IF EXISTS "Students can update their own projects" ON public.coding_projects;
DROP POLICY IF EXISTS "Students can view their own projects" ON public.coding_projects;
CREATE POLICY "Admins manage coding_progress" ON public.coding_progress FOR ALL TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));
CREATE POLICY "Admins manage coding_projects" ON public.coding_projects FOR ALL TO authenticated USING (public.is_admin(auth.uid())) WITH CHECK (public.is_admin(auth.uid()));

CREATE POLICY "Students manage own quiz answers" ON public.student_quiz_answers FOR ALL TO authenticated
  USING (attempt_id IN (SELECT id FROM public.student_quiz_attempts WHERE student_id = (select public.current_student_id())))
  WITH CHECK (attempt_id IN (SELECT id FROM public.student_quiz_attempts WHERE student_id = (select public.current_student_id())));

-- Institution-owned records
CREATE POLICY "Institutions read own links" ON public.institution_students FOR SELECT TO authenticated
  USING (institution_id = (select public.current_institution_id()));
CREATE POLICY "Institutions remove own links" ON public.institution_students FOR DELETE TO authenticated
  USING (institution_id = (select public.current_institution_id()));
CREATE POLICY "Institutions read own course access" ON public.institution_course_access FOR SELECT TO authenticated
  USING (institution_id = (select public.current_institution_id()));
CREATE POLICY "Institutions read own payments" ON public.institution_payments FOR SELECT TO authenticated
  USING (institution_id = (select public.current_institution_id()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.students, public.student_course_progress, public.student_quiz_attempts, public.student_quiz_answers, public.student_video_progress, public.book_reading_progress, public.worksheet_progress, public.coding_progress, public.coding_projects, public.student_points, public.student_badges, public.student_achievements, public.institution_students, public.institution_course_access, public.institution_payments, public.institution_accounts TO authenticated;
GRANT ALL ON public.students, public.institution_accounts, public.institution_students TO service_role;