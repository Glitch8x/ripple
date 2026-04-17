import { Router } from 'express';
import * as NotificationController from '../controllers/notifications.js';
import { authorizedFetch } from '../middleware/auth.js';

const router = Router();

router.get('/', authorizedFetch, NotificationController.getNotifications);
router.get('/count', authorizedFetch, NotificationController.getNotificationCount);

export default router;
