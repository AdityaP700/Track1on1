import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('=== ALL WEBHOOK EVENTS INSPECTION ===\n');

  const events = await prisma.webhookEvent.findMany({
    orderBy: {
      receivedAt: 'desc',
    },
  });

  console.log(`Total Webhook Events: ${events.length}`);
  for (const ev of events) {
    console.log(`Event ID: ${ev.id}`);
    console.log(`  Provider: ${ev.provider}`);
    console.log(`  Received At: ${ev.receivedAt.toISOString()}`);
    console.log(`  Processed At: ${ev.processedAt?.toISOString() || 'N/A'}`);
    console.log(`  Status: ${ev.status}`);
    console.log(`  Provider Account ID: ${ev.providerAccountId || 'N/A'}`);
    console.log(`  Provider Event ID: ${ev.providerEventId || 'N/A'}`);
    console.log(`  Error: ${ev.error || 'N/A'}`);
    console.log(`  Payload preview: ${JSON.stringify(ev.payload).slice(0, 300)}...`);
    console.log('');
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
