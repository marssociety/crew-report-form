-- Limited database access for the crew report form.
--
-- Applied by an administrator with "npm run migrate:access", using a login that owns the
-- tables. Safe to repeat. It adds one view and one group role, and grants that role only
-- what the form's server uses. It changes no existing table, index, function or view.
--
-- There is no password here. The login the server connects with is created by hand and
-- made a member of this group. See DEPLOYMENT.md, "Limited database login".
--
-- The column lists below must match REPORT_READ_COLUMNS and REPORT_INSERT_COLUMNS in
-- reportRepository.ts and CREW_COLUMNS in crewRepository.ts. A test compares them, and
-- the server checks the same lists when it starts.

-- =============================================================================
-- 1. The form's window onto the reports table
-- =============================================================================
-- The reports table also holds the archive's imported reports, whose text has not been
-- reviewed for publication. The form's login gets no access to that table. It reads and
-- adds rows through this view, which shows only reports filed through the form
-- (import_batch IS NULL) and leaves out the columns the import and review steps use.
--
-- security_barrier: the filter runs before anything a query adds, so a crafted query
--   cannot see the rows it hides.
-- CHECK OPTION: a row added through the view must itself be visible through the view.
-- The view runs with its owner's rights, which is what lets the form use it without any
-- right on the table underneath. Do not set security_invoker on it.

CREATE OR REPLACE VIEW form_reports WITH (security_barrier = true) AS
SELECT id, report_type, title, author, position, station, mission_name, crew_number,
       mission_type, mission_start_date, mission_duration_day, report_date, sol, content,
       report_data, email_subject, email_body, crew_id, search_vector, created_at, updated_at
FROM reports
WHERE import_batch IS NULL
WITH CASCADED CHECK OPTION;

-- =============================================================================
-- 2. Group role
-- =============================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'form_submitter') THEN
        CREATE ROLE form_submitter NOLOGIN;
    END IF;
END;
$$;

-- =============================================================================
-- 3. Grants
-- =============================================================================
-- Start from nothing on each object named here, so that taking a line out of this file
-- and running it again takes the right away.

REVOKE ALL ON form_reports, crews, roles, equipment FROM form_submitter;

GRANT USAGE ON SCHEMA public TO form_submitter;

-- Reports filed through the form: read them, and add new ones.
GRANT SELECT ON form_reports TO form_submitter;
GRANT INSERT (report_type, title, author, position, station, mission_name, crew_number,
              mission_type, mission_start_date, mission_duration_day, report_date, sol, content,
              report_data, email_subject, email_body)
    ON form_reports TO form_submitter;

-- Reference data, read only. For missions, only the columns that identify and date them.
GRANT SELECT (id, station, crew_number, rotation, crew_name, start_date, end_date, dates_basis,
              season, slug, crew_rotation_order, patch_url)
    ON crews TO form_submitter;
GRANT SELECT ON roles, equipment TO form_submitter;

-- Deliberately not granted:
--   reports                      no direct access, so no imported report can be read or deleted
--   UPDATE or DELETE anywhere    a filed report is never changed or removed through the form
--   INSERT, UPDATE or DELETE on crews, roles or equipment
--   crew_members, crew_assignments, crew_rosters, crew_member_history
--                                people are reviewed in the archive before anyone sees them
--   report_reviews, published_reports and everything else the archive owns
--   CREATE on the schema         the role cannot create or alter tables
