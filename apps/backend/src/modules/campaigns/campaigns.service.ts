import {
  CAMPAIGN_DATE_ORDER_MESSAGE,
  CAMPAIGN_TIERS_REQUIRED_MESSAGE,
  type Campaign,
  type CampaignDto,
  type CreateCampaignRequest,
  isValidCampaignDateRange,
  type UpdateCampaignRequest,
} from '@aitdemo/shared';
import type { DataScope } from '../../auth/scope.ts';
import { toDisplayId } from '../../db/id-mapping.ts';
import { constraintKind } from '../../db/sqlite-errors.ts';
import type { AppDb, DbExecutor } from '../../db/types.ts';
import { conflict, fieldError, notFound } from '../../errors.ts';
import { findMemberWithTier } from '../members/members.repository.ts';
import { listTiers } from '../tiers/tiers.repository.ts';
import { countTransactions } from '../transactions/transactions.repository.ts';
import {
  deleteCampaign,
  findCampaign,
  insertCampaign,
  listCampaigns,
  updateCampaign,
} from './campaigns.repository.ts';

export interface CampaignsService {
  /** Admins see every campaign. A member user sees active campaigns that list their tier. */
  list(scope: DataScope): Promise<CampaignDto[]>;
  /** Same visibility as `list`; a campaign the caller cannot see is a 404. */
  get(id: number, scope: DataScope): Promise<CampaignDto>;
  create(input: CreateCampaignRequest): Promise<CampaignDto>;
  update(id: number, input: UpdateCampaignRequest): Promise<CampaignDto>;
  delete(id: number): Promise<void>;
}

function campaignNotFound(id: number) {
  return notFound(`Campaign ${toDisplayId('campaign', id)} was not found`);
}

async function requireCampaign(db: DbExecutor, id: number): Promise<Campaign> {
  const campaign = await findCampaign(db, id);
  if (campaign === undefined) {
    throw campaignNotFound(id);
  }
  return campaign;
}

/**
 * Which campaigns a scope may see: everything for `ALL`; for a member, the active campaigns that
 * list the member's current tier (SPEC sections 12 and 17). Returns a predicate.
 */
export async function campaignVisibility(
  db: DbExecutor,
  scope: DataScope,
): Promise<(campaign: Campaign) => boolean> {
  if (scope.kind === 'ALL') {
    return () => true;
  }
  const member = await findMemberWithTier(db, scope.memberId);
  const tierCode = member?.tierCode;
  return (campaign) =>
    campaign.active && tierCode !== undefined && campaign.tierCodes.includes(tierCode);
}

/**
 * At least one tier, and every listed tier must exist: both are a 400 on `tierCodes`. The request
 * schema already rejects an empty list; this keeps the service safe for other callers (the seed).
 */
async function assertTiersExist(db: DbExecutor, tierCodes: readonly string[]): Promise<void> {
  if (tierCodes.length === 0) {
    throw fieldError('tierCodes', CAMPAIGN_TIERS_REQUIRED_MESSAGE);
  }
  const known = new Set((await listTiers(db)).map((tier) => tier.code));
  const unknown = tierCodes.filter((code) => !known.has(code));
  if (unknown.length > 0) {
    throw fieldError('tierCodes', `Unknown tier(s): ${unknown.join(', ')}`);
  }
}

export function createCampaignsService(db: AppDb): CampaignsService {
  return {
    async list(scope) {
      const [campaigns, visible] = await Promise.all([
        listCampaigns(db),
        campaignVisibility(db, scope),
      ]);
      return campaigns.filter(visible);
    },

    async get(id, scope) {
      const campaign = await requireCampaign(db, id);
      const visible = await campaignVisibility(db, scope);
      if (!visible(campaign)) {
        throw campaignNotFound(id);
      }
      return campaign;
    },

    create(input) {
      return db.transaction().execute(async (trx) => {
        await assertTiersExist(trx, input.tierCodes);
        const id = await insertCampaign(trx, {
          name: input.name,
          startDate: input.startDate,
          endDate: input.endDate,
          multiplierMilli: input.multiplierMilli,
          tierCodes: input.tierCodes,
          active: input.active ?? true,
        });
        return requireCampaign(trx, id);
      });
    },

    update(id, input) {
      return db.transaction().execute(async (trx) => {
        const current = await requireCampaign(trx, id);
        const merged = {
          startDate: input.startDate ?? current.startDate,
          endDate: input.endDate ?? current.endDate,
        };
        if (!isValidCampaignDateRange(merged)) {
          throw fieldError('endDate', CAMPAIGN_DATE_ORDER_MESSAGE);
        }
        if (input.tierCodes !== undefined) {
          await assertTiersExist(trx, input.tierCodes);
        }
        // Stored transactions keep their snapshot (campaign ID and multiplier); only
        // transactions registered from now on see the new dates, tiers or multiplier.
        await updateCampaign(trx, id, input);
        return requireCampaign(trx, id);
      });
    },

    async delete(id) {
      await db.transaction().execute(async (trx) => {
        const campaign = await requireCampaign(trx, id);
        const count = await countTransactions(trx, { campaignId: id });
        if (count > 0) {
          throw conflict(
            `Campaign ${campaign.id} was applied to ${String(count)} transaction(s) and cannot be deleted. Deactivate it instead.`,
          );
        }
        try {
          await deleteCampaign(trx, id);
        } catch (error) {
          if (constraintKind(error) === 'foreignKey') {
            throw conflict(`Campaign ${campaign.id} is still referenced and cannot be deleted`);
          }
          throw error;
        }
      });
    },
  };
}
