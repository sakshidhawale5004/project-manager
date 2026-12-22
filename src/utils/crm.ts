import {
  CRMCadence,
  CRMLead,
  CRMLogItem,
  CRMSequenceState,
  CRMSettings,
  CRMTemplates,
} from '../types/crm';

export const STORAGE_KEYS = {
  LEADS: 'autolead_crm_leads_v1',
  LOGS: 'autolead_crm_logs_v1',
  STATS: 'autolead_crm_stats_v1',
  SETTINGS: 'autolead_crm_settings_v1',
  TEMPLATES: 'autolead_crm_templates_v1',
  LAST_REMINDER: 'autolead_last_reminder',
};

export const DEFAULT_TEMPLATES: CRMTemplates = {
  step1:
    'Hi {{name}}, great connecting with you! Thanks for your interest in {{service}} for {{company}}. Sharing our quick overview deck here — let me know a good time to chat!',
  step2:
    'Hello {{name}}, following up on {{service}} at {{company}}. Teams like yours typically cut manual follow-up time by 70% in week one. Would you like a 10-minute tailored walkthrough?',
  step3:
    'Hi {{name}}, circling back with a custom proposal outline for {{company}}. Shall we lock in a brief 15-min call tomorrow to review next steps?',
};

export const DEFAULT_SETTINGS: CRMSettings = {
  autoWelcome: true,
  autoHotOcr: true,
  autoEscalate: true,
  sendTime: '10:00',
  skipSunday: true,
};

export const SAMPLE_PHONES = [
  '+91 98112 60491',
  '+91 98201 55319',
  '+91 99001 44280',
];

export interface SampleCardDef {
  name: string;
  title: string;
  company: string;
  phone: string;
  email: string;
  website: string;
  service: string;
  accent: string;
}

export const SAMPLE_CARDS: SampleCardDef[] = [
  {
    name: 'Rohan Kulkarni',
    title: 'VP of Engineering',
    company: 'Sahyadri Cloud Systems',
    phone: '+91 98224 71902',
    email: 'rohan.k@sahyadricloud.in',
    website: 'www.sahyadricloud.in',
    service: 'Cloud Automation & AI Ops',
    accent: '#4f46e5',
  },
  {
    name: 'Ananya Deshpande',
    title: 'Founder & CEO',
    company: 'Veritas FinTech Labs',
    phone: '+91 97650 33814',
    email: 'ananya@veritasfintech.com',
    website: 'www.veritasfintech.com',
    service: 'Enterprise CRM Integration',
    accent: '#0891b2',
  },
  {
    name: 'Vikramaditya Joshi',
    title: 'Director of Operations',
    company: 'Apex Precision Manufacturing',
    phone: '+91 94220 88412',
    email: 'v.joshi@apexprecision.co.in',
    website: 'www.apexprecision.co.in',
    service: 'Supply Chain Lead Automation',
    accent: '#059669',
  },
];

export const SEQ_LABELS: Record<CRMSequenceState, string> = {
  off: 'Not started',
  active: 'Running',
  paused: 'Paused',
  stopped: 'Stopped',
  done: 'Completed',
};

export const STEP_DAYS = [0, 1, 3];

export function formatShortTime(dateObj: Date): string {
  return dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function ymd(d: Date): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}

export function dateOffset(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return ymd(d);
}

export function workingDate(days: number, skipSunday: boolean): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  if (skipSunday && d.getDay() === 0) d.setDate(d.getDate() + 1);
  return ymd(d);
}

export function isClosed(lead: CRMLead): boolean {
  return lead.status === 'Won' || lead.status === 'Lost';
}

export function canRun(lead: CRMLead): boolean {
  return !isClosed(lead) && lead.seq !== 'paused' && lead.seq !== 'stopped';
}

export function isDue(lead: CRMLead): boolean {
  if (isClosed(lead) || lead.seq === 'paused') return false;
  return !!lead.followUpDate && lead.followUpDate <= ymd(new Date());
}

export function needsCall(lead: CRMLead, settings: CRMSettings): boolean {
  if (!settings.autoEscalate || isClosed(lead) || lead.replied || lead.seq === 'paused') {
    return false;
  }
  if ((lead.noAnswer || 0) >= 2) return false;
  const sent = lead.steps.filter((s) => s.status === 'Sent');
  if (sent.length < 2) return false;
  const last = Math.max(...sent.map((s) => new Date(s.sentAt || s.dueAt).getTime()));
  return Date.now() - last >= 48 * 3600000;
}

