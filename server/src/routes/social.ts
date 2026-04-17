import { Router } from 'express';
import * as SocialController from '../controllers/social.js';
import { authorizedFetch, optionalAuth } from '../middleware/auth.js';

const router = Router();

router.get('/:handle', optionalAuth, SocialController.getProfile);
router.patch('/me', authorizedFetch, SocialController.updateProfile);
router.post('/:id/follow', authorizedFetch, SocialController.toggleFollow);
router.get('/suggestions', optionalAuth, SocialController.getSuggestions);

export default router;
