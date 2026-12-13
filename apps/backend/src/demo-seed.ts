import { DEMO_SEED, type DemoSeed, formatSek, type TransactionDto } from '@aitdemo/shared';
import type { ScryptParams } from './auth/password.ts';
import { ALL_DATA } from './auth/scope.ts';
import { parseFieldId } from './db/id-mapping.ts';
import type { AppDb } from './db/types.ts';
import { createAuthService } from './modules/auth/auth.service.ts';
import { createCampaignsService } from './modules/campaigns/campaigns.service.ts';
import { createMembersService } from './modules/members/members.service.ts';
import { insertTiers } from './modules/tiers/tiers.repository.ts';
import { createTransactionsService } from './modules/transactions/transactions.service.ts';

export interface SeedOptions {
  /** Clock for `createdAt`. */
  readonly now?: () => Date;
  /** Data to insert. Defaults to `DEMO_SEED` from `@aitdemo/shared`. */
  readonly seed?: DemoSeed;
  /** scrypt cost for the demo passwords. Tests pass cheap parameters. */
  readonly passwordParams?: ScryptParams;
}

/** A login account created by the seed command. */
export interface DemoUser {
  readonly username: string;
  readonly password: string;
  readonly displayName: string;
  readonly role: 'ADMIN' | 'MEMBER';
  /** Display ID of the linked member (MEMBER users). */
  readonly memberId: string | null;
}

/**
 * Demo accounts (SPEC section 12). DEMO ONLY: these passwords are public, printed by the seed
 * command and shown on the login screen. Remove them for any real use.
 */
export const DEMO_USERS: readonly DemoUser[] = [
  { username: 'admin', password: 'admin123', displayName: 'Admin', role: 'ADMIN', memberId: null },
  {
    username: 'anna',
    password: 'anna123',
    displayName: 'Anna Svensson',
    role: 'MEMBER',
    memberId: 'M-001',
  },
  {
    username: 'erik',
    password: 'erik123',
    displayName: 'Erik Lindqvist',
    role: 'MEMBER',
    memberId: 'M-002',
  },
];

function assertSameId(kind: string, expected: string, actual: string): void {
  if (expected !== actual) {
    throw new Error(
      `Seed expected ${kind} ${expected} but the ID generator returned ${actual}. ` +
        'Seed into an empty, freshly migrated database.',
    );
  }
}

/**
 * Inserts the demo data into an empty, migrated database.
 *
 * Tiers are inserted directly with their fixed sort order (`POST /tiers` would put each one
 * last, starting at 0). Members, campaigns, transactions
 * and the demo users go through the service layer, exactly like API requests: IDs come from the
 * ID generator, every transaction's points are calculated by the shared rules (never
 * hard-coded) and fill the KPI aggregates, and passwords are hashed by the same code as at
 * login. Returns the resulting transactions list (newest first, as the API returns it).
 */
export async function seedDemoData(
  db: AppDb,
  options: SeedOptions = {},
): Promise<TransactionDto[]> {
  const seed = options.seed ?? DEMO_SEED;
  const clock = options.now === undefined ? {} : { now: options.now };
  const members = createMembersService(db, clock);
  const campaigns = createCampaignsService(db);
  const transactions = createTransactionsService(db, clock);
  const auth = createAuthService(db, {
    ...clock,
    ...(options.passwordParams === undefined ? {} : { passwordParams: options.passwordParams }),
  });

  await insertTiers(db, seed.tiers);

  await forEachInOrder(seed.members, async (member) => {
    const created = await members.create({ name: member.name, tierCode: member.tierCode });
    assertSameId('member', member.id, created.id);
  });

  await forEachInOrder(seed.campaigns, async (campaign) => {
    const created = await campaigns.create({
      name: campaign.name,
      startDate: campaign.startDate,
      endDate: campaign.endDate,
      multiplierMilli: campaign.multiplierMilli,
      tierCodes: [...campaign.tierCodes],
      active: campaign.active,
    });
    assertSameId('campaign', campaign.id, created.id);
  });

  await forEachInOrder(seed.transactions, async (tx) => {
    // Same boundary as the API: the member's display ID becomes the stored integer. The
    // transaction ID is the caller's own (the seed plays the part of the shop).
    await transactions.create({
      id: tx.id,
      transactionDate: tx.transactionDate,
      memberId: parseFieldId('memberId', 'member', tx.memberId),
      amount: tx.amount,
    });
  });

  await forEachInOrder(DEMO_USERS, async (user) => {
    await auth.createUser({
      username: user.username,
      displayName: user.displayName,
      password: user.password,
      role: user.role,
      memberId: user.memberId === null ? null : parseFieldId('memberId', 'member', user.memberId),
    });
  });

  return transactions.list({}, ALL_DATA);
}

/** Rows for `console.table`: the demo accounts and their passwords (demo only). */
export function toUserTable(users: readonly DemoUser[] = DEMO_USERS) {
  return users.map((user) => ({
    Username: user.username,
    Password: user.password,
    Role: user.role,
    Member: user.memberId ?? '',
  }));
}

/**
 * Runs `fn` for each item, one after the other. Seed order matters: generated IDs (`M-001`,
 * `C-001`) follow the order of the seed data.
 */
async function forEachInOrder<T>(
  items: readonly T[],
  fn: (item: T) => Promise<void>,
): Promise<void> {
  for (const item of items) {
    // Sequential on purpose (see above).
    // oxlint-disable-next-line no-await-in-loop
    await fn(item);
  }
}

export interface TransactionTableRow {
  readonly Tx: string;
  readonly Date: string;
  readonly Member: string;
  readonly Level: string;
  readonly Amount: string;
  readonly Points: number;
  readonly Campaign: string;
}

/** Rows for `console.table`, in registration order (oldest first), with the columns of the SPEC section 1 table. */
export function toTransactionTable(items: readonly TransactionDto[]): TransactionTableRow[] {
  return items.toReversed().map((tx) => ({
    Tx: tx.id,
    Date: tx.transactionDate,
    Member: tx.memberId,
    Level: tx.tierName,
    Amount: formatSek(tx.amountMinor),
    Points: tx.points,
    Campaign: tx.campaignId ?? '',
  }));
}
