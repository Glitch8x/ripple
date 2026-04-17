import { Router } from 'express';
import * as SearchController from '../controllers/search.js';

const router = Router();

router.get('/', SearchController.searchAll);
router.get('/explore', SearchController.getExplore);
router.get('/trending', SearchController.getTrending);

export default router;
