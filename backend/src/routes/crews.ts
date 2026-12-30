import express, { Request, Response } from 'express';
import { CrewRepository } from '../database/crewRepository';
import { ReportRepository } from '../database/reportRepository';
import { MISSIONS_ARE_READ_ONLY, refuse, sendDbError } from './responses';

const router = express.Router();
const crewRepo = new CrewRepository();
const reportRepo = new ReportRepository();

// Missions belong to the archive. The form reads them and never changes them.
router.post('/', refuse(MISSIONS_ARE_READ_ONLY));
router.put('/:id', refuse(MISSIONS_ARE_READ_ONLY));
router.delete('/:id', refuse(MISSIONS_ARE_READ_ONLY));

router.get('/', async (_req: Request, res: Response) => {
  try {
    const crews = await crewRepo.findAll();
    res.json({ success: true, data: crews, count: crews.length });
  } catch (error) {
    sendDbError(res, error, 'Missions');
  }
});

// Every mission with this crew number, as a list: a number can belong to two stations, or
// to two missions at one station. Add ?station=MDRS to narrow it down.
router.get('/number/:crewNumber', async (req: Request, res: Response) => {
  try {
    const station = typeof req.query.station === 'string' && req.query.station.trim() ? req.query.station.trim() : undefined;
    const crews = await crewRepo.findByCrewNumber(req.params.crewNumber, station);
    if (crews.length === 0) return res.status(404).json({ success: false, message: 'Crew not found' });
    res.json({ success: true, data: crews, count: crews.length });
  } catch (error) {
    sendDbError(res, error, 'Missions');
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const crew = await crewRepo.findById(Number(req.params.id));
    if (!crew) return res.status(404).json({ success: false, message: 'Crew not found' });
    res.json({ success: true, data: crew });
  } catch (error) {
    sendDbError(res, error, 'Missions');
  }
});

router.get('/:id/roster', async (req: Request, res: Response) => {
  try {
    const roster = await crewRepo.findRoster(Number(req.params.id));
    res.json({ success: true, data: roster, count: roster.length });
  } catch (error) {
    sendDbError(res, error, 'Crew rosters');
  }
});

router.get('/:id/reports', async (req: Request, res: Response) => {
  try {
    const reports = await reportRepo.findByCrewId(Number(req.params.id));
    res.json({ success: true, data: reports, count: reports.length });
  } catch (error) {
    sendDbError(res, error, 'Reports');
  }
});

export default router;
