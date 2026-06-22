import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const connections = await prisma.integrationConnection.findMany({
    select: {
      provider: true,
      status: true,
      setupStatus: true,
      integrationState: true,
      setupError: true,
      lastErrorMessage: true,
      metadata: true,
    },
    orderBy: {
      updatedAt: 'desc',
    },
  });

  console.log(JSON.stringify(connections, null, 2));
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
