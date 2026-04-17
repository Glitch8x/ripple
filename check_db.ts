import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('--- DATABASE AUDIT ---');
  const users = await prisma.user.findMany({
    select: {
      id: true,
      username: true,
      handle: true,
      email: true,
      avatar_url: true
    }
  });
  console.log(JSON.stringify(users, null, 2));
  console.log('----------------------');
}

main()
  .catch(e => console.error(e))
  .finally(async () => {
    await prisma.$disconnect();
  });
