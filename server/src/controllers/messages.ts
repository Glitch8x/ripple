import { Request, Response } from 'express';
import prisma from '../utils/prisma.js';

export const getConversations = async (req: Request, res: Response) => {
  const userId = (req as any).user.id;
  try {
    // Porting the complex legacy query to Prisma
    // We want unique users we've chatted with, plus the last message
    const conversations = await prisma.user.findMany({
      where: {
        OR: [
          { received_messages: { some: { sender_id: userId } } },
          { sent_messages: { some: { receiver_id: userId } } }
        ],
        NOT: { id: userId }
      },
      select: {
        id: true,
        username: true,
        handle: true,
        avatar_url: true,
        is_verified: true,
        sent_messages: {
          where: { receiver_id: userId },
          orderBy: { created_at: 'desc' },
          take: 1
        },
        received_messages: {
          where: { sender_id: userId },
          orderBy: { created_at: 'desc' },
          take: 1
        }
      }
    });

    const formatted = conversations.map(user => {
      const lastSent = user.received_messages[0];
      const lastReceived = user.sent_messages[0];
      const last = (!lastSent || (lastReceived && lastReceived.created_at > lastSent.created_at)) 
                   ? lastReceived : lastSent;
      
      return {
        id: user.id,
        username: user.username,
        handle: user.handle,
        avatar: user.avatar_url,
        is_verified: user.is_verified,
        last_message: last?.content || '',
        last_time: last?.created_at
      };
    }).sort((a, b) => (new Date(b.last_time || 0) as any) - (new Date(a.last_time || 0) as any));

    res.json(formatted);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getMessages = async (req: Request, res: Response) => {
  const userId = (req as any).user.id;
  const otherId = parseInt(req.params.otherId);
  try {
    const messages = await prisma.message.findMany({
      where: {
        OR: [
          { sender_id: userId, receiver_id: otherId },
          { sender_id: otherId, receiver_id: userId }
        ]
      },
      orderBy: { created_at: 'asc' }
    });

    // Mark incoming messages as read
    await prisma.message.updateMany({
      where: { sender_id: otherId, receiver_id: userId, is_read: false },
      data: { is_read: true }
    });

    res.json(messages);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const sendMessage = async (req: Request, res: Response) => {
  const senderId = (req as any).user.id;
  const { receiver_id, content } = req.body;
  if (!receiver_id || !content?.trim()) {
    return res.status(400).json({ error: 'receiver_id and content required' });
  }

  try {
    const message = await prisma.message.create({
      data: {
        sender_id: senderId,
        receiver_id: parseInt(receiver_id),
        content: content.trim()
      }
    });

    // Note: Socket emission is handled in server-side events usually, 
    // but here we just return the object
    res.status(201).json(message);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};
