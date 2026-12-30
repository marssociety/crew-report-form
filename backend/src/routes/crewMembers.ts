import express, { Request, Response } from 'express';
import { CrewMemberRepository } from '../database/crewMemberRepository';
import { PEOPLE_ARE_READ_ONLY, refuse, sendDbError } from './responses';

const router = express.Router();
const memberRepo = new CrewMemberRepository();

// People belong to the archive, which reviews them before anyone sees them.
router.post('/', refuse(PEOPLE_ARE_READ_ONLY));
router.put('/:id', refuse(PEOPLE_ARE_READ_ONLY));
router.delete('/:id', refuse(PEOPLE_ARE_READ_ONLY));

// The limited database login cannot read people, so on the shared database these answer 403.
router.get('/', async (_req: Request, res: Response) => {
  try {
    const members = await memberRepo.findAll();
    res.json({ success: true, data: members, count: members.length });
  } catch (error) {
    sendDbError(res, error, 'Crew members');
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const member = await memberRepo.findById(Number(req.params.id));
    if (!member) return res.status(404).json({ success: false, message: 'Crew member not found' });
    res.json({ success: true, data: member });
  } catch (error) {
    sendDbError(res, error, 'Crew members');
  }
});

router.get('/:id/history', async (req: Request, res: Response) => {
  try {
    const history = await memberRepo.findHistory(Number(req.params.id));
    res.json({ success: true, data: history, count: history.length });
  } catch (error) {
    sendDbError(res, error, 'Crew members');
  }
});

export default router;
