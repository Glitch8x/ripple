import { Router } from 'express';
import * as MessageController from '../controllers/messages.js';
import { authorizedFetch } from '../middleware/auth.js';

const router = Router();

router.get('/conversations', authorizedFetch, MessageController.getConversations);
router.get('/:otherId', authorizedFetch, MessageController.getMessages);
router.post('/', authorizedFetch, MessageController.sendMessage);

export default router;
