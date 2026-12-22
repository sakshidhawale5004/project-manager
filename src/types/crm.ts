export type CRMLeadStatus =
  | 'New'
  | 'Contacted'
  | 'Follow-up Scheduled'
  | 'Qualified'
  | 'Won'
  | 'Lost';

export type CRMLeadPriority = 'Hot' | 'Warm' | 'Cold';

export type CRMSequenceState = 'off' | 'active' | 'paused' | 'stopped' | 'done';

export type CRMCadence = 'standard' | 'enterprise' | 'whatsapp';

export interface CRMSequenceStep {
  stepNum: number;
  title: string;
  channel: 'WhatsApp' | 'Email';
  delayLabel: string;
  dueAt: string;
  status: 'Scheduled' | 'Sent';
  sentAt?: string | null;
  message: string;
}

export interface CRMLead {
  id: string;
  name: string;
  phone: string;
  email: string;
  company: string;
  source: string;
  service: string;
  priority: CRMLeadPriority;
  status: CRMLeadStatus;
  cadence: CRMCadence;
  followUpDate: string;
  seq: CRMSequenceState;
  replied: boolean;
  noAnswer?: number;
  lastOutcome?: string;
  isSample?: boolean;
  createdAt: string;
  steps: CRMSequenceStep[];
}

export interface CRMLogItem {
  time: string;
  text: string;
  type: 'info' | 'ocr' | 'auto' | 'success' | 'warn';
}

export interface CRMSettings {
  autoWelcome: boolean;
  autoHotOcr: boolean;
  autoEscalate: boolean;
  sendTime: string;
  skipSunday: boolean;
}

export interface CRMTemplates {
  step1: string;
  step2: string;
  step3: string;
}