export function leadScore(lead: CRMLead, settings: CRMSettings): number {
  const baseMap = { Hot: 50, Warm: 30, Cold: 10 };
  let score = baseMap[lead.priority] || 10;
  if (lead.replied) score += 25;
  if (lead.status === 'Qualified') score += 15;
  if (needsCall(lead, settings)) score += 10;
  return Math.min(score, 100);
}

export type FollowUpBucket = 'none' | 'overdue' | 'today' | 'tomorrow' | 'week' | 'later';

export function followUpInfo(lead: CRMLead): {
  bucket: FollowUpBucket;
  label: string;
  tone: 'muted' | 'danger' | 'warn' | 'info' | 'default';
} {
  const d = lead.followUpDate;
  if (!d) return { bucket: 'none', label: 'No follow-up date set', tone: 'muted' };
  const today = ymd(new Date());
  const pretty = new Date(`${d}T00:00:00`).toLocaleDateString([], {
    day: 'numeric',
    month: 'short',
  });
  if (d < today) return { bucket: 'overdue', label: `Overdue since ${pretty}`, tone: 'danger' };
  if (d === today) return { bucket: 'today', label: 'Follow up today', tone: 'warn' };
  if (d === dateOffset(1)) return { bucket: 'tomorrow', label: 'Follow up tomorrow', tone: 'info' };
  const diff = Math.round(
    (new Date(`${d}T00:00:00`).getTime() - new Date(`${today}T00:00:00`).getTime()) / 86400000
  );
  return {
    bucket: diff <= 7 ? 'week' : 'later',
    label: `Follow up ${pretty}`,
    tone: 'default',
  };
}

export function alignNextStep(lead: CRMLead, sendTime: string): void {
  const next = lead.steps.find((s) => s.status === 'Scheduled');
  if (next && lead.followUpDate) {
    next.dueAt = new Date(`${lead.followUpDate}T${sendTime || '10:00'}:00`).toISOString();
  }
}

export function scheduleNext(
  lead: CRMLead,
  settings: CRMSettings,
  preferredDate?: string
): void {
  const i = lead.steps.findIndex((s) => s.status === 'Scheduled');
  if (i === -1) {
    lead.seq = 'done';
    lead.followUpDate = workingDate(7, settings.skipSunday);
    return;
  }
  const gap = i > 0 ? Math.max(1, (STEP_DAYS[i] || i) - (STEP_DAYS[i - 1] || 0)) : 1;
  lead.followUpDate =
    preferredDate && preferredDate > ymd(new Date())
      ? preferredDate
      : workingDate(gap, settings.skipSunday);
  alignNextStep(lead, settings.sendTime);
}

export function compileTemplate(
  templateStr: string,
  vars: { name?: string; company?: string; service?: string }
): string {
  return (templateStr || '')
    .replace(/\{\{name\}\}/gi, vars.name || 'there')
    .replace(/\{\{company\}\}/gi, vars.company || 'your team')
    .replace(/\{\{service\}\}/gi, vars.service || 'our solution');
}

