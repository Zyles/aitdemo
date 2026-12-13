import {
  API_ERROR_CODES,
  campaignDtoSchema,
  dashboardDtoSchema,
  loginResponseSchema,
  meResponseSchema,
  campaignListResponseSchema,
  memberDtoSchema,
  memberListResponseSchema,
  pointsBreakdownDtoSchema,
  tierDtoSchema,
  tierListResponseSchema,
  transactionDtoSchema,
  transactionListResponseSchema,
  type AuthUser,
  type CampaignDto,
  type CreateCampaignRequest,
  type CreateMemberRequest,
  type CreateTierRequest,
  type CreateTransactionRequest,
  type DashboardDto,
  type LoginRequest,
  type MemberDto,
  type PointsBreakdownDto,
  type PointsPreviewRequest,
  type TierDto,
  type TransactionDto,
  type TransactionListQuery,
  type UpdateCampaignRequest,
  type UpdateMemberRequest,
  type UpdateTierRequest,
} from '@aitdemo/shared';
import { isApiError, requestJson, requestJsonWithResponse, requestVoid } from '@/api/client';

/** Typed functions for every endpoint in SPEC section 6. Responses are validated with the shared schemas. */

function segment(value: string): string {
  return encodeURIComponent(value);
}

// --- auth (SPEC 12) ---

/** Signs in; the server sets the session cookie. A wrong login throws a 401 ApiError. */
export async function login(request: LoginRequest): Promise<AuthUser> {
  const body = await requestJson('/auth/login', loginResponseSchema, {
    method: 'POST',
    body: request,
    ignoreUnauthorized: true,
  });
  return body.user;
}

/** Ends the session (always 204). */
export function logout(): Promise<void> {
  return requestVoid('/auth/logout', { method: 'POST', ignoreUnauthorized: true });
}

/** The signed-in user, or null when there is no valid session (401). */
export async function getCurrentUser(signal?: AbortSignal): Promise<AuthUser | null> {
  try {
    const body = await requestJson('/auth/me', meResponseSchema, {
      signal,
      ignoreUnauthorized: true,
    });
    return body.user;
  } catch (error) {
    if (isApiError(error) && error.code === API_ERROR_CODES.UNAUTHENTICATED) {
      return null;
    }
    throw error;
  }
}

// --- dashboard (SPEC 14) ---

export function getDashboard(signal?: AbortSignal): Promise<DashboardDto> {
  return requestJson('/dashboard', dashboardDtoSchema, { signal });
}

// --- tiers ---

export async function listTiers(signal?: AbortSignal): Promise<TierDto[]> {
  const body = await requestJson('/tiers', tierListResponseSchema, { signal });
  return body.items;
}

export function updateTier(code: string, request: UpdateTierRequest): Promise<TierDto> {
  return requestJson(`/tiers/${segment(code)}`, tierDtoSchema, { method: 'PATCH', body: request });
}

/** Adds a tier (ADMIN, SPEC 20.4). A code that exists is a 409 `Tier PLATINUM already exists`. */
export function createTier(request: CreateTierRequest): Promise<TierDto> {
  return requestJson('/tiers', tierDtoSchema, { method: 'POST', body: request });
}

// --- members ---

export async function listMembers(signal?: AbortSignal): Promise<MemberDto[]> {
  const body = await requestJson('/members', memberListResponseSchema, { signal });
  return body.items;
}

/** One member. A MEMBER user may read only their own member. */
export function getMember(id: string, signal?: AbortSignal): Promise<MemberDto> {
  return requestJson(`/members/${segment(id)}`, memberDtoSchema, { signal });
}

export function createMember(request: CreateMemberRequest): Promise<MemberDto> {
  return requestJson('/members', memberDtoSchema, { method: 'POST', body: request });
}

export function updateMember(id: string, request: UpdateMemberRequest): Promise<MemberDto> {
  return requestJson(`/members/${segment(id)}`, memberDtoSchema, {
    method: 'PATCH',
    body: request,
  });
}

export function deleteMember(id: string): Promise<void> {
  return requestVoid(`/members/${segment(id)}`, { method: 'DELETE' });
}

// --- campaigns ---

export async function listCampaigns(signal?: AbortSignal): Promise<CampaignDto[]> {
  const body = await requestJson('/campaigns', campaignListResponseSchema, { signal });
  return body.items;
}

export function createCampaign(request: CreateCampaignRequest): Promise<CampaignDto> {
  return requestJson('/campaigns', campaignDtoSchema, { method: 'POST', body: request });
}

export function updateCampaign(id: string, request: UpdateCampaignRequest): Promise<CampaignDto> {
  return requestJson(`/campaigns/${segment(id)}`, campaignDtoSchema, {
    method: 'PATCH',
    body: request,
  });
}

export function deleteCampaign(id: string): Promise<void> {
  return requestVoid(`/campaigns/${segment(id)}`, { method: 'DELETE' });
}

// --- transactions and points ---

export async function listTransactions(
  query: TransactionListQuery = {},
  signal?: AbortSignal,
): Promise<TransactionDto[]> {
  const body = await requestJson('/transactions', transactionListResponseSchema, {
    query: { memberId: query.memberId, dateFrom: query.dateFrom, dateTo: query.dateTo },
    signal,
  });
  return body.items;
}

/** The answer to `POST /transactions` (SPEC 22): the transaction, and whether it was a replay. */
export interface CreateTransactionResult {
  readonly transaction: TransactionDto;
  /**
   * True when the transaction ID had been registered before with the same details (HTTP 200 and
   * `Idempotent-Replayed: true`): the first transaction comes back and no points were added.
   */
  readonly replayed: boolean;
}

/** Name of the header that marks an idempotent replay of `POST /transactions`. */
export const IDEMPOTENT_REPLAYED_HEADER = 'Idempotent-Replayed';

export async function createTransaction(
  request: CreateTransactionRequest,
): Promise<CreateTransactionResult> {
  const { data, response } = await requestJsonWithResponse('/transactions', transactionDtoSchema, {
    method: 'POST',
    body: request,
  });
  return {
    transaction: data,
    replayed:
      response.status === 200 && response.headers.get(IDEMPOTENT_REPLAYED_HEADER) === 'true',
  };
}

export function previewPoints(
  request: PointsPreviewRequest,
  signal?: AbortSignal,
): Promise<PointsBreakdownDto> {
  return requestJson('/points/preview', pointsBreakdownDtoSchema, {
    method: 'POST',
    body: request,
    signal,
  });
}
