import { Router } from 'express';
import * as RippleController from '../controllers/ripples.js';
import { authorizedFetch } from '../middleware/auth.js';

const router = Router();

router.post('/', authorizedFetch, RippleController.createRipple);
router.get('/:id', authorizedFetch, RippleController.getRipple);
router.delete('/:id', authorizedFetch, RippleController.deleteRipple);

// Social toggles
router.post('/:id/like', authorizedFetch, RippleController.toggleLike);
router.delete('/bookmarks', authorizedFetch, RippleController.clearBookmarks);
router.post('/:id/bookmark', authorizedFetch, RippleController.toggleBookmark);

export default router;
