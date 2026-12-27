/**
 * One-time bootstrap: creates the first SUPER_ADMIN.
 *   pnpm admin:create                      (interactive; password is not echoed)
 *   ADMIN_EMAIL=.. ADMIN_NAME=.. ADMIN_PASSWORD=.. pnpm admin:create   (non-interactive / CI)
 * Refuses to run if a SUPER_ADMIN already exists. Further admins are added from the admin panel.
 */
import { PrismaClient } from '@prisma/client';
import * as argon2 from 'argon2';
import { existsSync } from 'fs';
import { createInterface } from 'readline';
import { PASSWORD_POLICY_MESSAGE, PASSWORD_REGEX } from '../modules/users/password.service';

if (existsSync('.env')) process.loadEnvFile('.env');

function ask(question: string, hidden = false): Promise<string> {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) {
      (rl as unknown as { _writeToOutput: (s: string) => void })._writeToOutput = (s: string) => {
        if (s.includes(question)) process.stdout.write(s);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

async function main() {
  const prisma = new PrismaClient();
  try {
    if ((await prisma.user.count({ where: { role: 'SUPER_ADMIN' } })) > 0) {
      console.error('A super administrator already exists. Sign in to the admin panel to add more administrators.');
      process.exitCode = 1;
      return;
    }
    const email = (process.env.ADMIN_EMAIL ?? (await ask('Admin email: '))).toLowerCase();
    const fullName = process.env.ADMIN_NAME ?? (await ask('Full name: '));
    const password = process.env.ADMIN_PASSWORD ?? (await ask('Password (min 12 chars, upper/lower/number): ', true));

    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Invalid email address');
    if (fullName.length < 2) throw new Error('Full name is required');
    if (!PASSWORD_REGEX.test(password)) throw new Error(PASSWORD_POLICY_MESSAGE);
    if (!process.env.ADMIN_PASSWORD && password !== (await ask('Confirm password: ', true))) throw new Error('Passwords do not match');

    const user = await prisma.user.create({
      data: { email, fullName, role: 'SUPER_ADMIN', passwordHash: await argon2.hash(password, { type: argon2.argon2id }) },
    });
    console.log(`Super administrator created: ${user.email}`);
  } catch (e) {
    console.error(`Error: ${e instanceof Error ? e.message : String(e)}`);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

void main();
