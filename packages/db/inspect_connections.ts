import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  console.log('=== INTEGRATION CONNECTIONS INSPECTION ===\n');

  const connections = await prisma.integrationConnection.findMany({
    include: {
      workspace: true,
    },
  });

  console.log(`Total Connections: ${connections.length}`);
  for (const conn of connections) {
    console.log(`Connection ID: ${conn.id}`);
    console.log(`  Provider: ${conn.provider}`);
    console.log(`  Status: ${conn.status}`);
    console.log(`  Workspace ID: ${conn.workspaceId}`);
    console.log(`  Workspace Name: ${conn.workspace.name}`);
    console.log(`  External Account ID: ${conn.externalAccountId || 'N/A'}`);
    console.log(`  Created At: ${conn.createdAt.toISOString()}`);
    console.log(`  Updated At: ${conn.updatedAt.toISOString()}`);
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
