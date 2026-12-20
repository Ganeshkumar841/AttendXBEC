-- AttendXBEC Row-Level Security Policies (SEC-02 Hardened)
-- NOTE: Review and test in staging before applying to production.
-- Requires server-managed `app_metadata.role` ('coordinator' or 'student').
-- Missing or unknown roles are denied by default.

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Events: authenticated users can read public event metadata
-- (To avoid exposing password/password_hash, restrict column grants or use a public view)
DROP POLICY IF EXISTS "Authenticated users can select events" ON public.events;
CREATE POLICY "Authenticated users can select events"
  ON public.events FOR SELECT
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'role') IN ('coordinator', 'student')
  );

-- Events: only verified coordinators can create events owned by their email
DROP POLICY IF EXISTS "Authenticated users can insert events" ON public.events;
CREATE POLICY "Authenticated users can insert events"
  ON public.events FOR INSERT
  TO authenticated
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'coordinator'
    AND lower(COALESCE(creator_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );

-- Events: only the event creator (coordinator) can update or delete their own events
DROP POLICY IF EXISTS "Authenticated users can update events" ON public.events;
CREATE POLICY "Authenticated users can update events"
  ON public.events FOR UPDATE
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'coordinator'
    AND lower(COALESCE(creator_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  )
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'coordinator'
    AND lower(COALESCE(creator_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );

DROP POLICY IF EXISTS "Authenticated users can delete events" ON public.events;
CREATE POLICY "Authenticated users can delete events"
  ON public.events FOR DELETE
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'coordinator'
    AND lower(COALESCE(creator_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );

-- Attendance: authenticated users can view attendance rows
DROP POLICY IF EXISTS "Authenticated users can select attendance" ON public.attendance;
CREATE POLICY "Authenticated users can select attendance"
  ON public.attendance FOR SELECT
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'role') IN ('coordinator', 'student')
  );

-- Attendance: only coordinators owning the parent event can insert/update/delete active attendance
DROP POLICY IF EXISTS "Authenticated users can insert attendance" ON public.attendance;
CREATE POLICY "Authenticated users can insert attendance"
  ON public.attendance FOR INSERT
  TO authenticated
  WITH CHECK (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'coordinator'
    AND public.is_event_active(event_id)
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_id
        AND lower(COALESCE(e.creator_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
  );

DROP POLICY IF EXISTS "Authenticated users can update attendance" ON public.attendance;
CREATE POLICY "Authenticated users can update attendance"
  ON public.attendance FOR UPDATE
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'coordinator'
    AND public.is_event_active(event_id)
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_id
        AND lower(COALESCE(e.creator_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
  );

DROP POLICY IF EXISTS "Authenticated users can delete attendance" ON public.attendance;
CREATE POLICY "Authenticated users can delete attendance"
  ON public.attendance FOR DELETE
  TO authenticated
  USING (
    (auth.jwt() -> 'app_metadata' ->> 'role') = 'coordinator'
    AND EXISTS (
      SELECT 1 FROM public.events e
      WHERE e.id = event_id
        AND lower(COALESCE(e.creator_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
    )
  );

-- Audit logs: authenticated users can insert only their own email's logs
DROP POLICY IF EXISTS "Authenticated users can insert audit logs" ON public.audit_logs;
CREATE POLICY "Authenticated users can insert audit logs"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (
    lower(COALESCE(user_email, '')) = lower(COALESCE(auth.jwt() ->> 'email', ''))
  );
