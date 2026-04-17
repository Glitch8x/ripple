import { Response, Request } from 'express';
import { AuthRequest } from '../middleware/auth.js';
import prisma from '../utils/prisma.js';

const formatRipple = (r: any) => ({
  ...r,
  username: r.user.username,
  handle: r.user.handle,
  avatar: r.user.avatar_url,
  is_verified: r.user.is_verified,
  timestamp: r.created_at
});

export const getFeed = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id || null;
  const filter = req.query.filter as string;
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  const offset = parseInt(req.query.offset as string) || 0;

  try {
    let ripples: any[] = [];

    if (filter === 'bookmarks' && userId) {
      ripples = await prisma.ripple.findMany({
        where: { bookmarks: { some: { user_id: userId } } },
        include: {
          user: { select: { username: true, handle: true, avatar_url: true, is_verified: true } }
        },
        orderBy: { created_at: 'desc' },
        take: limit,
        skip: offset
      });
    } else if (filter === 'following' && userId) {
      ripples = await prisma.ripple.findMany({
        where: {
          OR: [
            { user: { followers: { some: { follower_id: userId } } } },
            { user_id: userId }
          ]
        },
        include: {
          user: { select: { username: true, handle: true, avatar_url: true, is_verified: true } }
        },
        orderBy: { created_at: 'desc' },
        take: limit,
        skip: offset
      });
    } else {
      // Default / For You feed
      ripples = await prisma.ripple.findMany({
        include: {
          user: { select: { username: true, handle: true, avatar_url: true, is_verified: true } }
        },
        orderBy: { created_at: 'desc' },
        take: limit,
        skip: offset
      });
    }

    res.json(ripples.map(formatRipple));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

export const getUserFeed = async (req: AuthRequest, res: Response) => {
  const viewerId = req.user?.id || null;
  const targetUserId = parseInt(req.params.id);
  const limit = Math.min(parseInt(req.query.limit as string) || 20, 100);
  const offset = parseInt(req.query.offset as string) || 0;

  try {
    const ripples = await prisma.ripple.findMany({
      where: { user_id: targetUserId },
      include: {
        user: { select: { username: true, handle: true, avatar_url: true, is_verified: true } }
      },
      orderBy: { created_at: 'desc' },
      take: limit,
      skip: offset
    });

    res.json(ripples.map(formatRipple));
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};