export function normalizePhoneForWA(phone: string): string {
  let d = (phone || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d;
}

export function buildWhatsAppUrl(phone: string, message: string): string {
  const digits = normalizePhoneForWA(phone);
  const encodedText = encodeURIComponent(message || '');
  return digits
    ? `https://wa.me/${digits}?text=${encodedText}`
    : `https://wa.me/?text=${encodedText}`;
}

export function buildMailtoUrl(email: string, subject: string, body: string): string {
  return `mailto:${encodeURIComponent(email || '')}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;
}

export function getCadenceConfig(cadence: CRMCadence): Array<{
  title: string;
  channel: 'WhatsApp' | 'Email';
  delayLabel: string;
  delayMs: number;
}> {
  if (cadence === 'enterprise') {
    return [
      { title: 'Executive Intro & Deck', channel: 'WhatsApp', delayLabel: 'Immediate', delayMs: 0 },
      {
        title: '24h Architecture & ROI Brief',
        channel: 'Email',
        delayLabel: '+24 Hours',
        delayMs: 24 * 3600000,
      },
      {
        title: '3-Day Discovery Call Nudge',
        channel: 'WhatsApp',
        delayLabel: '+3 Days',
        delayMs: 72 * 3600000,
      },
    ];
  }
  if (cadence === 'whatsapp') {
    return [
      { title: 'Instant WhatsApp Welcome', channel: 'WhatsApp', delayLabel: 'Immediate', delayMs: 0 },
      {
        title: '24h Quick Demo Video Link',
        channel: 'WhatsApp',
        delayLabel: '+24 Hours',
        delayMs: 24 * 3600000,
      },
      {
        title: '3-Day Direct Offer Check-In',
        channel: 'WhatsApp',
        delayLabel: '+3 Days',
        delayMs: 72 * 3600000,
      },
    ];
  }
  return [
    { title: 'Instant Welcome Drip', channel: 'WhatsApp', delayLabel: 'Immediate', delayMs: 0 },
    {
      title: '24h Value & Case Study',
      channel: 'Email',
      delayLabel: '+24 Hours',
      delayMs: 24 * 3600000,
    },
    {
      title: '3-Day Proposal Follow-Up',
      channel: 'WhatsApp',
      delayLabel: '+3 Days',
      delayMs: 72 * 3600000,
    },
  ];
}

export function isSampleLead(lead: CRMLead): boolean {
  return !!lead.isSample || SAMPLE_PHONES.includes(lead.phone);
}

export function checkInMessage(lead: CRMLead): string {
  return compileTemplate(
    'Hi {{name}}, just checking in about {{service}} for {{company}}. Is there anything I can help with?',
    lead
  );
}

export function currentMessageFor(lead: CRMLead): string {
  const step =
    lead.steps.find((s) => s.status === 'Scheduled') || lead.steps[lead.steps.length - 1];
  return step ? step.message : checkInMessage(lead);
}

export function prepareImageForOCR(src: string, maxSide = 1800): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      const ctx = c.getContext('2d');
      if (!ctx) {
        resolve(src);
        return;
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.92));
    };
    img.onerror = () => resolve(src);
    img.src = src;
  });
}

export function generateSampleCardDataUrl(index: number): {
  dataUrl: string;
  card: SampleCardDef;
} {
  const card = SAMPLE_CARDS[index % SAMPLE_CARDS.length];
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 440;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = card.accent;
    ctx.fillRect(0, 0, 26, canvas.height);

    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(26, 0, canvas.width - 26, 125);

    ctx.fillStyle = card.accent;
    ctx.font = 'bold 26px Arial, sans-serif';
    ctx.fillText(card.company.toUpperCase(), 64, 68);

    ctx.fillStyle = '#64748b';
    ctx.font = '18px Arial, sans-serif';
    ctx.fillText(card.service, 64, 100);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 36px Arial, sans-serif';
    ctx.fillText(card.name, 64, 195);

    ctx.fillStyle = '#334155';
    ctx.font = '600 22px Arial, sans-serif';
    ctx.fillText(card.title, 64, 232);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(64, 262);
    ctx.lineTo(680, 262);
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    ctx.font = '21px Arial, sans-serif';
    ctx.fillText(`Phone: ${card.phone}`, 64, 308);
    ctx.fillText(`Email: ${card.email}`, 64, 348);
    ctx.fillText(`Web: ${card.website}`, 64, 388);
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    card,
  };
}

export interface ParsedOCRFields {
  name: string;
  phone: string;
  email: string;
  company: string;
  service: string;
  website: string;
  jobTitle: string;
  isExecutive: boolean;
}

export function parseOCRText(rawText: string): ParsedOCRFields {
  const lines = rawText
    .split('\n')
    .map((l) => l.replace(/^[|•\-–—*]+/, '').trim())
    .filter((l) => l.length > 1);

  const emailMatch = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const email = emailMatch ? emailMatch[0].toLowerCase() : '';

  const phoneMatch =
    rawText.match(/(?:\+?91[\s.-]?)?[6-9]\d{4}[\s.-]?\d{5}/) ||
    rawText.match(/(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?)?\d{3,5}[\s.-]?\d{4,5}/);
  let phone = phoneMatch ? phoneMatch[0].replace(/[^\d+]/g, '') : '';
  if (phone && !phone.startsWith('+')) {
    if (phone.length === 10) phone = '+91 ' + phone.slice(0, 5) + ' ' + phone.slice(5);
  } else if (phone.startsWith('+91') && phone.length === 13) {
    phone = '+91 ' + phone.slice(3, 8) + ' ' + phone.slice(8);
  }

  const webMatch = rawText.match(
    /(?:https?:\/\/)?(?:www\.)?[a-zA-Z0-9-]+\.[a-zA-Z]{2,}(?:\.[a-zA-Z]{2,})?/g
  );
  const website = webMatch ? webMatch.find((w) => !w.includes('@')) || '' : '';

  const titleKeywords =
    /(ceo|cto|cfo|coo|founder|co-founder|director|vp|vice president|manager|head|lead|engineer|consultant|partner|president|owner)/i;
  let jobTitle = '';
  for (const line of lines) {
    if (titleKeywords.test(line) && !line.includes('@') && line.length < 55) {
      jobTitle = line.replace(/^(title|role)\s*:\s*/i, '').trim();
      break;
    }
  }

  const companyKeywords =
    /(systems|labs|solutions|technologies|tech|group|inc|ltd|pvt|corp|enterprise|logistics|fintech|manufacturing|cloud|studio|agency|consulting|global|india)/i;
  let company = '';
  for (const line of lines) {
    if (
      companyKeywords.test(line) &&
      !line.includes('@') &&
      !line.toLowerCase().startsWith('www.') &&
      !line.toLowerCase().startsWith('web:')
    ) {
      company = line.replace(/^(company|org)\s*:\s*/i, '').trim();
      break;
    }
  }
  if (!company && email) {
    const domainPart = email.split('@')[1].split('.')[0];
    if (!['gmail', 'yahoo', 'outlook', 'hotmail'].includes(domainPart)) {
      company = domainPart.charAt(0).toUpperCase() + domainPart.slice(1);
    }
  }

  let name = '';
  for (const line of lines) {
    const cleaned = line.replace(/^(name)\s*:\s*/i, '').trim();
    if (
      cleaned.includes('@') ||
      /\d{4,}/.test(cleaned) ||
      cleaned.toLowerCase().startsWith('www.') ||
      cleaned.toLowerCase().startsWith('web:') ||
      cleaned.toLowerCase().startsWith('phone:') ||
      cleaned.toLowerCase().startsWith('email:') ||
      cleaned === company ||
      cleaned === jobTitle
    ) {
      continue;
    }
    const words = cleaned.split(/\s+/);
    if (words.length >= 2 && words.length <= 4 && /^[A-Za-z.\s]+$/.test(cleaned)) {
      name = cleaned;
      break;
    }
  }

  let serviceTag = '';
  for (const line of lines) {
    if (
      line !== name &&
      line !== company &&
      line !== jobTitle &&
      !line.includes('@') &&
      !/\d{5,}/.test(line) &&
      !line.toLowerCase().includes('www.') &&
      !line.toLowerCase().startsWith('web:')
    ) {
      serviceTag = line;
      break;
    }
  }

  const service =
    [serviceTag, jobTitle].filter(Boolean).join(' • ') ||
    (website ? `Inbound Inquiry (${website})` : '');

  const isExecutive = /(ceo|founder|vp|director|president|owner)/i.test(jobTitle);

  return { name, phone, email, company, service, website, jobTitle, isExecutive };
}

export function migrateCRMLeads(leads: CRMLead[]): CRMLead[] {
  return leads.map((lead) => {
    if (lead.seq) return lead;
    const sent = lead.steps.some((s) => s.status === 'Sent');
    const pending = lead.steps.some((s) => s.status === 'Scheduled');
    const seq: CRMSequenceState = isClosed(lead)
      ? 'stopped'
      : !pending
      ? 'done'
      : sent || lead.status !== 'New'
      ? 'active'
      : 'off';
    return { ...lead, seq, replied: !!lead.replied };
  });
}

export function createSeedCRMData(): {
  leads: CRMLead[];
  logs: CRMLogItem[];
  ocrScansCount: number;
} {
  const now = Date.now();
  const leads: CRMLead[] = [
    {
      id: `lead-${now - 3600000}`,
      name: 'Priya Nair',
      phone: '+91 98112 60491',
      email: 'priya.nair@kinetixretail.in',
      company: 'Kinetix Retail Group',
      source: 'OCR Card Scan',
      service: 'Omnichannel WhatsApp Drip',
      priority: 'Hot',
      status: 'Follow-up Scheduled',
      cadence: 'standard',
      followUpDate: dateOffset(1),
      seq: 'active',
      replied: false,
      isSample: true,
      createdAt: new Date(now - 7200000).toISOString(),
      steps: [
        {
          stepNum: 1,
          title: 'Instant Welcome Drip',
          channel: 'WhatsApp',
          delayLabel: 'Immediate',
          dueAt: new Date(now - 7190000).toISOString(),
          status: 'Sent',
          sentAt: new Date(now - 7190000).toISOString(),
          message: compileTemplate(DEFAULT_TEMPLATES.step1, {
            name: 'Priya Nair',
            company: 'Kinetix Retail Group',
            service: 'Omnichannel WhatsApp Drip',
          }),
        },
        {
          stepNum: 2,
          title: '24h Case Study Follow-Up',
          channel: 'Email',
          delayLabel: '+24 Hours',
          dueAt: new Date(now + 18 * 3600000).toISOString(),
          status: 'Scheduled',
          message: compileTemplate(DEFAULT_TEMPLATES.step2, {
            name: 'Priya Nair',
            company: 'Kinetix Retail Group',
            service: 'Omnichannel WhatsApp Drip',
          }),
        },
        {
          stepNum: 3,
          title: '3-Day Proposal & Call Nudge',
          channel: 'WhatsApp',
          delayLabel: '+3 Days',
          dueAt: new Date(now + 66 * 3600000).toISOString(),
          status: 'Scheduled',
          message: compileTemplate(DEFAULT_TEMPLATES.step3, {
            name: 'Priya Nair',
            company: 'Kinetix Retail Group',
            service: 'Omnichannel WhatsApp Drip',
          }),
        },
      ],
    },
    {
      id: `lead-${now - 1800000}`,
      name: 'Siddharth Malhotra',
      phone: '+91 98201 55319',
      email: 'siddharth@auroramedtech.com',
      company: 'Aurora MedTech',
      source: 'OCR Card Scan',
      service: 'Enterprise B2B Pipeline',
      priority: 'Warm',
      status: 'Qualified',
      cadence: 'enterprise',
      followUpDate: dateOffset(2),
      seq: 'active',
      replied: false,
      isSample: true,
      createdAt: new Date(now - 86400000).toISOString(),
      steps: [
        {
          stepNum: 1,
          title: 'Executive Intro Message',
          channel: 'WhatsApp',
          delayLabel: 'Immediate',
          dueAt: new Date(now - 86300000).toISOString(),
          status: 'Sent',
          sentAt: new Date(now - 86300000).toISOString(),
          message: compileTemplate(DEFAULT_TEMPLATES.step1, {
            name: 'Siddharth Malhotra',
            company: 'Aurora MedTech',
            service: 'Enterprise B2B Pipeline',
          }),
        },
        {
          stepNum: 2,
          title: 'ROI & Architecture Brief',
          channel: 'Email',
          delayLabel: '+24 Hours',
          dueAt: new Date(now - 1200000).toISOString(),
          status: 'Sent',
          sentAt: new Date(now - 1200000).toISOString(),
          message: compileTemplate(DEFAULT_TEMPLATES.step2, {
            name: 'Siddharth Malhotra',
            company: 'Aurora MedTech',
            service: 'Enterprise B2B Pipeline',
          }),
        },
        {
          stepNum: 3,
          title: 'Custom Proposal Review',
          channel: 'WhatsApp',
          delayLabel: '+3 Days',
          dueAt: new Date(now + 48 * 3600000).toISOString(),
          status: 'Scheduled',
          message: compileTemplate(DEFAULT_TEMPLATES.step3, {
            name: 'Siddharth Malhotra',
            company: 'Aurora MedTech',
            service: 'Enterprise B2B Pipeline',
          }),
        },
      ],
    },
    {
      id: `lead-${now - 900000}`,
      name: 'Meera Krishnan',
      phone: '+91 99001 44280',
      email: 'meera@greenleaflogistics.in',
      company: 'GreenLeaf Logistics',
      source: 'Website Inbound',
      service: 'Fleet CRM Automation',
      priority: 'Hot',
      status: 'Won',
      cadence: 'whatsapp',
      followUpDate: '',
      seq: 'stopped',
      replied: true,
      isSample: true,
      createdAt: new Date(now - 172800000).toISOString(),
      steps: [
        {
          stepNum: 1,
          title: 'Instant WhatsApp Greeting',
          channel: 'WhatsApp',
          delayLabel: 'Immediate',
          dueAt: new Date(now - 172700000).toISOString(),
          status: 'Sent',
          sentAt: new Date(now - 172700000).toISOString(),
          message: compileTemplate(DEFAULT_TEMPLATES.step1, {
            name: 'Meera Krishnan',
            company: 'GreenLeaf Logistics',
            service: 'Fleet CRM Automation',
          }),
        },
        {
          stepNum: 2,
          title: 'Demo Booking Link',
          channel: 'WhatsApp',
          delayLabel: '+24 Hours',
          dueAt: new Date(now - 86400000).toISOString(),
          status: 'Sent',
          sentAt: new Date(now - 86400000).toISOString(),
          message: compileTemplate(DEFAULT_TEMPLATES.step2, {
            name: 'Meera Krishnan',
            company: 'GreenLeaf Logistics',
            service: 'Fleet CRM Automation',
          }),
        },
        {
          stepNum: 3,
          title: 'Onboarding Kickoff',
          channel: 'Email',
          delayLabel: '+3 Days',
          dueAt: new Date(now - 3600000).toISOString(),
          status: 'Sent',
          sentAt: new Date(now - 3600000).toISOString(),
          message: compileTemplate(DEFAULT_TEMPLATES.step3, {
            name: 'Meera Krishnan',
            company: 'GreenLeaf Logistics',
            service: 'Fleet CRM Automation',
          }),
        },
      ],
    },
  ];

  const logs: CRMLogItem[] = [
    {
      time: formatShortTime(new Date(now - 7190000)),
      text: 'OCR Card Scan parsed Priya Nair (Kinetix Retail Group)',
      type: 'ocr',
    },
    {
      time: formatShortTime(new Date(now - 7185000)),
      text: 'Auto-dispatched Step 1 WhatsApp Welcome to Priya Nair',
      type: 'auto',
    },
    {
      time: formatShortTime(new Date(now - 1200000)),
      text: 'Executed Step 2 Email Follow-up for Siddharth Malhotra',
      type: 'auto',
    },
    {
      time: formatShortTime(new Date(now - 3600000)),
      text: 'Lead Meera Krishnan marked as WON after 3-step drip',
      type: 'success',
    },
  ];

  return { leads, logs, ocrScansCount: 2 };
}

export function exportCRMLeadsCSV(leads: CRMLead[]): boolean {
  if (!leads.length) return false;
  const headers = [
    'ID',
    'Name',
    'Phone',
    'Email',
    'Company',
    'Source',
    'Service',
    'Priority',
    'Status',
    'Steps Sent',
    'Created At',
    'Next Follow-up',
    'Sequence',
    'Last Outcome',
  ];
  const esc = (v?: string) => `"${String(v || '').replace(/"/g, '""')}"`;
  const rows = leads.map((l) => [
    l.id,
    esc(l.name),
    esc(l.phone),
    esc(l.email),
    esc(l.company),
    esc(l.source),
    esc(l.service),
    l.priority,
    l.status,
    `${l.steps.filter((s) => s.status === 'Sent').length}/${l.steps.length}`,
    l.createdAt,
    l.followUpDate || '',
    SEQ_LABELS[l.seq] || 'Not started',
    esc(l.lastOutcome),
  ]);

  const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `autolead_crm_export_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
  return true;
}

export function exportCRMCalendarICS(leads: CRMLead[], sendTime: string): number {
  const today = ymd(new Date());
  const realLeads = leads.filter(
    (l) => !isClosed(l) && l.seq !== 'paused' && l.followUpDate && !isSampleLead(l)
  );
  if (!realLeads.length) return 0;

  const esc = (t: string) =>
    String(t).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const stamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const time = (sendTime || '10:00').replace(':', '') + '00';

  const events = realLeads.map((l) => {
    const date = (l.followUpDate < today ? today : l.followUpDate).replace(/-/g, '');
    return [
      'BEGIN:VEVENT',
      `UID:${l.id}@autolead`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${date}T${time}`,
      'DURATION:PT15M',
      `SUMMARY:${esc(`Follow up: ${l.name} (${l.company})`)}`,
      `DESCRIPTION:${esc(`${l.phone} - ${l.service}`)}`,
      'BEGIN:VALARM',
      'TRIGGER:PT0M',
      'ACTION:DISPLAY',
      'DESCRIPTION:Follow-up due',
      'END:VALARM',
      'END:VEVENT',
    ].join('\r\n');
  });

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//AutoLead//CRM//EN',
    ...events,
    'END:VCALENDAR',
  ].join('\r\n');
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'autolead_followups.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return realLeads.length;
}
