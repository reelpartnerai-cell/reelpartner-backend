import { PackageType, PrismaClient } from '@prisma/client';
import { existsSync } from 'fs';

if (existsSync('.env')) process.loadEnvFile('.env');

const prisma = new PrismaClient();

const PACKAGES = [
  { name: 'Single Reel', slug: 'single-reel', price: 99, type: PackageType.ONE_TIME, videos: 1, order: 1, recommended: false,
    description: 'One AI-produced marketing reel - ideal for trying ReelPartner.ai.',
    features: ['1 marketing reel', 'AI-assisted script and captions', 'Vertical 9:16 export for Reels, Shorts and TikTok', 'Branding and logo applied', '1 round of revisions'] },
  { name: 'Three Reels', slug: 'three-reels', price: 249, type: PackageType.ONE_TIME, videos: 3, order: 2, recommended: true,
    description: 'A small batch of reels to test different angles for your product.',
    features: ['3 marketing reels', 'AI-assisted scripts and captions', 'Vertical 9:16 export', 'Branding and logo applied', '2 rounds of revisions'] },
  { name: 'Five Reels', slug: 'five-reels', price: 399, type: PackageType.ONE_TIME, videos: 5, order: 3, recommended: false,
    description: 'A full campaign pack with the best price per reel.',
    features: ['5 marketing reels', 'AI-assisted scripts and captions', 'Vertical 9:16 export', 'Branding and logo applied', '2 rounds of revisions per reel'] },
  { name: 'Starter Monthly', slug: 'starter-monthly', price: 349, type: PackageType.MONTHLY, videos: 4, order: 4, recommended: false,
    description: 'A steady monthly cadence of reels for growing brands.',
    features: ['4 reels per month', 'Monthly content ideas', 'AI-assisted scripts and captions', 'Branding and logo applied', 'Revisions included'] },
  { name: 'Growth Monthly', slug: 'growth-monthly', price: 649, type: PackageType.MONTHLY, videos: 8, order: 5, recommended: true,
    description: 'Consistent content for brands that want to grow faster.',
    features: ['8 reels per month', 'Monthly content planning', 'AI-assisted scripts and captions', 'Branding and logo applied', 'Priority support'] },
  { name: 'Premium Monthly', slug: 'premium-monthly', price: 899, type: PackageType.MONTHLY, videos: 12, order: 6, recommended: false,
    description: 'High-volume reel production for brands that publish daily.',
    features: ['12 reels per month', 'Monthly content planning', 'AI-assisted scripts and captions', 'Branding and logo applied', 'Priority support and dedicated contact'] },
];

async function main() {
  for (const p of PACKAGES) {
    // update: {} -> re-running the seed never overwrites prices/features an admin has edited.
    await prisma.package.upsert({
      where: { slug: p.slug },
      update: {},
      create: {
        name: p.name, slug: p.slug, description: p.description, price: p.price, currency: 'USD', packageType: p.type,
        numberOfVideos: p.videos, features: p.features, isRecommended: p.recommended, isActive: true, displayOrder: p.order,
      },
    });
  }
  console.log(`Seeded ${PACKAGES.length} packages (existing packages were left untouched).`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
