import { Response, Request } from 'express';
import { AuthRequest } from '../middleware/auth.js';
import prisma from '../utils/prisma.js';

export const getProfile = async (req: Request, res: Response) => {
  const viewerId = (req as any).user?.id || null;
  const { handle } = req.params;
  const limit = Math.min(parseInt(req.query.limit as string) || 10, 50);
  const offset = parseInt(req.query.offset as string) || 0;

  try {
    const user = await prisma.user.findUnique({
      where: { handle },
      select: {
        id: true,
        username: true,
        handle: true,
        bio: true,
        avatar_url: true,
        banner_url: true,
        location: true,
        website: true,
        followers_count: true,
        following_count: true,
        is_verified: true,
        created_at: true
      }
    });

    if (!user) return res.status(404).json({ error: 'User not found' });

    const isFollowing = viewerId
      ? !!(await prisma.follow.findUnique({ where: { follower_id_following_id: { follower_id: viewerId, following_id: user.id } } }))
      : false;

    const ripples = await prisma.ripple.findMany({
      where: { user_id: user.id },
      include: {
        user: { select: { username: true, handle: true, avatar_url: true, is_verified: true } }
      },
      orderBy: { created_at: 'desc' },
      take: limit,
      skip: offset
    });

    // Map to legacy format
    const formattedRipples = ripples.map(r => ({
      ...r,
      username: r.user.username,
      handle: r.user.handle,
      avatar: r.user.avatar_url,
      timestamp: r.created_at
    }));

    // FORMAT USER FOR FRONTEND
    const userForFrontend = {
        ...user,
        avatar: user.avatar_url,
        banner: user.banner_url || 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=1200',
        joinedDate: user.created_at,
        location: user.location,
        website: user.website
    };

    res.json({ ...userForFrontend, posts: formattedRipples, isFollowing });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const updateProfile = async (req: AuthRequest, res: Response) => {
  const userId = req.user?.id!;
  const { username, bio, location, website } = req.body;
  // Note: Image uploads (avatar/banner) would be handled by Multer middleware + Cloudinary
  try {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        username: username || undefined,
        bio: bio !== undefined ? bio : undefined,
        location: location !== undefined ? location : undefined,
        website: website !== undefined ? website : undefined
      }
    });
    res.json(user);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const toggleFollow = async (req: AuthRequest, res: Response) => {
  const followerId = req.user?.id!;
  const followingId = parseInt(req.params.id);

  if (followerId === followingId) return res.status(400).json({ error: 'Cannot follow yourself' });

  try {
    const existing = await prisma.follow.findUnique({
      where: { follower_id_following_id: { follower_id: followerId, following_id: followingId } }
    });

    if (existing) {
      await prisma.follow.delete({ where: { follower_id_following_id: { follower_id: followerId, following_id: followingId } } });
      await prisma.user.update({ where: { id: followerId }, data: { following_count: { decrement: 1 } } });
      await prisma.user.update({ where: { id: followingId }, data: { followers_count: { decrement: 1 } } });
      return res.json({ followed: false });
    } else {
      await prisma.follow.create({ data: { follower_id: followerId, following_id: followingId } });
      await prisma.user.update({ where: { id: followerId }, data: { following_count: { increment: 1 } } });
      await prisma.user.update({ where: { id: followingId }, data: { followers_count: { increment: 1 } } });
      
      // Notification
      await prisma.notification.create({ 
        data: { user_id: followingId, actor_id: followerId, type: 'follow' } 
      });
      
      res.json({ followed: true });
    }
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getSuggestions = async (req: Request, res: Response) => {
  const userId = (req as any).user?.id || 0;
  try {
    const suggestions = await prisma.user.findMany({
      where: {
        NOT: { id: userId },
        followers: { none: { follower_id: userId } }
      },
      orderBy: { followers_count: 'desc' },
      take: 5
    });
    res.json(suggestions.map(s => ({
      ...s,
      avatar: s.avatar_url
    })));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};
