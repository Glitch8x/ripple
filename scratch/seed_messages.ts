import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const targetHandle = 'osi';
  const myUser = await prisma.user.findFirst({ where: { handle: targetHandle } });

  if (!myUser) {
    console.log(`User ${targetHandle} not found. Ensure you are logged in as ${targetHandle}.`);
    return;
  }

  const hashedPassword = await bcrypt.hash('password123', 10);

  const fakePeople = [
    {
      username: 'Luna Rivers',
      handle: 'lunar',
      email: 'luna@ripple.com',
      password_hash: hashedPassword,
      avatar_url: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=400',
      bio: 'Digital nomad and Ripple lover. Follow for travel tips! 🌊',
      is_verified: true
    },
    {
      username: 'Marcus Tech',
      handle: 'mtech',
      email: 'marcus@ripple.com',
      password_hash: hashedPassword,
      avatar_url: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=400',
      bio: 'Sharing the latest in Ripple technology and dev updates.',
      is_verified: true
    },
    {
      username: 'Sophie Art',
      handle: 'sophieart',
      email: 'sophie@ripple.com',
      password_hash: hashedPassword,
      avatar_url: 'https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=400',
      bio: 'Concept artist. Rippling my sketches daily. ✨',
      is_verified: false
    }
  ];

  console.log('Seeding fake people...');

  for (const person of fakePeople) {
    const created = await prisma.user.upsert({
      where: { handle: person.handle },
      update: {},
      create: person,
    });

    console.log(`- Created ${created.username}`);

    // Create a message thread
    await prisma.message.create({
      data: {
        sender_id: created.id,
        receiver_id: myUser.id,
        content: `Hey @${myUser.handle}, welcome to the new Ripple platform! How are you finding the experience so far?`,
      }
    });

    await prisma.message.create({
      data: {
        sender_id: myUser.id,
        receiver_id: created.id,
        content: `It's looking amazing! Really love the cinematic design.`,
      }
    });

    await prisma.message.create({
      data: {
        sender_id: created.id,
        receiver_id: myUser.id,
        content: `Glad you like it! We put a lot of work into that minimalist feel. Let me know if you have any suggestions!`,
      }
    });
  }

  console.log('Done! Check your Messages tab.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
