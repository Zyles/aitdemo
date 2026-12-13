import type { MemberDto } from '@aitdemo/shared';
import { toDisplayId } from '../../db/id-mapping.ts';
import type { Updateable } from 'kysely';
import type { DbExecutor, MembersTable } from '../../db/types.ts';

function memberDtoQuery(db: DbExecutor) {
  return db
    .selectFrom('members')
    .innerJoin('tiers', 'tiers.code', 'members.tier_code')
    .select([
      'members.id',
      'members.name',
      'members.tier_code',
      'members.created_at',
      'tiers.name as tier_name',
    ]);
}

interface MemberDtoRow {
  id: number;
  name: string;
  tier_code: string;
  created_at: string;
  tier_name: string;
}

/** Row to DTO. The integer ID becomes its display form (`1` -> `"M-001"`) here and only here. */
function toMemberDto(row: MemberDtoRow): MemberDto {
  return {
    id: toDisplayId('member', row.id),
    name: row.name,
    tierCode: row.tier_code,
    tierName: row.tier_name,
    createdAt: row.created_at,
  };
}

/** Members in ID order. */
export async function listMembers(db: DbExecutor): Promise<MemberDto[]> {
  const rows = await memberDtoQuery(db).orderBy('members.id').execute();
  return rows.map(toMemberDto);
}

export async function findMember(db: DbExecutor, id: number): Promise<MemberDto | undefined> {
  const row = await memberDtoQuery(db).where('members.id', '=', id).executeTakeFirst();
  return row === undefined ? undefined : toMemberDto(row);
}

export interface MemberWithTier {
  readonly memberId: number;
  readonly tierCode: string;
  readonly earnRateMilli: number;
}

/** The member's current tier and earn rate (what a new transaction is calculated with). */
export async function findMemberWithTier(
  db: DbExecutor,
  id: number,
): Promise<MemberWithTier | undefined> {
  const row = await db
    .selectFrom('members')
    .innerJoin('tiers', 'tiers.code', 'members.tier_code')
    .select(['members.id', 'tiers.code', 'tiers.earn_rate_milli'])
    .where('members.id', '=', id)
    .executeTakeFirst();
  return row === undefined
    ? undefined
    : { memberId: row.id, tierCode: row.code, earnRateMilli: row.earn_rate_milli };
}

export interface NewMember {
  readonly name: string;
  readonly tierCode: string;
  readonly createdAt: string;
}

/** Inserts a member; SQLite assigns the number (AUTOINCREMENT). Returns it. */
export async function insertMember(db: DbExecutor, member: NewMember): Promise<number> {
  const row = await db
    .insertInto('members')
    .values({
      name: member.name,
      tier_code: member.tierCode,
      created_at: member.createdAt,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

export interface MemberPatch {
  readonly name?: string | undefined;
  readonly tierCode?: string | undefined;
}

export async function updateMember(db: DbExecutor, id: number, patch: MemberPatch): Promise<void> {
  const values: Updateable<MembersTable> = {};
  if (patch.name !== undefined) {
    values.name = patch.name;
  }
  if (patch.tierCode !== undefined) {
    values.tier_code = patch.tierCode;
  }
  if (Object.keys(values).length === 0) {
    return;
  }
  await db.updateTable('members').set(values).where('id', '=', id).execute();
}

export async function deleteMember(db: DbExecutor, id: number): Promise<void> {
  await db.deleteFrom('members').where('id', '=', id).execute();
}
