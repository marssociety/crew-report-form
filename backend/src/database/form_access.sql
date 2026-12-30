-- Limited database access for the crew report form.
--
-- Applied by an administrator with "npm run migrate:access", using a login that owns the
-- tables. Safe to repeat. It adds one view, one function and one group role, and grants
-- that role only what the form's server uses. It changes no existing table, index, function or view.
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

-- =============================================================================
-- 4. Photographs filed with a report
-- =============================================================================
-- The one way the form adds a photograph. It records where the private original is and links it
-- to the report. The photograph starts as pending, so nothing is public until a reviewer
-- approves it. Rights are recorded as cleared because the Society's rule is that anything sent to
-- Mission Support as a report may be published.
-- It accepts only a report filed through the form in the last 15 minutes, so it cannot be used
-- to attach pictures to an archive report. media_assets comes from the image archive.

CREATE OR REPLACE FUNCTION form_add_photo(p_report_id UUID, p_id UUID, p_sha256 TEXT, p_key TEXT, p_mime TEXT, p_size BIGINT,
    p_width INTEGER, p_height INTEGER, p_filename TEXT, p_caption TEXT, p_order INTEGER) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $fn$
DECLARE
    r     RECORD;
    asset UUID;
BEGIN
    SELECT station, crew_number, report_date, author INTO r FROM reports
    WHERE id = p_report_id AND import_batch IS NULL AND report_type = 'photos_of_the_day' AND created_at > now() - INTERVAL '15 minutes';
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Photographs can be added only to a photo report that has just been filed.' USING ERRCODE = '22023';
    END IF;
    IF p_sha256 !~ '^[0-9a-f]{64}$' OR p_mime NOT IN ('image/jpeg', 'image/png', 'image/webp') OR p_size <= 0
       OR p_key IS DISTINCT FROM left(p_sha256, 2) || '/' || p_sha256 || (CASE p_mime WHEN 'image/jpeg' THEN '.jpg' WHEN 'image/png' THEN '.png' ELSE '.webp' END)
       OR length(p_filename) > 255 OR length(p_caption) > 2000 OR p_order NOT BETWEEN 0 AND 99 THEN
        RAISE EXCEPTION 'The photograph details are not accepted.' USING ERRCODE = '22023';
    END IF;

    -- The same file may already be in the image archive. Its record and its review are left as they are.
    INSERT INTO media_assets (id, sha256, asset_type, station, crew_number, crew_basis, taken_on, date_basis, caption, credit,
                              original_filename, mime_type, file_size_bytes, width, height, original_key, rights_status, sources, import_batch)
    VALUES (p_id, p_sha256, 'image', r.station, r.crew_number, 'filed with the report', r.report_date, 'report date', p_caption, r.author,
            p_filename, p_mime, p_size, p_width, p_height, p_key, 'cleared',
            jsonb_build_array(jsonb_build_object('source', 'crew-report-form', 'report_id', p_report_id)), 'crew-report-form')
    ON CONFLICT (sha256) DO NOTHING;
    SELECT id INTO asset FROM media_assets WHERE sha256 = p_sha256;

    INSERT INTO report_assets (report_id, asset_id, asset_type, original_filename, caption, mime_type, file_size_bytes, sort_order, link_basis)
    VALUES (p_report_id, asset, 'image', p_filename, p_caption, p_mime, p_size, p_order, 'filed with the report');
END $fn$;
REVOKE ALL ON FUNCTION form_add_photo(UUID, UUID, TEXT, TEXT, TEXT, BIGINT, INTEGER, INTEGER, TEXT, TEXT, INTEGER) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION form_add_photo(UUID, UUID, TEXT, TEXT, TEXT, BIGINT, INTEGER, INTEGER, TEXT, TEXT, INTEGER) TO form_submitter;

-- Deliberately not granted:
--   reports                      no direct access, so no imported report can be read or deleted
--   UPDATE or DELETE anywhere    a filed report is never changed or removed through the form
--   INSERT, UPDATE or DELETE on crews, roles or equipment
--   crew_members, crew_assignments, crew_rosters, crew_member_history
--                                people are reviewed in the archive before anyone sees them
--   report_reviews, published_reports and everything else the archive owns
--   CREATE on the schema         the role cannot create or alter tables
