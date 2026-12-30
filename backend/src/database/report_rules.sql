-- Changes the rule against sending a report twice, on a database that already has the older rule.
-- Older: one report of each type per station, crew, date and sol. A second EVA on one day was refused,
-- and so was a second set of photographs. Now EVAs are told apart by their number, and photo reports
-- by their captions and text. Safe to run again: nothing happens once the newer rule is there.
-- To go back, create the two indexes without the CASE part.
DO $$
DECLARE
    apart CONSTANT TEXT := $x$(CASE WHEN report_type IN ('eva_report', 'eva_request') THEN coalesce(report_data->>'eva_number', '')
               WHEN report_type = 'photos_of_the_day' THEN md5(coalesce(email_body, '') || coalesce(content, '')) ELSE '' END)$x$;
BEGIN
    IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = current_schema() AND indexname = 'idx_reports_dedup' AND indexdef LIKE '%eva_number%') THEN
        RETURN;
    END IF;
    DROP INDEX IF EXISTS idx_reports_dedup;
    DROP INDEX IF EXISTS idx_reports_dedup_no_sol;
    EXECUTE 'CREATE UNIQUE INDEX idx_reports_dedup ON reports (station, report_type, crew_number, report_date, sol, ' || apart || ') WHERE sol IS NOT NULL AND import_batch IS NULL';
    EXECUTE 'CREATE UNIQUE INDEX idx_reports_dedup_no_sol ON reports (station, report_type, crew_number, report_date, ' || apart || ') WHERE sol IS NULL AND import_batch IS NULL';
END;
$$;
