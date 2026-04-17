import prisma from './server/src/utils/prisma.js';

async function seed() {
  console.log('🌊 Starting seed...');

  try {
    // 1. Create System User
    const systemUser = await prisma.user.upsert({
      where: { email: 'team@ripple.com' },
      update: {},
      create: {
        username: 'Ripple Team',
        handle: 'ripple',
        email: 'team@ripple.com',
        password_hash: '$2a$10$765432109876543210987uV9zV9zV9zV9zV9zV9zV9zV9zV9zV9z', // placeholder
        is_verified: true,
        bio: 'The official account for Ripple updates and news. 🌊',
        avatar_url: 'https://images.unsplash.com/photo-1614850523296-d8c1af93d400?w=200&h=200&fit=crop'
      }
    });

    // 2. Create initial Ripples
    await prisma.ripple.create({
      data: {
        content: 'Welcome to the new Ripple! 🌊 We have successfully migrated to a high-performance TypeScript engine. Enjoy a faster, more fluid experience.',
        user_id: systemUser.id,
      }
    });

    await prisma.ripple.create({
      data: {
        content: 'Our new #Explore and #Messages features are officially live! Click the tabs on the left to start a conversation or see what is trending. #fluid #social',
        user_id: systemUser.id,
      }
    });

    // 3. Create Hashtags
    const tags = ['ripple', 'fluid', 'social', 'tech', 'migration'];
    for (const tag of tags) {
      await prisma.hashtag.upsert({
        where: { tag },
        update: { count: { increment: 5 } },
        create: { tag, count: Math.floor(Math.random() * 20) + 5 }
      });
    }

    console.log('✅ Seed successful! Your Ripple is now alive.');
  } catch (error) {
    console.error('❌ Seed failed:', error);
  } finally {
    await prisma.$disconnect();
  }
}

seed();
