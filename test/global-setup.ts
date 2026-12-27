import { execSync } from 'child_process';
import './setup-env';

export default async function globalSetup() {
  execSync('pnpm exec prisma migrate deploy', { stdio: 'inherit', env: process.env });
}
