import { Router } from 'express';
import * as FeedController from '../controllers/feed.js';
import { optionalAuth } from '../middleware/auth.js';

const router = Router();

// This handles both general feeds and filtered feeds (bookmarks, following)
router.get('/', optionalAuth, FeedController.getFeed);
router.get('/user/:id', optionalAuth, FeedController.getUserFeed);

// Map /home to the general feed too for legacy compatibility
router.get('/home', optionalAuth, FeedController.getFeed);

export default router;
