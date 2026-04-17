import { Request, Response } from 'express';
import prisma from '../utils/prisma.js';

export const getExplore = async (req: Request, res: Response) => {
  try {
    const popular = await prisma.ripple.findMany({
      orderBy: { likes_count: 'desc' },
      take: 12,
      include: {
        user: {
          select: { username: true, handle: true, avatar_url: true }
        }
      }
    });

    const featured = await prisma.ripple.findFirst({
      where: { is_featured: true },
      include: {
        user: {
          select: { username: true, handle: true, avatar_url: true }
        }
      }
    });

    // Map to legacy format
    const format = (r: any) => ({
      ...r,
      username: r.user.username,
      handle: r.user.handle,
      avatar: r.user.avatar_url,
      timestamp: r.created_at
    });

    res.json({
      featured: featured ? format(featured) : (popular[0] ? format(popular[0]) : null),
      popular: popular.map(format)
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getTrending = async (req: Request, res: Response) => {
  try {
    const trending = await prisma.hashtag.findMany({
      orderBy: { count: 'desc' },
      take: 8
    });

    res.json(trending.map(t => ({
      category: 'Trending',
      tag: '#' + t.tag,
      count: t.count.toLocaleString() + ' Ripples'
    })));
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const searchAll = async (req: Request, res: Response) => {
  const q = (req.query.q as string || '').trim();
  const type = req.query.type as string || 'all';
  const limit = Math.min(parseInt(req.query.limit as string) || 10, 50);
  const offset = parseInt(req.query.offset as string) || 0;

  if (!q) return res.json({ users: [], posts: [] });

  try {
    let users: any[] = [];
    let posts: any[] = [];

    if (type === 'all' || type === 'people') {
      users = await prisma.user.findMany({
        where: {
          OR: [
            { username: { contains: q } },
            { handle: { contains: q } },
            { bio: { contains: q } }
          ]
        },
        select: { id: true, username: true, handle: true, bio: true, avatar_url: true, is_verified: true },
        take: limit,
        skip: offset
      });
    }

    if (type === 'all' || type === 'posts') {
      posts = await prisma.ripple.findMany({
        where: {
          content: { contains: q }
        },
        include: {
          user: { select: { username: true, handle: true, avatar_url: true, is_verified: true } }
        },
        orderBy: { created_at: 'desc' },
        take: limit,
        skip: offset
      });
    }

    if (type === 'tags') {
      const tag = q.startsWith('#') ? q.substring(1).toLowerCase() : q.toLowerCase();
      posts = await prisma.ripple.findMany({
        where: {
          hashtags: {
            some: { hashtag: { tag: { contains: tag } } }
          }
        },
        include: {
          user: { select: { username: true, handle: true, avatar_url: true, is_verified: true } }
        },
        orderBy: { created_at: 'desc' },
        take: limit,
        skip: offset
      });
    }

    // Map to legacy format
    const formattedPosts = posts.map(p => ({
      ...p,
      username: p.user.username,
      handle: p.user.handle,
      avatar: p.user.avatar_url,
      timestamp: p.created_at
    }));

    res.json({ users, posts: formattedPosts });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};
