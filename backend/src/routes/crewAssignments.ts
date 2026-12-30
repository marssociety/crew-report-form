import express, { Request, Response } from 'express';
import { CrewAssignmentRepository } from '../database/crewAssignmentRepository';
import { PEOPLE_ARE_READ_ONLY, refuse, sendDbError } from './responses';

const router = express.Router();
const assignmentRepo = new CrewAssignmentRepository();

// Who served in which role is confirmed in the archive review tool.
router.post('/', refuse(PEOPLE_ARE_READ_ONLY));
router.delete('/:id', refuse(PEOPLE_ARE_READ_ONLY));

// The limited database login cannot read people, so on the shared database these answer 403.
router.get('/crew/:crewId', async (req: Request, res: Response) => {
  try {
    const assignments = await assignmentRepo.findByCrewId(Number(req.params.crewId));
    res.json({ success: true, data: assignments, count: assignments.length });
  } catch (error) {
    sendDbError(res, error, 'Crew roles');
  }
});

router.get('/member/:memberId', async (req: Request, res: Response) => {
  try {
    const assignments = await assignmentRepo.findByMemberId(Number(req.params.memberId));
    res.json({ success: true, data: assignments, count: assignments.length });
  } catch (error) {
    sendDbError(res, error, 'Crew roles');
  }
});

export default router;
