import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import morgan from 'morgan';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

// Routes
import authRoutes from './routes/auth.js';
import rippleRoutes from './routes/ripples.js';
import socialRoutes from './routes/social.js';
import feedRoutes from './routes/feed.js';
import messageRoutes from './routes/messages.js';
import notificationRoutes from './routes/notifications.js';
import searchRoutes from './routes/search.js';
import * as SearchController from './controllers/search.js';
import * as SocialController from './controllers/social.js';
import * as FeedController from './controllers/feed.js';
import { optionalAuth } from './middleware/auth.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });
const PORT = process.env.PORT || 3000;

// Middleware
app.use(cors());
app.use(morgan('dev'));
app.use(express.json());
app.use(express.static(path.join(__dirname, '../../public')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/ripples', rippleRoutes);
app.use('/api/social', socialRoutes);
app.use('/api/feed', feedRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/search', searchRoutes);

// Direct Aliases for frontend compatibility (Matches socialRoutes definitions)
app.get('/api/posts', optionalAuth, FeedController.getFeed);
app.use('/api/posts', rippleRoutes); 
app.use('/api/users', socialRoutes); // socialRoutes already has /users/:handle etc.
app.get('/api/trending', SearchController.getTrending);
app.get('/api/explore', SearchController.getExplore);
app.get('/api/suggestions', SocialController.getSuggestions);

// Socket.io
export const userSockets = new Map<string, string>();

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('register_user', (userId: string) => {
    userSockets.set(userId, socket.id);
  });

  socket.on('disconnect', () => {
    for (const [userId, socketId] of userSockets.entries()) {
      if (socketId === socket.id) {
        userSockets.delete(userId);
        break;
      }
    }
    console.log('User disconnected:', socket.id);
  });
});

export const pushNotification = (userId: string, data: any) => {
  const socketId = userSockets.get(userId);
  if (socketId) {
    io.to(socketId).emit('notification', data);
  }
};

server.listen(PORT, () => {
  console.log(`\n🌊 Ripple MVP server running → http://localhost:${PORT}\n`);
});
