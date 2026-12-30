import express, { Request, Response } from 'express';
import { ReportRepository } from '../database/reportRepository';
import { validateSubmission } from '../validation';
import { isBadValue, isDuplicate, isReportId, refuse, REPORTS_ARE_NOT_DELETED } from './responses';

const reportRepo = new ReportRepository();

export function createReportRouter(reportType: string, displayName: string): express.Router {
  const router = express.Router();

  // Submit a report
  router.post('/', async (req: Request, res: Response) => {
    try {
      const body = req.body;

      // Ensure report_type is set correctly
      body.report_type = reportType;

      // Validate with AJV
      const validation = validateSubmission(body);
      if (!validation.valid) {
        return res.status(400).json({
          success: false,
          ...(validation.message ? { message: validation.message } : {}),
          errors: validation.errors,
        });
      }

      const id = await reportRepo.save({
        report_type: reportType,
        title: body.title || `${displayName} Report`,
        author: body.author || '',
        position: body.position || '',
        station: body.station || 'MDRS',
        mission_name: body.mission_name || '',
        crew_number: body.crew_number,
        mission_type: body.mission_type || '',
        mission_start_date: body.mission_start_date || null,
        mission_duration_day: body.mission_duration_day || null,
        report_date: body.report_date,
        sol: body.sol ?? null,
        content: body.content || '',
        report_data: body.role_specific_data || {},
        email_subject: body.email_subject || '',
        email_body: body.email_body || '',
      });

      console.log(`[${displayName}] Report saved:`, {
        id,
        crew: body.crew_number,
        sol: body.sol,
        date: body.report_date,
      });

      res.status(201).json({
        success: true,
        message: `${displayName} report submitted successfully`,
        data: {
          id,
          crewNumber: body.crew_number,
          sol: body.sol,
          submittedAt: new Date().toISOString(),
        },
      });
    } catch (error) {
      if (isDuplicate(error)) {
        // One report of each type per station, crew, date and sol. It cannot be replaced from here.
        return res.status(409).json({
          success: false,
          message: `A ${displayName} report for this station, crew, date and sol has already been submitted, so this one was not saved.`,
        });
      }
      if (isBadValue(error)) {
        // For example a report date that is not a date. Say so, instead of "Internal server error".
        return res.status(400).json({
          success: false,
          message: 'A date or number in this report is not valid, so it was not saved. Check the report date and the sol.',
        });
      }
      console.error(`Error submitting ${displayName} report:`, error);
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  });

  // Get all reports of this type
  router.get('/', async (_req: Request, res: Response) => {
    try {
      const reports = await reportRepo.findByType(reportType);
      res.json({
        success: true,
        data: reports,
        count: reports.length,
        message: `${displayName} reports retrieved successfully`,
      });
    } catch (error) {
      console.error(`Error fetching ${displayName} reports:`, error);
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  });

  // Get reports by crew number
  router.get('/crew/:crewNumber', async (req: Request, res: Response) => {
    try {
      const { crewNumber } = req.params;
      const reports = await reportRepo.findByTypeAndCrewNumber(reportType, crewNumber);
      res.json({
        success: true,
        data: reports,
        count: reports.length,
        message: `${displayName} reports for crew ${crewNumber} retrieved successfully`,
      });
    } catch (error) {
      console.error(`Error fetching ${displayName} reports by crew:`, error);
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  });

  // Get specific report by ID
  router.get('/:id', async (req: Request, res: Response) => {
    try {
      const report = isReportId(req.params.id) ? await reportRepo.findById(req.params.id) : null;
      if (!report) {
        return res.status(404).json({ success: false, message: `${displayName} report not found` });
      }
      res.json({ success: true, data: report, message: `${displayName} report retrieved successfully` });
    } catch (error) {
      console.error(`Error fetching ${displayName} report:`, error);
      res.status(500).json({ success: false, message: 'Internal server error' });
    }
  });

  // A filed report is never deleted here. See responses.ts.
  router.delete('/:id', refuse(REPORTS_ARE_NOT_DELETED));

  return router;
}
