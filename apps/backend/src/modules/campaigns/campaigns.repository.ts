import { type Campaign, parse } from '@aitdemo/shared';
import { Type } from 'typebox';
import { toDisplayId } from '../../db/id-mapping.ts';
import type { Updateable } from 'kysely';
import type { CampaignRow, CampaignsTable, DbExecutor } from '../../db/types.ts';

const storedTierCodesSchema = Type.Array(Type.String());

/** Parses the `tier_codes` JSON column. A corrupt value is a server error, not user input. */
export function parseTierCodes(json: string): string[] {
  const raw: unknown = JSON.parse(json);
  return parse(storedTierCodesSchema, raw);
}

/** Row to DTO. The integer ID becomes its display form (`1` -> `"C-001"`) here. */
export function toCampaign(row: CampaignRow): Campaign {
  return {
    id: toDisplayId('campaign', row.id),
    name: row.name,
    startDate: row.start_date,
    endDate: row.end_date,
    multiplierMilli: row.multiplier_milli,
    tierCodes: parseTierCodes(row.tier_codes),
    active: row.active === 1,
  };
}

export interface CampaignListFilter {
  /** Only active campaigns (used for points calculation). */
  readonly activeOnly?: boolean;
}

/** A campaign DTO together with its stored integer ID. */
export interface CampaignEntry {
  readonly key: number;
  readonly campaign: Campaign;
}

/** Campaigns in ID order, each with its integer key (the points calculation needs both). */
export async function listCampaignEntries(
  db: DbExecutor,
  filter: CampaignListFilter = {},
): Promise<CampaignEntry[]> {
  let builder = db.selectFrom('campaigns').selectAll();
  if (filter.activeOnly === true) {
    builder = builder.where('active', '=', 1);
  }
  const rows = await builder.orderBy('id').execute();
  return rows.map((row) => ({ key: row.id, campaign: toCampaign(row) }));
}

/** Campaigns in ID order. */
export async function listCampaigns(
  db: DbExecutor,
  filter: CampaignListFilter = {},
): Promise<Campaign[]> {
  return (await listCampaignEntries(db, filter)).map((entry) => entry.campaign);
}

export async function findCampaign(db: DbExecutor, id: number): Promise<Campaign | undefined> {
  const row = await db.selectFrom('campaigns').selectAll().where('id', '=', id).executeTakeFirst();
  return row === undefined ? undefined : toCampaign(row);
}

export type NewCampaign = Omit<Campaign, 'id'>;

/** Inserts a campaign; SQLite assigns the number (AUTOINCREMENT). Returns it. */
export async function insertCampaign(db: DbExecutor, campaign: NewCampaign): Promise<number> {
  const row = await db
    .insertInto('campaigns')
    .values({
      name: campaign.name,
      start_date: campaign.startDate,
      end_date: campaign.endDate,
      multiplier_milli: campaign.multiplierMilli,
      tier_codes: JSON.stringify(campaign.tierCodes),
      active: campaign.active ? 1 : 0,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

export interface CampaignPatch {
  readonly name?: string | undefined;
  readonly startDate?: string | undefined;
  readonly endDate?: string | undefined;
  readonly multiplierMilli?: number | undefined;
  readonly tierCodes?: readonly string[] | undefined;
  readonly active?: boolean | undefined;
}

export async function updateCampaign(
  db: DbExecutor,
  id: number,
  patch: CampaignPatch,
): Promise<void> {
  const values: Updateable<CampaignsTable> = {};
  if (patch.name !== undefined) {
    values.name = patch.name;
  }
  if (patch.startDate !== undefined) {
    values.start_date = patch.startDate;
  }
  if (patch.endDate !== undefined) {
    values.end_date = patch.endDate;
  }
  if (patch.multiplierMilli !== undefined) {
    values.multiplier_milli = patch.multiplierMilli;
  }
  if (patch.tierCodes !== undefined) {
    values.tier_codes = JSON.stringify(patch.tierCodes);
  }
  if (patch.active !== undefined) {
    values.active = patch.active ? 1 : 0;
  }
  if (Object.keys(values).length === 0) {
    return;
  }
  await db.updateTable('campaigns').set(values).where('id', '=', id).execute();
}

export async function deleteCampaign(db: DbExecutor, id: number): Promise<void> {
  await db.deleteFrom('campaigns').where('id', '=', id).execute();
}
