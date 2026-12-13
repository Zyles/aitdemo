import type { CreateMemberRequest, MemberDto, UpdateMemberRequest } from '@aitdemo/shared';
import type { DataScope } from '../../auth/scope.ts';
import { toDisplayId } from '../../db/id-mapping.ts';
import { constraintKind } from '../../db/sqlite-errors.ts';
import type { AppDb, DbExecutor } from '../../db/types.ts';
import { conflict, fieldError, notFound } from '../../errors.ts';
import { findTier } from '../tiers/tiers.repository.ts';
import { countTransactions } from '../transactions/transactions.repository.ts';
import {
  deleteMember,
  findMember,
  insertMember,
  listMembers,
  updateMember,
} from './members.repository.ts';

export interface MembersService {
  list(): Promise<MemberDto[]>;
  /** A MEMBER can read only their own member; any other ID is a 404, as if it did not exist. */
  get(id: number, scope: DataScope): Promise<MemberDto>;
  create(input: CreateMemberRequest): Promise<MemberDto>;
  update(id: number, input: UpdateMemberRequest): Promise<MemberDto>;
  delete(id: number): Promise<void>;
}

export interface MembersServiceOptions {
  /** Clock for `createdAt`. Tests may pin it. */
  readonly now?: () => Date;
}

function memberNotFound(id: number) {
  return notFound(`Member ${toDisplayId('member', id)} was not found`);
}

export async function requireMember(db: DbExecutor, id: number): Promise<MemberDto> {
  const member = await findMember(db, id);
  if (member === undefined) {
    throw memberNotFound(id);
  }
  return member;
}

/** An unknown tier in a member request body is a 400 on `tierCode`. */
async function assertTierExists(db: DbExecutor, tierCode: string): Promise<void> {
  if ((await findTier(db, tierCode)) === undefined) {
    throw fieldError('tierCode', `Tier ${tierCode} does not exist`);
  }
}

export function createMembersService(
  db: AppDb,
  options: MembersServiceOptions = {},
): MembersService {
  const now = options.now ?? (() => new Date());

  return {
    list: () => listMembers(db),

    get(id, scope) {
      if (scope.kind === 'MEMBER' && scope.memberId !== id) {
        return Promise.reject(memberNotFound(id));
      }
      return requireMember(db, id);
    },

    create(input) {
      return db.transaction().execute(async (trx) => {
        await assertTierExists(trx, input.tierCode);
        const id = await insertMember(trx, {
          name: input.name,
          tierCode: input.tierCode,
          createdAt: now().toISOString(),
        });
        return requireMember(trx, id);
      });
    },

    update(id, input) {
      return db.transaction().execute(async (trx) => {
        await requireMember(trx, id);
        if (input.tierCode !== undefined) {
          await assertTierExists(trx, input.tierCode);
        }
        // Changing the tier only affects transactions registered from now on.
        await updateMember(trx, id, input);
        return requireMember(trx, id);
      });
    },

    async delete(id) {
      await db.transaction().execute(async (trx) => {
        const member = await requireMember(trx, id);
        const count = await countTransactions(trx, { memberId: id });
        if (count > 0) {
          throw conflict(
            `Member ${member.id} has ${String(count)} transaction(s) and cannot be deleted`,
          );
        }
        try {
          await deleteMember(trx, id);
        } catch (error) {
          if (constraintKind(error) === 'foreignKey') {
            throw conflict(`Member ${member.id} is still referenced and cannot be deleted`);
          }
          throw error;
        }
      });
    },
  };
}
