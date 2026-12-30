import express, { Request, Response } from 'express';
import { EquipmentRepository } from '../database/equipmentRepository';
import { EQUIPMENT_IS_READ_ONLY, refuse, sendDbError } from './responses';

const router = express.Router();
const equipmentRepo = new EquipmentRepository();

// The database login the server uses can read equipment but not change it.
router.post('/', refuse(EQUIPMENT_IS_READ_ONLY));
router.put('/:id', refuse(EQUIPMENT_IS_READ_ONLY));
router.delete('/:id', refuse(EQUIPMENT_IS_READ_ONLY));

router.get('/', async (_req: Request, res: Response) => {
  try {
    const equipment = await equipmentRepo.findAll();
    res.json({ success: true, data: equipment, count: equipment.length });
  } catch (error) {
    sendDbError(res, error, 'Equipment records');
  }
});

router.get('/:id', async (req: Request, res: Response) => {
  try {
    const item = await equipmentRepo.findById(Number(req.params.id));
    if (!item) return res.status(404).json({ success: false, message: 'Equipment not found' });
    res.json({ success: true, data: item });
  } catch (error) {
    sendDbError(res, error, 'Equipment records');
  }
});

export default router;
