import { Request, Response } from 'express';
import prisma from '../utils/prisma.js';

export const getNotifications = async (req: Request, res: Response) => {
  const userId = (req as any).user.id;
  try {
    const notifications = await prisma.notification.findMany({
      where: { user_id: userId },
      include: {
        actor: {
          select: { username: true, handle: true, avatar_url: true }
        }
      },
      orderBy: { created_at: 'desc' },
      take: 50
    });

    // Mark as read
    await prisma.notification.updateMany({
      where: { user_id: userId, is_read: false },
      data: { is_read: true }
    });

    // Map to legacy format for frontend
    const formatted = notifications.map(n => ({
      ...n,
      username: n.actor.username,
      handle: n.actor.handle,
      avatar: n.actor.avatar_url,
      timestamp: n.created_at
    }));

    res.json(formatted);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getNotificationCount = async (req: Request, res: Response) => {
  const userId = (req as any).user.id;
  try {
    const count = await prisma.notification.count({
      where: { user_id: userId, is_read: false }
    });
    res.json({ count });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};
