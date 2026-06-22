import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const providers = await prisma.webhookEvent.groupBy({
    by: ['provider'],
    _count: true,
  });
  console.log('WebhookEvent providers:', providers);

  const conversionProviders = await prisma.conversion.groupBy({
    by: ['sourceProvider'],
    _count: true,
  });
  console.log('Conversion providers:', conversionProviders);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
