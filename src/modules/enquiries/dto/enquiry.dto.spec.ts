import { ArgumentMetadata } from '@nestjs/common';
import { createValidationPipe } from '../../../common/pipes/validation.pipe';
import { ValidationFailedException } from '../../../common/filters/all-exceptions.filter';
import { CreateEnquiryDto } from './enquiry.dto';

const pipe = createValidationPipe();
const meta: ArgumentMetadata = { type: 'body', metatype: CreateEnquiryDto };

const base = {
  creationMode: 'BUSINESS_DESCRIPTION',
  businessName: 'Acme',
  businessDescription: 'We roast single-origin coffee for home brewers.',
  industry: 'Food',
  customerName: 'Jane',
  customerEmail: '  JANE@Example.COM ',
  country: 'US',
  preferredContactMethod: 'EMAIL',
  consentGiven: true,
};

async function errorsFor(input: Record<string, unknown>): Promise<string[]> {
  try {
    await pipe.transform(input, meta);
    return [];
  } catch (e) {
    expect(e).toBeInstanceOf(ValidationFailedException);
    return (e as ValidationFailedException).errors.map((x) => x.field);
  }
}

describe('CreateEnquiryDto validation', () => {
  it('accepts a valid payload and normalises the email', async () => {
    const out = (await pipe.transform(base, meta)) as CreateEnquiryDto;
    expect(out.customerEmail).toBe('jane@example.com');
  });

  it('treats empty optional strings as absent', async () => {
    const out = (await pipe.transform({ ...base, productName: '   ', referenceUrl: '' }, meta)) as CreateEnquiryDto;
    expect(out.productName).toBeUndefined();
    expect(out.referenceUrl).toBeUndefined();
  });

  it.each([
    ['unknown field', { ...base, isAdmin: true }, 'isAdmin'],
    ['invalid email', { ...base, customerEmail: 'nope' }, 'customerEmail'],
    ['missing consent', { ...base, consentGiven: false }, 'consentGiven'],
    ['bad creation mode', { ...base, creationMode: 'MAGIC' }, 'creationMode'],
    ['website mode without website', { ...base, creationMode: 'BUSINESS_WEBSITE', businessDescription: undefined }, 'businessWebsite'],
    ['javascript: URL', { ...base, creationMode: 'BUSINESS_WEBSITE', businessWebsite: 'javascript:alert(1)' }, 'businessWebsite'],
    ['description mode with short text', { ...base, businessDescription: 'too short' }, 'businessDescription'],
    ['whatsapp preferred without number', { ...base, preferredContactMethod: 'WHATSAPP' }, 'whatsappNumber'],
    ['absurd duration', { ...base, videoDuration: 100000 }, 'videoDuration'],
    ['too many assets', { ...base, assets: Array.from({ length: 11 }, () => ({ publicId: 'a', fileName: 'a', assetType: 'OTHER' })) }, 'assets'],
    ['bad nested asset', { ...base, assets: [{ publicId: 'a', fileName: 'a', assetType: 'EXE' }] }, 'assets.0.assetType'],
  ])('rejects %s', async (_name, input, field) => {
    expect(await errorsFor(input as Record<string, unknown>)).toContain(field);
  });

  it('reports every problem at once, not just the first', async () => {
    const fields = await errorsFor({ ...base, customerEmail: 'x', industry: '', consentGiven: false });
    expect(fields).toEqual(expect.arrayContaining(['customerEmail', 'industry', 'consentGiven']));
  });
});
