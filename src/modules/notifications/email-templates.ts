import { ContactMessage, Enquiry, NotificationType, Package } from '@prisma/client';
import { escapeHtml as h } from '../../common/utils/redact';

type EnquiryWithPackage = Enquiry & { package: Package | null };

const wrap = (title: string, body: string) => `<!doctype html><html><body style="margin:0;background:#0b0b12;font-family:Arial,Helvetica,sans-serif;color:#e8e8f0">
<div style="max-width:560px;margin:0 auto;padding:32px 20px">
<div style="font-size:20px;font-weight:700;color:#fff">ReelPartner<span style="color:#a78bfa">.ai</span></div>
<div style="font-size:12px;color:#9a9ab0;margin-bottom:24px">Your AI Video Marketing Partner</div>
<div style="background:#151522;border:1px solid #26263a;border-radius:12px;padding:24px">
<h2 style="margin:0 0 16px;font-size:18px;color:#fff">${h(title)}</h2>${body}</div>
<div style="font-size:11px;color:#6d6d85;margin-top:20px">This is an automated message from ReelPartner.ai.</div>
</div></body></html>`;

const row = (k: string, v: string | number | null | undefined) =>
  v === null || v === undefined || v === '' ? '' : `<tr><td style="padding:4px 12px 4px 0;color:#9a9ab0;vertical-align:top">${h(k)}</td><td style="padding:4px 0;color:#fff">${h(String(v))}</td></tr>`;

export function buildEnquiryEmail(type: NotificationType, e: EnquiryWithPackage, adminUrl: string) {
  if (type === 'CUSTOMER_CONFIRMATION') {
    const subject = `We received your request - ${e.referenceNumber}`;
    const html = wrap(
      `Thanks, ${e.customerName.split(' ')[0]}!`,
      `<p style="line-height:1.6">We have received your video request for <b>${h(e.businessName)}</b>. Our team will review it and contact you${
        e.preferredContactMethod === 'WHATSAPP' ? ' on WhatsApp' : e.preferredContactMethod === 'EMAIL' ? ' by email' : ''
      } shortly.</p>
       <p style="line-height:1.6">Your reference number is <b style="color:#a78bfa;font-size:16px">${h(e.referenceNumber)}</b>. Please quote it in any correspondence.</p>`,
    );
    return { subject, html, text: `Thanks for your request. Your reference number is ${e.referenceNumber}.` };
  }
  const subject = `New enquiry ${e.referenceNumber} - ${e.businessName}`;
  const html = wrap(
    'New customer enquiry',
    `<table style="font-size:14px;border-collapse:collapse">
      ${row('Reference', e.referenceNumber)}${row('Customer', e.customerName)}${row('Email', e.customerEmail)}${row('WhatsApp', e.whatsappNumber)}
      ${row('Country', e.country)}${row('Business', e.businessName)}${row('Industry', e.industry)}${row('Mode', e.creationMode)}
      ${row('Package', e.package?.name)}${row('Preferred contact', e.preferredContactMethod)}
    </table>
    <p style="margin-top:20px"><a href="${h(`${adminUrl}/admin/enquiries/${e.id}`)}" style="background:#7c3aed;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open in admin</a></p>`,
  );
  return { subject, html, text: `New enquiry ${e.referenceNumber} from ${e.customerName} (${e.customerEmail}).`, replyTo: e.customerEmail };
}

export function buildContactEmail(m: ContactMessage, adminUrl: string) {
  const subject = `New contact message: ${m.subject}`;
  const html = wrap(
    'New contact message',
    `<table style="font-size:14px;border-collapse:collapse">${row('From', m.fullName)}${row('Email', m.email)}${row('Phone', m.phone)}${row('Company', m.companyName)}${row('Subject', m.subject)}</table>
     <p style="line-height:1.6;white-space:pre-wrap;margin-top:16px">${h(m.message)}</p>
     <p style="margin-top:20px"><a href="${h(`${adminUrl}/admin/messages`)}" style="background:#7c3aed;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">Open in admin</a></p>`,
  );
  return { subject, html, text: `${m.fullName} <${m.email}>: ${m.message}`, replyTo: m.email };
}
