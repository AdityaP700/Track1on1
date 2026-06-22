import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('=== TEACHABLE DB INSPECTION ===\n');

  // 1. Fetch all Teachable Webhook Events
  const webhookEvents = await prisma.webhookEvent.findMany({
    where: { provider: 'teachable' },
    orderBy: { receivedAt: 'asc' },
  });
  console.log(`--- Teachable Webhook Events Received (${webhookEvents.length}) ---`);
  for (const event of webhookEvents) {
    const rawPayload = event.payload as any;
    const innerPayload = rawPayload?.payload || rawPayload || {};
    
    console.log(`Event ID: ${event.id}`);
    console.log(`  Status: ${event.status}`);
    console.log(`  Received At: ${event.receivedAt.toISOString()}`);
    console.log(`  Payload Keys:`, Object.keys(rawPayload));
    console.log(`  Inner Payload Keys:`, Object.keys(innerPayload));
    console.log(`  Raw Event JSON:`, JSON.stringify(rawPayload, null, 2));
    console.log('');
  }

  // 2. Fetch all Conversions (Purchase/Signups) for teachable
  const conversions = await prisma.conversion.findMany({
    where: { sourceProvider: 'teachable' },
    include: {
      touches: {
        include: {
          content: true,
        },
      },
      journey: {
        include: {
          visitor: {
            include: {
              identityNodes: true,
            },
          },
        },
      },
    },
    orderBy: { occurredAt: 'asc' },
  });

  console.log(`--- Teachable Conversions in DB (${conversions.length}) ---`);
  for (const conv of conversions) {
    const visitor = conv.journey.visitor;
    const emails = visitor.identityNodes
      .filter((n) => n.type === 'EMAIL')
      .map((n) => n.value);
    
    console.log(`Conversion ID: ${conv.id}`);
    console.log(`  Event Type: ${conv.eventType}`);
    console.log(`  Source Provider: ${conv.sourceProvider}`);
    console.log(`  Occurred At: ${conv.occurredAt.toISOString()}`);
    console.log(`  External Event ID: ${conv.externalEventId || 'N/A'}`);
    console.log(`  Journey ID: ${conv.journeyId}`);
    console.log(`  Visitor ID: ${visitor.id}`);
    console.log(`  Visitor Emails: ${emails.join(', ') || 'None'}`);
    
    console.log(`  Attribution Touches (${conv.touches.length}):`);
    if (conv.touches.length === 0) {
      console.log(`    [NO TOUCHES - UNMATCHED/DIRECT BOOKING/PURCHASE]`);
    } else {
      for (const touch of conv.touches) {
        console.log(`    - Touch Sequence: ${touch.touchSequence}`);
        console.log(`      Platform: ${touch.platform}`);
        console.log(`      Touched At: ${touch.touchedAt.toISOString()}`);
        console.log(`      Content ID: ${touch.contentId || 'None'}`);
        if (touch.content) {
          console.log(`      Video Title: "${touch.content.title}"`);
          console.log(`      Video External ID: ${touch.content.externalId}`);
          console.log(`      Video URL: ${touch.content.url}`);
        }
      }
    }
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
