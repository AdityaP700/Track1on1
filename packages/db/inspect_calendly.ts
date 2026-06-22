import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

function replacer(key: string, value: any) {
  if (typeof value === 'bigint') {
    return value.toString();
  }
  return value;
}

async function main() {
  console.log('--- Worskpaces ---');
  const workspaces = await prisma.workspace.findMany();
  console.log(JSON.stringify(workspaces, null, 2));

  console.log('\n--- SmartLinks ---');
  const smartLinks = await prisma.smartLink.findMany({
    include: {
      content: {
        select: {
          id: true,
          title: true,
          platform: true,
          externalId: true,
          url: true
        }
      }
    }
  });
  console.log(JSON.stringify(smartLinks, null, 2));

  console.log('\n--- Visitors & IdentityNodes ---');
  const visitors = await prisma.visitor.findMany({
    include: {
      identityNodes: true,
      journeys: {
        include: {
          conversions: {
            include: {
              touches: {
                include: {
                  content: true
                }
              }
            }
          }
        }
      }
    }
  });
  console.log(JSON.stringify(visitors, replacer, 2));

  console.log('\n--- WebhookEvents (Calendly) ---');
  const webhookEvents = await prisma.webhookEvent.findMany({
    where: {
      provider: 'calendly'
    }
  });
  console.log(JSON.stringify(webhookEvents, replacer, 2));

  console.log('\n--- Conversions ---');
  const conversions = await prisma.conversion.findMany({
    include: {
      touches: {
        include: {
          content: true
        }
      },
      journey: {
        include: {
          visitor: {
            include: {
              identityNodes: true
            }
          }
        }
      }
    }
  });
  console.log(JSON.stringify(conversions, replacer, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
