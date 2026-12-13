import { describe, expect, it } from 'vite-plus/test';
import { formErrors, parse } from '@/test/form-schema';
import {
  campaignFormDefaults,
  type CampaignFormValues,
  validateCampaignForm,
} from '@/pages/campaigns/campaign-form-schema';

const base: CampaignFormValues = {
  name: 'Spring boost',
  startDate: '2026-04-01',
  endDate: '2026-04-30',
  multiplier: '2',
  tierCodes: ['GOLD'],
  active: true,
};

function errorsFor(values: CampaignFormValues) {
  const result = validateCampaignForm(values);
  return result.ok ? {} : result.error;
}

function multiplierErrors(multiplier: string): string[] {
  return formErrors(validateCampaignForm, { ...base, multiplier });
}

describe('validateCampaignForm', () => {
  it.each([
    ['2', 2000],
    ['1.5', 1500],
    ['1', 1000],
    ['1.25', 1250],
    ['3.125', 3125],
    [' 2 ', 2000],
  ])('converts the multiplier %j to %i milli', (multiplier, milli) => {
    const result = parse(validateCampaignForm, { ...base, multiplier });
    expect(result.multiplierMilli).toBe(milli);
    expect(result).not.toHaveProperty('multiplier');
  });

  it.each([
    ['', 'Multiplier is required'],
    ['abc', 'Multiplier must be a number such as 1.5 (at most 3 decimals)'],
    ['1,5', 'Multiplier must be a number such as 1.5 (at most 3 decimals)'],
    ['1.2345', 'Multiplier must be a number such as 1.5 (at most 3 decimals)'],
    ['-2', 'Multiplier must be a number such as 1.5 (at most 3 decimals)'],
    ['0.5', 'Multiplier must be at least 1'],
    ['101', 'Multiplier must be at most 100'],
  ])('rejects the multiplier %j', (multiplier, message) => {
    expect(multiplierErrors(multiplier)).toEqual([message]);
  });

  it('outputs a CreateCampaignRequest', () => {
    expect(parse(validateCampaignForm, { ...base, active: false })).toEqual({
      name: 'Spring boost',
      startDate: '2026-04-01',
      endDate: '2026-04-30',
      multiplierMilli: 2000,
      tierCodes: ['GOLD'],
      active: false,
    });
  });

  it('rejects an end date before the start date and empty dates', () => {
    expect(validateCampaignForm({ ...base, endDate: '2026-03-31' }).ok).toBe(false);
    expect(errorsFor({ ...base, endDate: '2026-03-31' })).toEqual({
      endDate: ['End date must be on or after the start date'],
    });

    expect(errorsFor({ ...base, startDate: '' })).toEqual({ startDate: ['Date is required'] });
    expect(errorsFor({ ...base, endDate: '' })['endDate']?.[0]).toBe('Date is required');
  });

  it('requires at least one named tier (no "empty means every tier")', () => {
    expect(errorsFor({ ...base, tierCodes: [] })).toEqual({
      tierCodes: ['Select at least one tier'],
    });
    expect(Object.keys(errorsFor({ ...base, tierCodes: ['GOLD', 'GOLD'] }))).toEqual(['tierCodes']);
    expect(
      parse(validateCampaignForm, { ...base, tierCodes: ['SILVER', 'GOLD'] }).tierCodes,
    ).toEqual(['SILVER', 'GOLD']);
  });

  it('starts a new campaign with no tier ticked', () => {
    expect(campaignFormDefaults().tierCodes).toEqual([]);
  });

  it('turns a stored campaign back into form values', () => {
    expect(
      campaignFormDefaults({
        id: 'C-001',
        name: 'Gold March',
        startDate: '2026-03-01',
        endDate: '2026-03-31',
        multiplierMilli: 1500,
        tierCodes: ['GOLD'],
        active: true,
      }),
    ).toEqual({
      name: 'Gold March',
      startDate: '2026-03-01',
      endDate: '2026-03-31',
      multiplier: '1.5',
      tierCodes: ['GOLD'],
      active: true,
    });
    expect(campaignFormDefaults().multiplier).toBe('2');
  });
});
