# 🌊 Ripple

**The Fluid Social Network**

Ripple is a cinematic, minimalist social platform designed for fluid interaction and a premium user experience. Built with a robust **Node.js** backend and **Supabase** for real-time data orchestration.

## ✨ Features

- **Fluid UI**: A sharp, high-contrast design optimized for both desktop and mobile.
- **Real-time Interactions**: Posts, notifications, and messages update instantly.
- **Mobile Responsive**: Native-app feel with a custom bottom navigation bar and gesture-ready floating action button.
- **Rich Messaging**: Direct messaging system with active conversation threads and real-time updates.
- **Infinite Scrolling**: Seamlessly browse your home feed, explorer, and profile.
- **Google OAuth**: Fast, secure sign-in integrated with Supabase Auth.
- **Cinematic Profiles**: Dynamic banners, avatars, and verified badges for premium members.

## 🚀 Getting Started

### Prerequisites

- Node.js (v18+)
- Supabase Project
- Cloudinary Account (for media storage)

### Installation

1. Clone the repository:
   ```bash
   git clone <your-repo-url>
   ```

2. Install dependencies:
   ```bash
   npm install
   ```

3. Configure your environment:
   Create a `.env` file in the root directory and add your credentials:
   ```env
   SUPABASE_URL=your_url
   SUPABASE_ANON_KEY=your_key
   SUPABASE_SERVICE_ROLE_KEY=your_service_key
   CLOUDINARY_CLOUD_NAME=your_name
   CLOUDINARY_API_KEY=your_key
   CLOUDINARY_API_SECRET=your_secret
   ```

4. Run the development server:
   ```bash
   npm run dev
   ```

### 🛠 Tech Stack

- **Frontend**: Vanilla JS, HTML5, Modern CSS (Glassmorphism & Flexbox)
- **Backend**: Node.js, Express
- **Database/Auth**: Supabase (PostgreSQL + Auth)
- **Media**: Cloudinary
- **Icons**: Font Awesome 6

## 📱 Mobile Preview

The application features a responsive layout that automatically adjusts to mobile viewports (< 600px), providing a bottom navigation bar and optimized feed layout.

---

*Built with ❤️ by Antigravity*
