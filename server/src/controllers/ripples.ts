import { Response, Request } from 'express';
import { AuthRequest } from '../middleware/auth.js';
import prisma from '../utils/prisma.js';

// Helper to extract hashtags
const extractHashtags = (text: string) => {
  const m = text.match(/#\w+/g);
  return m ? m.map(h => h.substring(1).toLowerCase()) : [];
};

export const createRipple = async (req: AuthRequest, res: Response) => {
  try {
    const { content, parent_id } = req.body;
    const userId = req.user?.id;

    if (!content || !userId) {
      return res.status(400).json({ error: 'Content is required' });
    }

    const tags = extractHashtags(content);

    const ripple = await prisma.ripple.create({
      data: {
        content: content.trim(),
        user_id: userId,
        parent_id: parent_id ? parseInt(parent_id as string) : null,
        hashtags: {
          create: tags.map(tag => ({
            hashtag: {
              connectOrCreate: {
                where: { tag },
                create: { tag }
              }
            }
          }))
        }
      },
      include: {
        user: { select: { id: true, username: true, handle: true, avatar_url: true, is_verified: true } }
      }
    });

    // Update hashtag counts
    for (const tag of tags) {
      await prisma.hashtag.update({
        where: { tag },
        data: { count: { increment: 1 }, last_updated: new Date() }
      });
    }

    res.status(201).json(ripple);
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

export const getRipple = async (req: AuthRequest, res: Response) => {
  const viewerId = req.user?.id;
  try {
    const { id } = req.params;
    const rippleId = parseInt(id as string);

    const ripple = await prisma.ripple.findUnique({
      where: { id: rippleId },
      include: {
        user: { select: { id: true, username: true, handle: true, avatar_url: true, is_verified: true } },
        replies: {
          include: {
            user: { select: { id: true, username: true, handle: true, avatar_url: true, is_verified: true } }
          },
          orderBy: { created_at: 'asc' }
        },
        _count: { select: { actions: true, bookmarks: true, replies: true } }
      }
    });

    if (!ripple) return res.status(404).json({ error: 'Ripple not found' });

    // Check viewer actions
    let viewerInfo = { liked: false, rippled: false, bookmarked: false };
    if (viewerId) {
      const actions = await prisma.action.findMany({ where: { ripple_id: rippleId, user_id: viewerId } });
      viewerInfo.liked = actions.some(a => a.type === 'LIKE');
      viewerInfo.rippled = actions.some(a => a.type === 'RE-RIPPLE');
      viewerInfo.bookmarked = !!(await prisma.bookmark.findUnique({ where: { user_id_ripple_id: { user_id: viewerId, ripple_id: rippleId } } }));
    }

    res.json({ ...ripple, ...viewerInfo });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

export const toggleLike = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id!;
  const rippleId = parseInt(req.params.id);
  try {
    const existing = await prisma.action.findUnique({
      where: { user_id_ripple_id_type: { user_id: userId, ripple_id: rippleId, type: 'LIKE' } }
    });

    if (existing) {
      await prisma.action.delete({ where: { id: existing.id } });
      await prisma.ripple.update({ where: { id: rippleId }, data: { likes_count: { decrement: 1 } } });
      return res.json({ liked: false });
    } else {
      await prisma.action.create({ data: { user_id: userId, ripple_id: rippleId, type: 'LIKE' } });
      await prisma.ripple.update({ where: { id: rippleId }, data: { likes_count: { increment: 1 } } });
      
      // Notification
      const ripple = await prisma.ripple.findUnique({ where: { id: rippleId } });
      if (ripple && ripple.user_id !== userId) {
        await prisma.notification.create({ 
          data: { user_id: ripple.user_id, actor_id: userId, type: 'like', ripple_id: rippleId } 
        });
      }
      res.json({ liked: true });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

export const toggleBookmark = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id!;
  const rippleId = parseInt(req.params.id);
  try {
    const existing = await prisma.bookmark.findUnique({
      where: { user_id_ripple_id: { user_id: userId, ripple_id: rippleId } }
    });

    if (existing) {
      await prisma.bookmark.delete({ where: { user_id_ripple_id: { user_id: userId, ripple_id: rippleId } } });
      res.json({ bookmarked: false });
    } else {
      await prisma.bookmark.create({ data: { user_id: userId, ripple_id: rippleId } });
      res.json({ bookmarked: true });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

export const deleteRipple = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.user?.id;
    const ripple = await prisma.ripple.findUnique({ where: { id: parseInt(id) } });
    if (!ripple) return res.status(404).json({ error: 'Ripple not found' });
    if (ripple.user_id !== userId) return res.status(403).json({ error: 'Unauthorized' });

    await prisma.ripple.delete({ where: { id: parseInt(id) } });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};

export const clearBookmarks = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id!;
  try {
    await prisma.bookmark.deleteMany({
      where: { user_id: userId }
    });
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
};
