import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Tesseract from 'tesseract.js';
import {
  Bell,
  Calendar,
  CalendarPlus,
  Camera,
  Check,
  CheckCheck,
  Clock,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  List,
  Mail,
  MessageCircle,
  Pause,
  Phone,
  Play,
  RotateCcw,
  ScanLine,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
  Zap,
  Columns3,
  Activity,
} from 'lucide-react';
import {
  CRMCadence,
  CRMLead,
  CRMLeadPriority,
  CRMLeadStatus,
  CRMLogItem,
  CRMSequenceState,
  CRMSettings,
  CRMTemplates,
} from '../types/crm';
import {
  DEFAULT_SETTINGS,
  DEFAULT_TEMPLATES,
  SEQ_LABELS,
  STORAGE_KEYS,
  alignNextStep,
  buildMailtoUrl,
  buildWhatsAppUrl,
  canRun,
  checkInMessage,
  compileTemplate,
  createSeedCRMData,
  currentMessageFor,
  dateOffset,
  exportCRMCalendarICS,
  exportCRMLeadsCSV,
  followUpInfo,
  formatShortTime,
  generateSampleCardDataUrl,
  getCadenceConfig,
  isClosed,
  isDue,
  isSampleLead,
  leadScore,
  migrateCRMLeads,
  needsCall,
  normalizePhoneForWA,
  parseOCRText,
  prepareImageForOCR,
  scheduleNext,
  workingDate,
  ymd,
} from '../utils/crm';

interface LeadCRMPanelProps {
  onDueCountChange?: (count: number) => void;
}

interface ToastItem {
  id: number;
  message: string;
  type: 'success' | 'error' | 'info';
}

interface BulkState {
  ids: string[];
  done: Record<string, 'sent' | 'sample'>;
  mode: 'step' | 'custom';
  customMsg: string;
  followUpOverride: string;
}

const STAGES: CRMLeadStatus[] = [
  'New',
  'Contacted',
  'Follow-up Scheduled',
  'Qualified',
  'Won',
  'Lost',
];

const OUTCOME_RULES: Record<
  string,
  {
    label: string;
    status?: CRMLeadStatus;
    seq?: CRMSequenceState;
    days: number | null;
    priority?: CRMLeadPriority;
    replied?: boolean;
  }
> = {
  replied: {
    label: 'Replied',
    status: 'Contacted',
    seq: 'stopped',
    days: 1,
    priority: 'Hot',
    replied: true,
  },
  interested: {
    label: 'Interested',
    status: 'Qualified',
    seq: 'stopped',
    days: 2,
    priority: 'Hot',
    replied: true,
  },
  noanswer: { label: 'No answer', days: 1 },
  later: { label: 'Call next week', days: 7 },
  won: { label: 'Won', status: 'Won', seq: 'stopped', days: null, replied: true },
  lost: { label: 'Not interested', status: 'Lost', seq: 'stopped', days: null, replied: true },
};

const priorityTextClass = (priority: CRMLeadPriority) => {
  if (priority === 'Hot') {
    return 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70';
  }
  if (priority === 'Warm') {
    return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70';
  }
  return 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70';
};

const statusBadgeClass = (status: CRMLeadStatus) => {
  switch (status) {
    case 'Contacted':
      return 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70';
    case 'Follow-up Scheduled':
      return 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70';
    case 'Qualified':
      return 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800/70';
    case 'Won':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70';
    case 'Lost':
      return 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
};

const followUpToneClass = (tone: 'muted' | 'danger' | 'warn' | 'info' | 'default') => {
  switch (tone) {
    case 'danger':
      return 'text-rose-600 dark:text-rose-400 font-semibold';
    case 'warn':
      return 'text-amber-600 dark:text-amber-400 font-semibold';
    case 'info':
      return 'text-indigo-600 dark:text-indigo-400 font-medium';
    case 'muted':
      return 'text-slate-400 dark:text-slate-500';
    default:
      return 'text-slate-600 dark:text-slate-300';
  }
};

export const LeadCRMPanel: React.FC<LeadCRMPanelProps> = ({ onDueCountChange }) => {
  // Persisted CRM state
  const [leads, setLeads] = useState<CRMLead[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LEADS);
      if (raw) return migrateCRMLeads(JSON.parse(raw));
    } catch {
      // fall through to seed
    }
    return createSeedCRMData().leads;
  });

  const [logs, setLogs] = useState<CRMLogItem[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.LOGS);
      if (raw) return JSON.parse(raw);
    } catch {
      // fall through to seed
    }
    return createSeedCRMData().logs;
  });

  const [ocrScansCount, setOcrScansCount] = useState<number>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.STATS);
      if (raw) {
        const parsed = JSON.parse(raw);
        return typeof parsed.ocrScansCount === 'number' ? parsed.ocrScansCount : 2;
      }
    } catch {
      // ignore
    }
    return 2;
  });

  const [settings, setSettings] = useState<CRMSettings>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    return { ...DEFAULT_SETTINGS };
  });

  const [templates, setTemplates] = useState<CRMTemplates>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.TEMPLATES);
      if (raw) return { ...DEFAULT_TEMPLATES, ...JSON.parse(raw) };
    } catch {
      // ignore
    }
    return { ...DEFAULT_TEMPLATES };
  });

  // Template drafts for Rules tab
  const [draftTemplates, setDraftTemplates] = useState<CRMTemplates>(templates);

  // UI view state
  const [activeSubTab, setActiveSubTab] = useState<'workspace' | 'rules'>('workspace');
  const [pipelineView, setPipelineView] = useState<'list' | 'kanban'>('list');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | CRMLeadStatus>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<'ALL' | CRMLeadPriority>('ALL');
  const [followFilter, setFollowFilter] = useState<
    'ALL' | 'DUE' | 'OVERDUE' | 'TODAY' | 'TOMORROW' | 'WEEK' | 'NONE'
  >('ALL');

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkFollowUpDate, setBulkFollowUpDate] = useState<string>(() => dateOffset(2));
  const [activeModalLeadId, setActiveModalLeadId] = useState<string | null>(null);
  const [bulkState, setBulkState] = useState<BulkState | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // OCR scanner state
  const [sampleCardIndex, setSampleCardIndex] = useState(0);
  const [ocrPreviewUrl, setOcrPreviewUrl] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrStatusMsg, setOcrStatusMsg] = useState('');
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [ocrRawText, setOcrRawText] = useState('');
  const [ocrError, setOcrError] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [autoFilled, setAutoFilled] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const pipelineSectionRef = useRef<HTMLDivElement | null>(null);
  const toastIdRef = useRef(0);

  // New lead form state
  const [leadName, setLeadName] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadCompany, setLeadCompany] = useState('');
  const [leadSource, setLeadSource] = useState('OCR Card Scan');
  const [leadPriority, setLeadPriority] = useState<CRMLeadPriority>('Warm');
  const [leadService, setLeadService] = useState('');
  const [leadFollowUp, setLeadFollowUp] = useState(() => dateOffset(1));
  const [leadCadence, setLeadCadence] = useState<CRMCadence>('standard');
  const pendingSubmitModeRef = useRef<'save' | 'launch'>('launch');

  const [remindersGranted, setRemindersGranted] = useState<boolean>(() => {
    return typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission === 'granted'
      : false;
  });

  // Sync draftTemplates when templates change externally (e.g. reset)
  useEffect(() => {
    setDraftTemplates(templates);
  }, [templates]);

  // Persist to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.LEADS, JSON.stringify(leads));
      localStorage.setItem(STORAGE_KEYS.LOGS, JSON.stringify(logs));
      localStorage.setItem(STORAGE_KEYS.STATS, JSON.stringify({ ocrScansCount }));
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
      localStorage.setItem(STORAGE_KEYS.TEMPLATES, JSON.stringify(templates));
    } catch {
      // ignore quota errors
    }
  }, [leads, logs, ocrScansCount, settings, templates]);

  const showToast = useCallback((message: string, type: ToastItem['type'] = 'info') => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev, { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const addLog = useCallback((text: string, type: CRMLogItem['type'] = 'info') => {
    setLogs((prev) => [{ time: formatShortTime(new Date()), text, type }, ...prev].slice(0, 40));
  }, []);

  // Derived metrics & queues
  const dueQueue = useMemo(() => {
    return leads
      .filter((l) => isDue(l) || needsCall(l, settings))
      .sort((a, b) => leadScore(b, settings) - leadScore(a, settings));
  }, [leads, settings]);

  const dueCount = useMemo(() => leads.filter(isDue).length, [leads]);

  useEffect(() => {
    onDueCountChange?.(dueQueue.length);
  }, [dueQueue.length, onDueCountChange]);

  const kpis = useMemo(() => {
    let activeSequences = 0;
    let totalMsgsSent = 0;
    let convertedCount = 0;
    leads.forEach((lead) => {
      const pending = lead.steps.filter((s) => s.status === 'Scheduled').length;
      const sent = lead.steps.filter((s) => s.status === 'Sent').length;
      if (pending > 0 && lead.seq === 'active') activeSequences++;
      totalMsgsSent += sent;
      if (lead.status === 'Qualified' || lead.status === 'Won') convertedCount++;
    });
    const conversionRate = leads.length ? Math.round((convertedCount / leads.length) * 100) : 0;
    return {
      totalLeads: leads.length,
      ocrScans: ocrScansCount,
      activeSequences,
      totalMsgsSent,
      dueCount,
      conversionRate,
    };
  }, [leads, ocrScansCount, dueCount]);

  // Reminder polling loop
  useEffect(() => {
    const check = () => {
      if (typeof window === 'undefined' || !('Notification' in window)) return;
      if (Notification.permission !== 'granted') return;
      const now = new Date();
      const hhmm = now.toTimeString().slice(0, 5);
      let last = '';
      try {
        last = localStorage.getItem(STORAGE_KEYS.LAST_REMINDER) || '';
      } catch {
        // ignore
      }
      if (!dueQueue.length || hhmm < settings.sendTime || last === ymd(now)) return;
      try {
        new Notification('AutoLead: follow-ups due', {
          body: `${dueQueue.length} lead(s) need a follow-up today.`,
        });
        localStorage.setItem(STORAGE_KEYS.LAST_REMINDER, ymd(now));
      } catch {
        // some browsers block constructor notifications
      }
    };
    check();
    const timer = window.setInterval(check, 60000);
    return () => window.clearInterval(timer);
  }, [dueQueue.length, settings.sendTime]);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return leads.filter((lead) => {
      const matchesSearch =
        !q ||
        lead.name.toLowerCase().includes(q) ||
        lead.company.toLowerCase().includes(q) ||
        lead.phone.toLowerCase().includes(q) ||
        lead.service.toLowerCase().includes(q);
      const matchesStatus = statusFilter === 'ALL' || lead.status === statusFilter;
      const matchesPriority = priorityFilter === 'ALL' || lead.priority === priorityFilter;
      const bucket = followUpInfo(lead).bucket;
      let matchesFollow = true;
      if (followFilter === 'DUE') matchesFollow = isDue(lead);
      else if (followFilter === 'OVERDUE') matchesFollow = bucket === 'overdue';
      else if (followFilter === 'TODAY') matchesFollow = bucket === 'today';
      else if (followFilter === 'TOMORROW') matchesFollow = bucket === 'tomorrow';
      else if (followFilter === 'WEEK')
        matchesFollow = ['today', 'tomorrow', 'week'].includes(bucket);
      else if (followFilter === 'NONE') matchesFollow = bucket === 'none';

      return matchesSearch && matchesStatus && matchesPriority && matchesFollow;
    });
  }, [leads, searchQuery, statusFilter, priorityFilter, followFilter]);

  const pendingQueue = useMemo(() => {
    const items: Array<{ lead: CRMLead; step: CRMLead['steps'][number] }> = [];
    leads.forEach((lead) => {
      lead.steps.forEach((step) => {
        if (step.status === 'Scheduled' && lead.seq === 'active') {
          items.push({ lead, step });
        }
      });
    });
    items.sort((a, b) => new Date(a.step.dueAt).getTime() - new Date(b.step.dueAt).getTime());
    return items;
  }, [leads]);

  const activeModalLead = useMemo(
    () => leads.find((l) => l.id === activeModalLeadId) || null,
    [leads, activeModalLeadId]
  );

  // Channel opener
  const openChannel = useCallback(
    (
      lead: CRMLead,
      payload: { channel: 'WhatsApp' | 'Email'; message: string }
    ): 'ok' | 'sample' | 'blocked' | 'no-email' => {
      if (isSampleLead(lead)) return 'sample';
      if (payload.channel === 'Email') {
        if (!lead.email) return 'no-email';
        const a = document.createElement('a');
        a.href = buildMailtoUrl(
          lead.email,
          `Following up: ${lead.service} for ${lead.company}`,
          payload.message
        );
        document.body.appendChild(a);
        a.click();
        a.remove();
        return 'ok';
      }
      const w = window.open(buildWhatsAppUrl(lead.phone, payload.message), '_blank');
      if (!w) return 'blocked';
      try {
        w.opener = null;
      } catch {
        // ignore
      }
      return 'ok';
    },
    []
  );

  const sampleBlockedToast = (lead: CRMLead) => {
    showToast(
      `${lead.name} is a sample lead with a demo number — nothing was opened. Add a real lead to send.`,
      'info'
    );
  };

  // Apply parsed OCR fields into form
  const applyParsedFields = useCallback(
    (rawText: string) => {
      const parsed = parseOCRText(rawText);
      if (parsed.name) setLeadName(parsed.name);
      if (parsed.phone) setLeadPhone(parsed.phone);
      if (parsed.email) setLeadEmail(parsed.email);
      if (parsed.company) setLeadCompany(parsed.company);
      setLeadSource('OCR Card Scan');
      if (parsed.service) setLeadService(parsed.service);
      if (settings.autoHotOcr && parsed.isExecutive) {
        setLeadPriority('Hot');
      }
      setAutoFilled(true);
    },
    [settings.autoHotOcr]
  );

  // Run real client-side Tesseract OCR
  const runOCR = useCallback(
    async (imageSrc: string, labelName: string) => {
      const prepared = await prepareImageForOCR(imageSrc);
      setOcrPreviewUrl(prepared);
      setIsScanning(true);
      setOcrError(false);
      setOcrProgress(10);
      setOcrConfidence(null);
      setOcrStatusMsg(`Running OCR on ${labelName}...`);

      try {
        const result = await Tesseract.recognize(prepared, 'eng', {
          logger: (m) => {
            if (m.status === 'recognizing text') {
              const pct = Math.round((m.progress || 0) * 100);
              setOcrProgress(Math.max(15, pct));
              setOcrStatusMsg(`Extracting text & entities (${pct}%)...`);
            }
          },
        });

        const rawText = (result.data.text || '').trim();
        const confidence = Math.round(result.data.confidence || 88);

        setIsScanning(false);
        setOcrProgress(100);
        setOcrConfidence(confidence);
        setOcrStatusMsg('OCR complete — lead form populated');
        setOcrRawText(rawText);
        applyParsedFields(rawText);

        setOcrScansCount((prev) => prev + 1);
        addLog(`OCR scan completed (${confidence}% conf) — auto-filled lead form`, 'ocr');
        showToast(`OCR extracted contact details (${confidence}% confidence).`, 'success');
      } catch (err) {
        console.error('Tesseract OCR error:', err);
        setIsScanning(false);
        setOcrError(true);
        setOcrStatusMsg('OCR failed. Try a clearer image or enter fields manually.');
        showToast('OCR encountered an error. You can still enter fields manually.', 'error');
      }
    },
    [addLog, applyParsedFields, showToast]
  );

  const handleLoadSampleCard = () => {
    const { dataUrl, card } = generateSampleCardDataUrl(sampleCardIndex);
    setSampleCardIndex((prev) => prev + 1);
    runOCR(dataUrl, `Sample Card (${card.name})`);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (typeof ev.target?.result === 'string') {
        runOCR(ev.target.result, file.name || 'camera photo');
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (typeof ev.target?.result === 'string') {
          runOCR(ev.target.result, file.name);
        }
      };
      reader.readAsDataURL(file);
    } else {
      showToast('Please drop a valid image file (PNG, JPG, WEBP).', 'error');
    }
  };

  const clearOCRScanner = () => {
    setOcrPreviewUrl(null);
    setIsScanning(false);
    setOcrProgress(0);
    setOcrStatusMsg('');
    setOcrConfidence(null);
    setOcrRawText('');
    setOcrError(false);
    setAutoFilled(false);
  };

  const resetLeadForm = () => {
    setLeadName('');
    setLeadPhone('');
    setLeadEmail('');
    setLeadCompany('');
    setLeadSource('OCR Card Scan');
    setLeadPriority('Warm');
    setLeadService('');
    setLeadFollowUp(dateOffset(1));
    setLeadCadence('standard');
    setAutoFilled(false);
  };

  const handleLeadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const launch = pendingSubmitModeRef.current !== 'save';
    pendingSubmitModeRef.current = 'launch';

    const name = leadName.trim();
    const phone = leadPhone.trim();
    if (!name || !phone) {
      showToast('Full Name and Phone / WhatsApp are required.', 'error');
      return;
    }
    if (normalizePhoneForWA(phone).length < 10) {
      showToast('Enter a valid phone number (at least 10 digits) for WhatsApp.', 'error');
      return;
    }

    const email = leadEmail.trim();
    const company = leadCompany.trim() || 'Independent';
    const service = leadService.trim() || 'Automation Suite';
    const now = Date.now();
    const autoSend = launch && settings.autoWelcome;

    const sequenceConfig = getCadenceConfig(leadCadence);
    const steps: CRMLead['steps'] = sequenceConfig.map((cfg, idx) => {
      const tplKey = `step${idx + 1}` as keyof CRMTemplates;
      const rawTpl = templates[tplKey] || DEFAULT_TEMPLATES[tplKey];
      const isAutoSentNow = idx === 0 && autoSend;
      return {
        stepNum: idx + 1,
        title: cfg.title,
        channel: cfg.channel,
        delayLabel: cfg.delayLabel,
        dueAt: new Date(now + cfg.delayMs).toISOString(),
        status: isAutoSentNow ? 'Sent' : 'Scheduled',
        sentAt: isAutoSentNow ? new Date().toISOString() : null,
        message: compileTemplate(rawTpl, { name, company, service }),
      };
    });

    const newLead: CRMLead = {
      id: `lead-${now}`,
      name,
      phone,
      email,
      company,
      source: leadSource,
      service,
      priority: leadPriority,
      status: !launch ? 'New' : autoSend ? 'Contacted' : 'Follow-up Scheduled',
      cadence: leadCadence,
      followUpDate: leadFollowUp,
      seq: launch ? 'active' : 'off',
      replied: false,
      createdAt: new Date(now).toISOString(),
      steps,
    };

    let launchNote = '';
    if (autoSend) {
      const result = openChannel(newLead, steps[0]);
      if (result === 'blocked' || result === 'no-email') {
        steps[0].status = 'Scheduled';
        steps[0].sentAt = null;
        newLead.status = 'Follow-up Scheduled';
        launchNote =
          result === 'blocked'
            ? ' Popup was blocked — click WhatsApp on the lead to send Step 1.'
            : ' Step 1 uses email, but no email was entered.';
      }
    }

    if (steps[0].status === 'Sent') {
      scheduleNext(newLead, settings, leadFollowUp);
    }

    setLeads((prev) => [newLead, ...prev]);
    addLog(`Captured lead "${name}" (${company}) via ${leadSource}`, 'info');
    if (steps[0].status === 'Sent') {
      addLog(`Opened Step 1 (${steps[0].channel}) for ${name}`, 'auto');
    }
    if (launch) {
      addLog(
        `Scheduled ${steps.filter((s) => s.status === 'Scheduled').length} follow-up(s) for ${name}`,
        'info'
      );
    }

    resetLeadForm();
    clearOCRScanner();

    if (!launch) {
      showToast(`Saved "${name}". Select leads to launch automation when ready.`, 'success');
    } else {
      showToast(
        (steps[0].status === 'Sent'
          ? 'Lead saved & Step 1 opened. Follow-ups scheduled.'
          : 'Lead saved & 3-step sequence scheduled.') + launchNote,
        launchNote ? 'info' : 'success'
      );
    }
  };

  // Lead mutations
  const runNextFollowUp = (leadId: string, specificStepNum?: number) => {
    const target = leads.find((l) => l.id === leadId);
    if (!target) return;

    const targetStep = specificStepNum
      ? target.steps.find((s) => s.stepNum === specificStepNum)
      : target.steps.find((s) => s.status === 'Scheduled');

    if (!targetStep) {
      showToast(`All automated steps for ${target.name} are already completed.`, 'info');
      return;
    }

    const effectiveChannel: 'WhatsApp' | 'Email' =
      targetStep.channel === 'Email' && !target.email ? 'WhatsApp' : targetStep.channel;

    const result = openChannel(target, { channel: effectiveChannel, message: targetStep.message });
    if (result === 'blocked') {
      showToast('Browser blocked the WhatsApp popup. Allow popups and retry.', 'error');
      return;
    }
    if (result === 'no-email') {
      showToast(`${target.name} has no email address on file.`, 'error');
      return;
    }

    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== leadId) return l;
        const nextSteps = l.steps.map((s) =>
          s.stepNum === targetStep.stepNum
            ? {
                ...s,
                channel: effectiveChannel,
                status: 'Sent' as const,
                sentAt: new Date().toISOString(),
              }
            : s
        );
        const remaining = nextSteps.filter((s) => s.status === 'Scheduled').length;
        const updated: CRMLead = { ...l, steps: nextSteps };
        if (updated.status === 'New') updated.status = 'Contacted';
        else if (remaining > 0 && updated.status === 'Contacted') {
          updated.status = 'Follow-up Scheduled';
        }
        if (!isClosed(updated)) {
          updated.seq = 'active';
          scheduleNext(updated, settings);
        }
        return updated;
      })
    );

    addLog(
      `Executed Step ${targetStep.stepNum} (${effectiveChannel}) for ${target.name}${
        result === 'sample' ? ' [sample — simulated]' : ''
      }`,
      'auto'
    );

    if (result === 'sample') {
      showToast(`Step ${targetStep.stepNum} simulated for sample lead ${target.name}.`, 'info');
    } else {
      showToast(
        effectiveChannel === 'Email'
          ? `Step ${targetStep.stepNum} opened in email client for ${target.name}.`
          : `Step ${targetStep.stepNum} opened in WhatsApp for ${target.name}.`,
        'success'
      );
    }
  };

  const sendDue = (leadId: string) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;
    if (canRun(lead) && lead.steps.some((s) => s.status === 'Scheduled')) {
      runNextFollowUp(leadId);
      return;
    }
    const result = openChannel(lead, { channel: 'WhatsApp', message: checkInMessage(lead) });
    if (result === 'blocked') {
      showToast('Browser blocked the WhatsApp popup. Allow popups and retry.', 'error');
      return;
    }
    const nextDate = workingDate(7, settings.skipSunday);
    setLeads((prev) =>
      prev.map((l) => (l.id === leadId ? { ...l, followUpDate: nextDate } : l))
    );
    addLog(
      `Check-in opened for ${lead.name}${result === 'sample' ? ' [sample — simulated]' : ''}`,
      'auto'
    );
    if (result === 'sample') sampleBlockedToast(lead);
  };

  const openWhatsAppForLead = (lead: CRMLead, customMessage?: string) => {
    if (isSampleLead(lead)) {
      sampleBlockedToast(lead);
      return;
    }
    const w = window.open(
      buildWhatsAppUrl(lead.phone, customMessage ?? currentMessageFor(lead)),
      '_blank'
    );
    if (!w) {
      showToast('Browser blocked the WhatsApp popup. Allow popups and retry.', 'error');
      return;
    }
    try {
      w.opener = null;
    } catch {
      // ignore
    }
    addLog(`Opened WhatsApp chat with ${lead.name}`, 'info');
  };

  const openEmailForLead = (lead: CRMLead) => {
    if (isSampleLead(lead)) {
      sampleBlockedToast(lead);
      return;
    }
    if (!lead.email) {
      showToast(`${lead.name} has no email address.`, 'error');
      return;
    }
    const a = document.createElement('a');
    a.href = buildMailtoUrl(
      lead.email,
      `Following up: ${lead.service} for ${lead.company}`,
      currentMessageFor(lead)
    );
    document.body.appendChild(a);
    a.click();
    a.remove();
    addLog(`Opened email draft for ${lead.name}`, 'info');
  };

  const updateLeadField = (
    leadId: string,
    field: 'priority' | 'followUpDate' | 'status',
    value: string
  ) => {
    const target = leads.find((l) => l.id === leadId);
    if (!target) return;
    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== leadId) return l;
        const updated: CRMLead = { ...l, [field]: value } as CRMLead;
        if (field === 'followUpDate') alignNextStep(updated, settings.sendTime);
        if (field === 'status' && isClosed(updated)) {
          updated.seq = 'stopped';
          updated.followUpDate = '';
        }
        return updated;
      })
    );
    const label =
      field === 'priority'
        ? `temperature to ${value}`
        : field === 'status'
        ? `status to ${value}`
        : `follow-up date to ${value || 'none'}`;
    addLog(
      `Updated ${target.name} ${label}`,
      field === 'status' && value === 'Won' ? 'success' : 'info'
    );
    showToast(`${target.name}: ${label}`, 'success');
  };

  const setSequenceState = (leadId: string, nextSeq: CRMSequenceState) => {
    const target = leads.find((l) => l.id === leadId);
    if (!target) return;
    let resolvedSeq: CRMSequenceState = nextSeq;
    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== leadId) return l;
        const updated: CRMLead = { ...l, steps: l.steps.map((s) => ({ ...s })) };
        if (nextSeq === 'active') {
          if (isClosed(updated)) updated.status = 'Contacted';
          updated.replied = false;
          if (!updated.followUpDate || updated.followUpDate < ymd(new Date())) {
            updated.followUpDate = ymd(new Date());
          }
          updated.seq = updated.steps.some((s) => s.status === 'Scheduled') ? 'active' : 'done';
          resolvedSeq = updated.seq;
          alignNextStep(updated, settings.sendTime);
        } else {
          updated.seq = nextSeq;
        }
        return updated;
      })
    );
    addLog(`Sequence ${SEQ_LABELS[resolvedSeq].toLowerCase()} for ${target.name}`, 'info');
  };

  const logOutcome = (leadId: string, outcome: string) => {
    const r = OUTCOME_RULES[outcome];
    const target = leads.find((l) => l.id === leadId);
    if (!r || !target) return;
    const nextDate = r.days === null ? '' : workingDate(r.days, settings.skipSunday);

    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== leadId) return l;
        const updated: CRMLead = { ...l, steps: l.steps.map((s) => ({ ...s })) };
        if (r.status) updated.status = r.status;
        else if (isClosed(updated)) updated.status = 'Contacted';
        if (r.seq) updated.seq = r.seq;
        if (r.priority) updated.priority = r.priority;
        if (r.replied) updated.replied = true;
        if (outcome === 'noanswer') updated.noAnswer = (updated.noAnswer || 0) + 1;
        updated.followUpDate = nextDate;
        updated.lastOutcome = r.label;
        alignNextStep(updated, settings.sendTime);
        return updated;
      })
    );

    addLog(`${target.name}: ${r.label}`, outcome === 'won' ? 'success' : 'info');
    showToast(
      `${target.name}: ${r.label}${nextDate ? ` — next follow-up ${nextDate}` : ''}`,
      'success'
    );
  };

  const snoozeLead = (leadId: string, days: number) => {
    updateLeadField(leadId, 'followUpDate', workingDate(days, settings.skipSunday));
  };

  const deleteLead = (leadId: string) => {
    const target = leads.find((l) => l.id === leadId);
    setLeads((prev) => prev.filter((l) => l.id !== leadId));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(leadId);
      return next;
    });
    if (activeModalLeadId === leadId) setActiveModalLeadId(null);
    if (target) addLog(`Removed lead "${target.name}" from pipeline`, 'warn');
    showToast('Lead removed from pipeline.', 'info');
  };

  const clearSampleLeads = () => {
    const removed = leads.filter(isSampleLead).length;
    if (!removed) {
      showToast('No sample leads to remove.', 'info');
      return;
    }
    setLeads((prev) => prev.filter((l) => !isSampleLead(l)));
    setSelectedIds(new Set());
    addLog(`Removed ${removed} sample lead(s)`, 'warn');
    showToast(`Removed ${removed} sample lead(s).`, 'info');
  };

  // Bulk helpers
  const toggleSelect = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const allFilteredSelected =
    filteredLeads.length > 0 && filteredLeads.every((l) => selectedIds.has(l.id));

  const toggleSelectAll = (checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      filteredLeads.forEach((l) => {
        if (checked) next.add(l.id);
        else next.delete(l.id);
      });
      return next;
    });
  };

  const applyBulkFollowUp = () => {
    const ids = leads.filter((l) => selectedIds.has(l.id)).map((l) => l.id);
    if (!ids.length) {
      showToast('Select one or more leads first.', 'error');
      return;
    }
    if (!bulkFollowUpDate) {
      showToast('Choose a follow-up date first.', 'error');
      return;
    }
    setLeads((prev) =>
      prev.map((l) => {
        if (!selectedIds.has(l.id)) return l;
        const updated: CRMLead = {
          ...l,
          followUpDate: bulkFollowUpDate,
          steps: l.steps.map((s) => ({ ...s })),
        };
        alignNextStep(updated, settings.sendTime);
        return updated;
      })
    );
    addLog(`Set follow-up ${bulkFollowUpDate} for ${ids.length} selected lead(s)`, 'info');
    showToast(`Follow-up date ${bulkFollowUpDate} set for ${ids.length} lead(s).`, 'success');
  };

  const openBulkModal = (overrideIds?: string[]) => {
    const ids = overrideIds ?? leads.filter((l) => selectedIds.has(l.id)).map((l) => l.id);
    if (!ids.length) {
      showToast('Select one or more leads first to launch automation.', 'error');
      return;
    }
    setBulkState({
      ids,
      done: {},
      mode: 'step',
      customMsg:
        'Hi {{name}}, following up regarding {{service}} for {{company}}. Is this a good time to talk?',
      followUpOverride: '',
    });
  };

  const bulkMessageFor = (lead: CRMLead, state: BulkState) => {
    if (state.mode === 'custom') {
      const tpl = state.customMsg.trim() || DEFAULT_TEMPLATES.step2;
      return { channel: 'WhatsApp' as const, message: compileTemplate(tpl, lead), step: null, resend: false };
    }
    const step = canRun(lead) ? lead.steps.find((s) => s.status === 'Scheduled') || null : null;
    if (step) return { channel: step.channel, message: step.message, step, resend: false };
    return {
      channel: 'WhatsApp' as const,
      message: checkInMessage(lead),
      step: null,
      resend: true,
    };
  };

  const bulkSendOne = (leadId: string) => {
    if (!bulkState || bulkState.done[leadId]) return;
    const lead = leads.find((l) => l.id === leadId);
    if (!lead) return;

    const m = bulkMessageFor(lead, bulkState);
    const result = openChannel(lead, { channel: m.channel, message: m.message });

    if (result === 'blocked') {
      showToast('Browser blocked the WhatsApp popup. Allow popups and retry.', 'error');
      return;
    }
    if (result === 'no-email') {
      showToast(`${lead.name} has no email address — skipped.`, 'error');
      setBulkState((prev) =>
        prev ? { ...prev, done: { ...prev.done, [leadId]: 'sample' } } : null
      );
      return;
    }

    const fuOverride = bulkState.followUpOverride;
    const mode = bulkState.mode;
    setLeads((prev) =>
      prev.map((l) => {
        if (l.id !== leadId) return l;
        const updated: CRMLead = { ...l, steps: l.steps.map((s) => ({ ...s })) };
        if (m.step) {
          const stepRef = updated.steps.find((s) => s.stepNum === m.step!.stepNum);
          if (stepRef) {
            stepRef.status = 'Sent';
            stepRef.sentAt = new Date().toISOString();
          }
          const remaining = updated.steps.filter((s) => s.status === 'Scheduled').length;
          if (updated.status === 'New') updated.status = 'Contacted';
          else if (remaining > 0 && updated.status === 'Contacted') {
            updated.status = 'Follow-up Scheduled';
          }
          if (!isClosed(updated)) {
            updated.seq = 'active';
            scheduleNext(updated, settings);
          }
        } else {
          if (updated.status === 'New') updated.status = 'Contacted';
          if (mode === 'step' && !isClosed(updated)) {
            updated.followUpDate = workingDate(7, settings.skipSunday);
          }
        }
        if (fuOverride) {
          updated.followUpDate = fuOverride;
          alignNextStep(updated, settings.sendTime);
        }
        return updated;
      })
    );

    setBulkState((prev) =>
      prev
        ? {
            ...prev,
            done: { ...prev.done, [leadId]: result === 'sample' ? 'sample' : 'sent' },
          }
        : null
    );
    addLog(
      `Launch Automation: ${m.channel} opened for ${lead.name}${
        result === 'sample' ? ' [sample — simulated]' : ''
      }`,
      'auto'
    );
  };

  const handleStartFollowUpRun = () => {
    if (!dueQueue.length) {
      showToast('No follow-ups are due right now.', 'info');
      return;
    }
    const ids = dueQueue.map((l) => l.id);
    setSelectedIds(new Set(ids));
    openBulkModal(ids);
  };

  const handleEnableReminders = () => {
    if (!('Notification' in window)) {
      showToast('Browser notifications are unavailable. Use Add to Calendar.', 'error');
      return;
    }
    Notification.requestPermission().then((p) => {
      if (p !== 'granted') {
        showToast('Notifications blocked. Allow them in browser settings.', 'error');
        return;
      }
      setRemindersGranted(true);
      showToast('Reminders enabled while this tab remains open.', 'success');
    });
  };

  const handleExportCalendar = () => {
    const count = exportCRMCalendarICS(leads, settings.sendTime);
    if (!count) {
      showToast('No real leads with a follow-up date yet (sample leads skipped).', 'info');
      return;
    }
    showToast(`Exported ${count} follow-up reminder(s) as .ics calendar file.`, 'success');
  };

  const handleExportCSV = () => {
    const ok = exportCRMLeadsCSV(leads);
    if (!ok) {
      showToast('No leads available to export.', 'error');
      return;
    }
    addLog(`Exported ${leads.length} leads to CSV`, 'info');
    showToast('Leads exported to CSV.', 'success');
  };

  const handleResetDemo = () => {
    const seed = createSeedCRMData();
    setLeads(seed.leads);
    setLogs(seed.logs);
    setOcrScansCount(seed.ocrScansCount);
    setSelectedIds(new Set());
    showToast('Demo CRM data restored.', 'info');
  };

  const handleQuickFilterDue = () => {
    setActiveSubTab('workspace');
    setFollowFilter('DUE');
    pipelineSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const updateSettings = (patch: Partial<CRMSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    showToast('Automation rules updated.', 'success');
  };

  const saveDraftTemplates = () => {
    setTemplates({
      step1: draftTemplates.step1.trim() || DEFAULT_TEMPLATES.step1,
      step2: draftTemplates.step2.trim() || DEFAULT_TEMPLATES.step2,
      step3: draftTemplates.step3.trim() || DEFAULT_TEMPLATES.step3,
    });
    showToast('Message templates saved.', 'success');
  };

  const selectedCount = leads.filter((l) => selectedIds.has(l.id)).length;
  const overdueInQueue = dueQueue.filter(
    (l) => l.followUpDate && l.followUpDate < ymd(new Date())
  ).length;
  const callsInQueue = dueQueue.filter((l) => needsCall(l, settings)).length;

  return (
    <div className="space-y-6">
      {/* Header + 6-KPI Summary Card */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-[17px] font-semibold text-slate-900 dark:text-white tracking-tight">
              OCR Capture &amp; Automated Follow-Up CRM
            </h2>
            <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-1">
              Scan business cards with client-side Tesseract OCR, queue 3-step WhatsApp/Email drips, and track daily follow-ups.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[12px]">
              <button
                type="button"
                onClick={() => setActiveSubTab('workspace')}
                className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                  activeSubTab === 'workspace'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Workspace</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveSubTab('rules')}
                className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                  activeSubTab === 'rules'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>Automation Rules</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleExportCSV}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[12px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={handleResetDemo}
              className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-300 flex items-center justify-center cursor-pointer transition-colors"
              title="Reset demo CRM data"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Unboxed 6-KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5 pt-5 border-t border-slate-100 dark:border-slate-800/80">
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Total Leads</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {kpis.totalLeads}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">OCR Scans</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {kpis.ocrScans}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Active Sequences</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-indigo-600 dark:text-indigo-400 mt-0.5">
              {kpis.activeSequences}
            </div>
          </div>
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Messages Sent</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-slate-900 dark:text-white mt-0.5">
              {kpis.totalMsgsSent}
            </div>
          </div>
          <button
            type="button"
            onClick={handleQuickFilterDue}
            className="text-left group cursor-pointer"
            title="Filter pipeline to follow-ups due today or overdue"
          >
            <div className="text-[12px] text-slate-500 dark:text-slate-400 group-hover:text-rose-600 dark:group-hover:text-rose-400 transition-colors">
              Follow-ups Due
            </div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-0.5">
              {kpis.dueCount}
            </div>
          </button>
          <div>
            <div className="text-[12px] text-slate-500 dark:text-slate-400">Conversion Rate</div>
            <div className="text-2xl font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
              {kpis.conversionRate}%
            </div>
          </div>
        </div>
      </section>

      {/* Today's Follow-Up Center */}
      <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white flex items-center gap-2">
              <Bell className="w-4 h-4 text-rose-500 shrink-0" />
              <span>Today&apos;s Follow-Up Center</span>
            </h3>
            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {dueQueue.length} to action · {overdueInQueue} overdue · {callsInQueue} need a call
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStartFollowUpRun}
              className="h-8 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[12px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start Follow-up Run</span>
            </button>
            <button
              type="button"
              onClick={handleExportCalendar}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[12px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>Add to Calendar</span>
            </button>
            <button
              type="button"
              onClick={handleEnableReminders}
              className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[12px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>{remindersGranted ? 'Reminders On' : 'Enable Reminders'}</span>
            </button>
          </div>
        </div>

        {dueQueue.length === 0 ? (
          <div className="py-5 text-center text-[13px] text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            Nothing due right now. Scheduled follow-ups appear here on their due date.
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 max-h-72 overflow-y-auto pr-1">
            {dueQueue.map((lead) => {
              const next = canRun(lead)
                ? lead.steps.find((s) => s.status === 'Scheduled')
                : null;
              const fu = followUpInfo(lead);
              const escalated = needsCall(lead, settings);
              return (
                <div
                  key={`fc-${lead.id}`}
                  className={`p-3.5 rounded-xl border bg-slate-50/70 dark:bg-slate-800/50 space-y-2.5 ${
                    escalated
                      ? 'border-rose-300 dark:border-rose-800/80'
                      : 'border-slate-200/80 dark:border-slate-700/70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveModalLeadId(lead.id)}
                      className="text-left min-w-0 cursor-pointer"
                    >
                      <span className="text-[13px] font-semibold text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400">
                        {lead.name}
                      </span>
                      <span className="block text-[12px] text-slate-500 dark:text-slate-400 truncate">
                        {lead.company} ·{' '}
                        {next ? `Step ${next.stepNum} (${next.channel})` : 'Check-in'}
                      </span>
                      <span className={`block text-[11px] mt-0.5 ${followUpToneClass(fu.tone)}`}>
                        {fu.label}
                        {escalated && (
                          <span className="text-rose-600 dark:text-rose-400 font-semibold">
                            {' '}
                            · Call now (no reply)
                          </span>
                        )}
                      </span>
                    </button>
                    <span
                      className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 shrink-0"
                      title="Priority score"
                    >
                      {leadScore(lead, settings)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => sendDue(lead.id)}
                      className="h-7 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium cursor-pointer transition-colors"
                    >
                      Send
                    </button>
                    <a
                      href={`tel:+${normalizePhoneForWA(lead.phone)}`}
                      className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-medium inline-flex items-center gap-1"
                    >
                      <Phone className="w-3 h-3" />
                      Call
                    </a>
                    <button
                      type="button"
                      onClick={() => snoozeLead(lead.id, 1)}
                      className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-medium cursor-pointer"
                    >
                      +1 day
                    </button>
                    <button
                      type="button"
                      onClick={() => snoozeLead(lead.id, 3)}
                      className="h-7 px-2.5 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-medium cursor-pointer"
                    >
                      +3 days
                    </button>
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          logOutcome(lead.id, e.target.value);
                          e.target.value = '';
                        }
                      }}
                      className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-400 cursor-pointer"
                    >
                      <option value="">Log outcome...</option>
                      <option value="replied">Replied (stop sequence)</option>
                      <option value="interested">Interested</option>
                      <option value="noanswer">No answer</option>
                      <option value="later">Call next week</option>
                      <option value="won">Won</option>
                      <option value="lost">Not interested</option>
                    </select>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SUB-TAB 1: WORKSPACE */}
      {activeSubTab === 'workspace' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT COLUMN (5 cols): OCR Scanner + New Lead Form */}
          <div className="lg:col-span-5 space-y-6">
            {/* 1. OCR Document Scanner */}
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <ScanLine className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                      1. OCR Document Scanner
                    </h3>
                    <p className="text-[12px] text-slate-500 dark:text-slate-400">
                      Scan a business card or note to auto-fill details
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleLoadSampleCard}
                  disabled={isScanning}
                  className="h-8 px-3 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-[12px] font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Load Sample Card</span>
                </button>
              </div>

              {/* Camera & Upload Buttons */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Scan with Camera</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Upload Photo</span>
                </button>
                <input
                  ref={cameraInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handleFileChange}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={handleFileChange}
                />
              </div>

              {/* Dropzone / Preview */}
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`relative rounded-xl border-2 border-dashed transition-colors cursor-pointer overflow-hidden ${
                  isDragging
                    ? 'border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:border-indigo-400'
                }`}
              >
                {!ocrPreviewUrl ? (
                  <div className="py-8 px-4 text-center space-y-2">
                    <div className="w-10 h-10 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 mx-auto flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                      <Upload className="w-5 h-5" />
                    </div>
                    <p className="text-[13px] font-medium text-slate-800 dark:text-slate-200">
                      Drop business card or click to upload
                    </p>
                    <p className="text-[12px] text-slate-500 dark:text-slate-400">
                      PNG, JPG, WEBP · Or try Load Sample Card above
                    </p>
                  </div>
                ) : (
                  <div className="relative bg-slate-100 dark:bg-slate-950 flex items-center justify-center max-h-56 overflow-hidden">
                    <img
                      src={ocrPreviewUrl}
                      alt="Scanned card preview"
                      className="max-h-56 w-auto object-contain mx-auto"
                    />
                    {isScanning && (
                      <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 h-0.5 bg-indigo-500 shadow-[0_0_16px_4px_rgba(99,102,241,0.55)] animate-pulse" />
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        clearOCRScanner();
                      }}
                      className="absolute top-2.5 right-2.5 w-7 h-7 rounded-lg bg-white/95 dark:bg-slate-900/95 hover:bg-rose-600 text-slate-600 dark:text-slate-300 hover:text-white border border-slate-200 dark:border-slate-700 flex items-center justify-center cursor-pointer transition-colors"
                      title="Clear image"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* OCR Progress */}
              {(isScanning || ocrStatusMsg) && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 space-y-2">
                  <div className="flex items-center justify-between text-[12px] gap-2">
                    <span
                      className={`font-medium ${
                        ocrError
                          ? 'text-rose-600 dark:text-rose-400'
                          : isScanning
                          ? 'text-indigo-600 dark:text-indigo-400'
                          : 'text-emerald-600 dark:text-emerald-400'
                      }`}
                    >
                      {ocrStatusMsg}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {ocrConfidence !== null
                        ? `${ocrConfidence}% confidence`
                        : isScanning
                        ? `${ocrProgress}%`
                        : ''}
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${
                        ocrError
                          ? 'bg-rose-500'
                          : isScanning
                          ? 'bg-indigo-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${ocrProgress}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Raw OCR Text */}
              {ocrRawText && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                      Extracted Raw OCR Text
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        applyParsedFields(ocrRawText);
                        showToast('Re-parsed raw OCR text into form fields.', 'info');
                      }}
                      className="text-[12px] font-medium text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      Re-parse Fields
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={ocrRawText}
                    onChange={(e) => setOcrRawText(e.target.value)}
                    className="w-full rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-2.5 text-[12px] font-mono text-slate-800 dark:text-slate-200 focus:outline-none focus:border-indigo-400"
                  />
                </div>
              )}
            </section>

            {/* 2. New Lead & Auto-Sequence Form */}
            <form
              onSubmit={handleLeadSubmit}
              className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800/80">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                    <UserPlus className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                      2. New Lead &amp; Auto-Sequence
                    </h3>
                    <p className="text-[12px] text-slate-500 dark:text-slate-400">
                      Auto-populated by OCR or enter manually
                    </p>
                  </div>
                </div>
                {autoFilled && (
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                    <CheckCheck className="w-3.5 h-3.5" />
                    OCR Filled
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-slate-700 dark:text-slate-300 block">
                    Full Name <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={leadName}
                    onChange={(e) => setLeadName(e.target.value)}
                    placeholder="e.g. Aarav Deshmukh"
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-slate-700 dark:text-slate-300 block">
                    Phone / WhatsApp <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    value={leadPhone}
                    onChange={(e) => setLeadPhone(e.target.value)}
                    placeholder="+91 98220 45190"
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[13px] font-mono text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-slate-700 dark:text-slate-300 block">
                    Email Address
                  </label>
                  <input
                    type="email"
                    value={leadEmail}
                    onChange={(e) => setLeadEmail(e.target.value)}
                    placeholder="aarav@nexatech.in"
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-slate-700 dark:text-slate-300 block">
                    Company
                  </label>
                  <input
                    type="text"
                    value={leadCompany}
                    onChange={(e) => setLeadCompany(e.target.value)}
                    placeholder="NexaTech Solutions"
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-slate-700 dark:text-slate-300 block">
                    Lead Source
                  </label>
                  <select
                    value={leadSource}
                    onChange={(e) => setLeadSource(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-indigo-400"
                  >
                    <option value="OCR Card Scan">OCR Card Scan</option>
                    <option value="Website Inbound">Website Inbound</option>
                    <option value="Walk-in / Expo">Walk-in / Expo</option>
                    <option value="Partner Referral">Partner Referral</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[12px] font-medium text-slate-700 dark:text-slate-300 block">
                    Temperature
                  </label>
                  <select
                    value={leadPriority}
                    onChange={(e) => setLeadPriority(e.target.value as CRMLeadPriority)}
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-indigo-400"
                  >
                    <option value="Hot">Hot (Immediate)</option>
                    <option value="Warm">Warm (Standard)</option>
                    <option value="Cold">Cold (Nurture)</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[12px] font-medium text-slate-700 dark:text-slate-300 block">
                  Interest / Service Tag &amp; Role
                </label>
                <input
                  type="text"
                  value={leadService}
                  onChange={(e) => setLeadService(e.target.value)}
                  placeholder="e.g. AI Workflow Automation, Enterprise SaaS"
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-slate-700 dark:text-slate-300 block">
                  Next Follow-Up Date
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={leadFollowUp}
                    onChange={(e) => setLeadFollowUp(e.target.value)}
                    className="flex-1 min-w-[140px] h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white focus:outline-none focus:border-indigo-400"
                  />
                  {[
                    { label: 'Tomorrow', days: 1 },
                    { label: 'Day after', days: 2 },
                    { label: '1 week', days: 7 },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => setLeadFollowUp(dateOffset(p.days))}
                      className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[12px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-slate-800 dark:text-slate-200">
                    Automated Follow-Up Sequence
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    3-Step Drip
                  </span>
                </div>
                <select
                  value={leadCadence}
                  onChange={(e) => setLeadCadence(e.target.value as CRMCadence)}
                  className="w-full h-9 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[12px] text-slate-900 dark:text-white focus:outline-none focus:border-indigo-400"
                >
                  <option value="standard">
                    Instant Welcome + 24h Check-in + 3-Day Proposal
                  </option>
                  <option value="enterprise">
                    B2B Enterprise 3-Step Executive Sequence
                  </option>
                  <option value="whatsapp">Quick WhatsApp High-Velocity Drip</option>
                </select>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  <strong>Save Lead</strong> stores the contact. <strong>Save &amp; Launch</strong> schedules all 3 steps and opens WhatsApp with Step 1 ready.
                </p>
              </div>

              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 pt-1">
                <button
                  type="submit"
                  onClick={() => {
                    pendingSubmitModeRef.current = 'save';
                  }}
                  className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-[12px] font-medium cursor-pointer transition-colors"
                >
                  Save Lead
                </button>
                <button
                  type="submit"
                  onClick={() => {
                    pendingSubmitModeRef.current = 'launch';
                  }}
                  className="flex-[1.5] h-9 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Save &amp; Launch</span>
                </button>
                <button
                  type="button"
                  onClick={resetLeadForm}
                  className="h-9 px-3 rounded-lg text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 text-[12px] font-medium cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </form>
          </div>

          {/* RIGHT COLUMN (7 cols): Pipeline, Queue, Audit Log */}
          <div className="lg:col-span-7 space-y-6" ref={pipelineSectionRef}>
            <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800/80">
                <div>
                  <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                    Automated Follow-Up Pipeline
                  </h3>
                  <p className="text-[12px] text-slate-500 dark:text-slate-400">
                    Manage leads, dispatch scheduled drips, or open WhatsApp and email drafts.
                  </p>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={clearSampleLeads}
                    className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-300 text-[12px] font-medium cursor-pointer transition-colors"
                  >
                    Clear samples
                  </button>
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[12px]">
                    <button
                      type="button"
                      onClick={() => setPipelineView('list')}
                      className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1 cursor-pointer ${
                        pipelineView === 'list'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <List className="w-3.5 h-3.5" />
                      <span>Detailed</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPipelineView('kanban')}
                      className={`px-2.5 py-1 rounded-md font-medium flex items-center gap-1 cursor-pointer ${
                        pipelineView === 'kanban'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <Columns3 className="w-3.5 h-3.5" />
                      <span>Kanban</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Search & Filter Controls */}
              <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5">
                <div className="col-span-2 sm:col-span-12 relative">
                  <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search by name, company, phone, or tag..."
                    className="w-full h-9 pl-9 pr-3 rounded-full bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[13px] text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'ALL' | CRMLeadStatus)}
                  className="col-span-1 sm:col-span-4 h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[12px] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-400"
                >
                  <option value="ALL">All Statuses</option>
                  {STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
                <select
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value as 'ALL' | CRMLeadPriority)}
                  className="col-span-1 sm:col-span-4 h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[12px] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-400"
                >
                  <option value="ALL">All Temperatures</option>
                  <option value="Hot">Hot</option>
                  <option value="Warm">Warm</option>
                  <option value="Cold">Cold</option>
                </select>
                <select
                  value={followFilter}
                  onChange={(e) =>
                    setFollowFilter(
                      e.target.value as
                        | 'ALL'
                        | 'DUE'
                        | 'OVERDUE'
                        | 'TODAY'
                        | 'TOMORROW'
                        | 'WEEK'
                        | 'NONE'
                    )
                  }
                  className="col-span-2 sm:col-span-4 h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[12px] text-slate-700 dark:text-slate-200 focus:outline-none focus:border-indigo-400"
                >
                  <option value="ALL">Any Follow-up Date</option>
                  <option value="DUE">Due today + overdue</option>
                  <option value="OVERDUE">Overdue</option>
                  <option value="TODAY">Today</option>
                  <option value="TOMORROW">Tomorrow</option>
                  <option value="WEEK">Next 7 days</option>
                  <option value="NONE">No date set</option>
                </select>
              </div>

              {/* Bulk Toolbar (Detailed View Only) */}
              {pipelineView === 'list' && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-700/70 flex flex-wrap items-center gap-2.5">
                  <label className="flex items-center gap-2 text-[12px] font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={(e) => toggleSelectAll(e.target.checked)}
                      className="w-4 h-4 accent-indigo-600 rounded"
                    />
                    <span>
                      Select all{' '}
                      <span className="text-slate-400 font-normal">
                        ({filteredLeads.length})
                      </span>
                    </span>
                  </label>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {selectedCount} selected
                  </span>

                  <div className="flex items-center gap-2 sm:ml-auto flex-wrap">
                    <input
                      type="date"
                      value={bulkFollowUpDate}
                      onChange={(e) => setBulkFollowUpDate(e.target.value)}
                      className="h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[12px] text-slate-900 dark:text-white focus:outline-none focus:border-indigo-400"
                    />
                    <button
                      type="button"
                      onClick={applyBulkFollowUp}
                      className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-[12px] font-medium cursor-pointer"
                    >
                      Set Follow-up
                    </button>
                    <button
                      type="button"
                      onClick={() => openBulkModal()}
                      className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[12px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Launch ({selectedCount})</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Empty State */}
              {filteredLeads.length === 0 ? (
                <div className="py-12 px-4 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 space-y-1">
                  <p className="text-[13px] font-medium text-slate-700 dark:text-slate-300">
                    No leads match your current filters
                  </p>
                  <p className="text-[12px] text-slate-400">
                    Scan a business card or add a lead on the left to start automating.
                  </p>
                </div>
              ) : pipelineView === 'list' ? (
                <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
                  {filteredLeads.map((lead) => {
                    const sentCount = lead.steps.filter((s) => s.status === 'Sent').length;
                    const totalSteps = lead.steps.length;
                    const nextStep = lead.steps.find((s) => s.status === 'Scheduled');
                    const sample = isSampleLead(lead);
                    const fu = followUpInfo(lead);
                    const escalated = needsCall(lead, settings);
                    return (
                      <article
                        key={lead.id}
                        className="rounded-xl border border-slate-200/80 dark:border-slate-800 p-4 hover:border-slate-300 dark:hover:border-slate-700 transition-colors bg-white dark:bg-slate-900/80"
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={selectedIds.has(lead.id)}
                            onChange={(e) => toggleSelect(lead.id, e.target.checked)}
                            className="mt-1 w-4 h-4 accent-indigo-600 rounded shrink-0"
                          />

                          <div className="flex-1 min-w-0 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <button
                                    type="button"
                                    onClick={() => setActiveModalLeadId(lead.id)}
                                    className="text-[14px] font-semibold text-slate-900 dark:text-white hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer text-left"
                                  >
                                    {lead.name}
                                  </button>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${priorityTextClass(
                                      lead.priority
                                    )}`}
                                  >
                                    {lead.priority}
                                  </span>
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${statusBadgeClass(
                                      lead.status
                                    )}`}
                                  >
                                    {lead.status}
                                  </span>
                                  {sample && (
                                    <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                                      Sample
                                    </span>
                                  )}
                                </div>
                                <p className="text-[12px] text-slate-600 dark:text-slate-300">
                                  {lead.company}{' '}
                                  <span className="text-slate-300 dark:text-slate-600">·</span>{' '}
                                  <span className="text-slate-500 dark:text-slate-400">
                                    {lead.service}
                                  </span>
                                </p>
                                <div className="flex items-center gap-x-3 gap-y-0.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 flex-wrap">
                                  <span>{lead.phone}</span>
                                  {lead.email && <span className="break-all">{lead.email}</span>}
                                  <span className="font-sans text-slate-400">
                                    {lead.source}
                                  </span>
                                </div>
                              </div>

                              {/* Actions */}
                              <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                                {lead.seq === 'paused' || lead.seq === 'stopped' ? (
                                  <button
                                    type="button"
                                    onClick={() => setSequenceState(lead.id, 'active')}
                                    className="h-8 px-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[12px] font-medium flex items-center gap-1 cursor-pointer"
                                  >
                                    <Play className="w-3 h-3" />
                                    Resume
                                  </button>
                                ) : nextStep ? (
                                  <button
                                    type="button"
                                    onClick={() => runNextFollowUp(lead.id)}
                                    className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[12px] font-medium flex items-center gap-1 cursor-pointer transition-colors"
                                  >
                                    <Send className="w-3 h-3" />
                                    <span>Step {nextStep.stepNum}</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setActiveModalLeadId(lead.id)}
                                    className="h-8 px-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[12px] font-medium flex items-center gap-1 cursor-pointer"
                                  >
                                    <CheckCheck className="w-3.5 h-3.5" />
                                    <span>Done</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => openWhatsAppForLead(lead)}
                                  className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 text-[12px] font-medium flex items-center gap-1 cursor-pointer transition-colors"
                                  title="Open WhatsApp chat"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span className="hidden sm:inline">WhatsApp</span>
                                </button>

                                {lead.email && (
                                  <button
                                    type="button"
                                    onClick={() => openEmailForLead(lead)}
                                    className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                                    title="Open email draft"
                                  >
                                    <Mail className="w-3.5 h-3.5" />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => setActiveModalLeadId(lead.id)}
                                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                                  title="Inspect sequence timeline"
                                >
                                  <Clock className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => deleteLead(lead.id)}
                                  className="h-8 w-8 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 flex items-center justify-center cursor-pointer"
                                  title="Delete lead"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>

                            {/* Inline Controls */}
                            <div className="pt-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px]">
                              <label className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                                Temp
                                <select
                                  value={lead.priority}
                                  onChange={(e) =>
                                    updateLeadField(lead.id, 'priority', e.target.value)
                                  }
                                  className="h-7 px-2 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none"
                                >
                                  <option value="Hot">Hot</option>
                                  <option value="Warm">Warm</option>
                                  <option value="Cold">Cold</option>
                                </select>
                              </label>

                              <label className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                                Follow-up
                                <input
                                  type="date"
                                  value={lead.followUpDate || ''}
                                  onChange={(e) =>
                                    updateLeadField(lead.id, 'followUpDate', e.target.value)
                                  }
                                  className="h-7 px-2 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-800 dark:text-slate-200 focus:outline-none"
                                />
                              </label>

                              <span className={`inline-flex items-center gap-1 ${followUpToneClass(fu.tone)}`}>
                                <Calendar className="w-3 h-3" />
                                {fu.label}
                              </span>

                              <select
                                defaultValue=""
                                onChange={(e) => {
                                  if (e.target.value) {
                                    logOutcome(lead.id, e.target.value);
                                    e.target.value = '';
                                  }
                                }}
                                className="h-7 px-2 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
                              >
                                <option value="">Log outcome...</option>
                                <option value="replied">Replied (stop sequence)</option>
                                <option value="interested">Interested</option>
                                <option value="noanswer">No answer</option>
                                <option value="later">Call next week</option>
                                <option value="won">Won</option>
                                <option value="lost">Not interested</option>
                              </select>

                              {lead.seq === 'active' && nextStep && (
                                <button
                                  type="button"
                                  onClick={() => setSequenceState(lead.id, 'paused')}
                                  className="h-7 px-2 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Pause className="w-3 h-3" />
                                  Pause
                                </button>
                              )}

                              <span className="text-slate-400">
                                Sequence: {SEQ_LABELS[lead.seq]}
                              </span>

                              {escalated && (
                                <a
                                  href={`tel:+${normalizePhoneForWA(lead.phone)}`}
                                  className="text-rose-600 dark:text-rose-400 font-semibold inline-flex items-center gap-1"
                                >
                                  <Phone className="w-3 h-3" />
                                  Call now
                                </a>
                              )}
                            </div>

                            {/* Drip Step Progress */}
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                              <div className="flex items-center gap-2 flex-1">
                                <div className="flex gap-1.5 flex-1 max-w-[200px]">
                                  {lead.steps.map((s) => (
                                    <div
                                      key={`prog-${lead.id}-${s.stepNum}`}
                                      title={`Step ${s.stepNum}: ${s.title} (${s.status})`}
                                      className={`h-1.5 flex-1 rounded-full ${
                                        s.status === 'Sent'
                                          ? 'bg-emerald-500'
                                          : 'bg-slate-200 dark:bg-slate-700'
                                      }`}
                                    />
                                  ))}
                                </div>
                                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                  {sentCount}/{totalSteps} sent
                                </span>
                              </div>
                              <div className="text-[11px]">
                                {nextStep ? (
                                  <span className="text-amber-600 dark:text-amber-400">
                                    Next: {nextStep.title} ({nextStep.channel})
                                  </span>
                                ) : (
                                  <span className="text-emerald-600 dark:text-emerald-400">
                                    All {totalSteps} messages sent
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                /* Kanban Board View */
                <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3 overflow-x-auto pb-2">
                  {STAGES.map((stage) => {
                    const stageLeads = filteredLeads.filter((l) => l.status === stage);
                    return (
                      <div
                        key={`col-${stage}`}
                        className="rounded-xl bg-slate-50/80 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/70 p-2.5 flex flex-col min-h-[300px]"
                      >
                        <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-200/70 dark:border-slate-700/70">
                          <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">
                            {stage}
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-slate-400">
                            {stageLeads.length}
                          </span>
                        </div>
                        <div className="space-y-2 flex-1">
                          {stageLeads.length === 0 ? (
                            <p className="text-[11px] text-slate-400 text-center py-6">
                              No leads
                            </p>
                          ) : (
                            stageLeads.map((lead) => {
                              const nextStep = lead.steps.find((s) => s.status === 'Scheduled');
                              const fu = followUpInfo(lead);
                              return (
                                <div
                                  key={`kb-${lead.id}`}
                                  onClick={() => setActiveModalLeadId(lead.id)}
                                  className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/80 hover:border-indigo-400 cursor-pointer transition-colors space-y-1"
                                >
                                  <div className="flex items-start justify-between gap-1">
                                    <span className="text-[12px] font-semibold text-slate-900 dark:text-white truncate">
                                      {lead.name}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {lead.company}
                                  </p>
                                  <p className={`text-[10px] ${followUpToneClass(fu.tone)}`}>
                                    {fu.label}
                                  </p>
                                  <div className="pt-1 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400">
                                    <span>
                                      {lead.steps.filter((s) => s.status === 'Sent').length}/
                                      {lead.steps.length}
                                    </span>
                                    {nextStep && canRun(lead) ? (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          runNextFollowUp(lead.id);
                                        }}
                                        className="px-1.5 py-0.5 rounded bg-indigo-600 hover:bg-indigo-700 text-white font-sans font-medium cursor-pointer"
                                      >
                                        Run #{nextStep.stepNum}
                                      </button>
                                    ) : (
                                      <span className="text-emerald-600 dark:text-emerald-400 font-sans">
                                        {nextStep ? SEQ_LABELS[lead.seq] : 'Done'}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Bottom Split: Scheduled Follow-Up Queue & Audit Log */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[14px] font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Clock className="w-4 h-4 text-amber-500" />
                    <span>Scheduled Queue</span>
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {pendingQueue.length} pending
                  </span>
                </div>

                {pendingQueue.length === 0 ? (
                  <p className="text-[12px] text-slate-400 text-center py-6">
                    All scheduled follow-ups are up to date.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-60 overflow-y-auto pr-1">
                    {pendingQueue.slice(0, 8).map(({ lead, step }) => (
                      <div
                        key={`q-${lead.id}-${step.stepNum}`}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[12px] font-semibold text-slate-900 dark:text-white truncate">
                              {lead.name}
                            </span>
                            <span className="text-[10px] font-mono text-indigo-600 dark:text-indigo-400">
                              Step {step.stepNum}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {step.channel} · {step.title} ·{' '}
                            {new Date(step.dueAt).toLocaleDateString([], {
                              day: 'numeric',
                              month: 'short',
                            })}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => runNextFollowUp(lead.id, step.stepNum)}
                          className="h-7 px-2.5 rounded-md bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white dark:bg-indigo-950/60 dark:text-indigo-300 dark:hover:bg-indigo-600 dark:hover:text-white text-[11px] font-medium cursor-pointer transition-colors shrink-0"
                        >
                          Dispatch
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-[14px] font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                    <Activity className="w-4 h-4 text-emerald-500" />
                    <span>Automation Audit Log</span>
                  </h3>
                  <span className="text-[11px] text-slate-400">Recent</span>
                </div>

                {logs.length === 0 ? (
                  <p className="text-[12px] text-slate-400 text-center py-6">
                    No automation activity recorded yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-60 overflow-y-auto pr-1">
                    {logs.slice(0, 15).map((item, idx) => (
                      <div key={`log-${idx}-${item.time}`} className="py-2 flex items-start gap-2.5">
                        <span
                          className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${
                            item.type === 'ocr'
                              ? 'bg-cyan-500'
                              : item.type === 'auto'
                              ? 'bg-amber-500'
                              : item.type === 'success'
                              ? 'bg-emerald-500'
                              : item.type === 'warn'
                              ? 'bg-rose-500'
                              : 'bg-indigo-500'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-[12px] text-slate-700 dark:text-slate-200 leading-snug">
                            {item.text}
                          </p>
                          <span className="text-[10px] font-mono text-slate-400">
                            {item.time}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        </div>
      ) : (
        /* SUB-TAB 2: AUTOMATION RULES & TEMPLATES */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
            <div className="pb-3 border-b border-slate-100 dark:border-slate-800/80">
              <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                Workflow Auto-Triggers
              </h3>
              <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                Configure autonomous behaviors when leads enter via OCR or manual forms.
              </p>
            </div>

            <div className="space-y-3">
              <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 cursor-pointer">
                <div>
                  <p className="text-[13px] font-medium text-slate-900 dark:text-white">
                    Auto-Dispatch Step 1 on Capture
                  </p>
                  <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Execute the welcome message immediately when launching a lead.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoWelcome}
                  onChange={(e) => updateSettings({ autoWelcome: e.target.checked })}
                  className="mt-1 w-4 h-4 accent-indigo-600 rounded"
                />
              </label>

              <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 cursor-pointer">
                <div>
                  <p className="text-[13px] font-medium text-slate-900 dark:text-white">
                    Auto-Tag Executive OCR Scans as Hot
                  </p>
                  <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                    Elevate CEO, Founder, VP, Director, President, or Owner cards to Hot.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoHotOcr}
                  onChange={(e) => updateSettings({ autoHotOcr: e.target.checked })}
                  className="mt-1 w-4 h-4 accent-indigo-600 rounded"
                />
              </label>

              <label className="flex items-start justify-between gap-3 p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 cursor-pointer">
                <div>
                  <p className="text-[13px] font-medium text-slate-900 dark:text-white">
                    Auto-Escalate Stalled Leads (48h)
                  </p>
                  <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                    After 2 sent messages with no reply for 48 hours, flag &ldquo;Call now&rdquo;.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.autoEscalate}
                  onChange={(e) => updateSettings({ autoEscalate: e.target.checked })}
                  className="mt-1 w-4 h-4 accent-indigo-600 rounded"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70">
                <span className="text-[13px] font-medium text-slate-900 dark:text-white">
                  Follow-up time of day
                </span>
                <input
                  type="time"
                  value={settings.sendTime}
                  onChange={(e) =>
                    updateSettings({ sendTime: e.target.value || '10:00' })
                  }
                  className="h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[12px] font-mono text-slate-900 dark:text-white"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/70 cursor-pointer">
                <span className="text-[13px] font-medium text-slate-900 dark:text-white">
                  Skip Sundays when auto-scheduling
                </span>
                <input
                  type="checkbox"
                  checked={settings.skipSunday}
                  onChange={(e) => updateSettings({ skipSunday: e.target.checked })}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
              </label>
            </div>
          </section>

          <section className="lg:col-span-7 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-6 shadow-[0_1px_3px_rgba(15,23,42,0.03)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800/80">
              <div>
                <h3 className="text-[15px] font-semibold text-slate-900 dark:text-white">
                  Dynamic Follow-Up Templates
                </h3>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Variables:{' '}
                  <code className="text-indigo-600 dark:text-indigo-400 font-mono">
                    {'{{name}}'}
                  </code>
                  ,{' '}
                  <code className="text-indigo-600 dark:text-indigo-400 font-mono">
                    {'{{company}}'}
                  </code>
                  ,{' '}
                  <code className="text-indigo-600 dark:text-indigo-400 font-mono">
                    {'{{service}}'}
                  </code>
                </p>
              </div>
              <button
                type="button"
                onClick={saveDraftTemplates}
                className="h-8 px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[12px] font-medium cursor-pointer transition-colors"
              >
                Save Templates
              </button>
            </div>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-emerald-700 dark:text-emerald-400 block">
                  Step 1 · Instant Welcome Message (WhatsApp / SMS)
                </label>
                <textarea
                  rows={3}
                  value={draftTemplates.step1}
                  onChange={(e) =>
                    setDraftTemplates((prev) => ({ ...prev, step1: e.target.value }))
                  }
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 text-[13px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-indigo-700 dark:text-indigo-400 block">
                  Step 2 · 24-Hour Value &amp; Case Study (Email / WhatsApp)
                </label>
                <textarea
                  rows={3}
                  value={draftTemplates.step2}
                  onChange={(e) =>
                    setDraftTemplates((prev) => ({ ...prev, step2: e.target.value }))
                  }
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 text-[13px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-400"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-[12px] font-medium text-amber-700 dark:text-amber-400 block">
                  Step 3 · 3-Day Proposal &amp; Discovery Call Nudge
                </label>
                <textarea
                  rows={3}
                  value={draftTemplates.step3}
                  onChange={(e) =>
                    setDraftTemplates((prev) => ({ ...prev, step3: e.target.value }))
                  }
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 text-[13px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-indigo-400"
                />
              </div>
            </div>
          </section>
        </div>
      )}

      {/* LEAD DETAIL & SEQUENCE TIMELINE MODAL */}
      {activeModalLead && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[2px]">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-[18px] font-semibold text-slate-900 dark:text-white">
                    {activeModalLead.name}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${priorityTextClass(
                      activeModalLead.priority
                    )}`}
                  >
                    {activeModalLead.priority}
                  </span>
                  <span className="text-[12px] text-slate-400">{activeModalLead.source}</span>
                </div>
                <p className="text-[13px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeModalLead.company} · {activeModalLead.service}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveModalLeadId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-slate-500 dark:text-slate-400 block">Phone / WhatsApp</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white text-[13px]">
                    {activeModalLead.phone}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openWhatsAppForLead(activeModalLead)}
                  className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Chat
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="text-slate-500 dark:text-slate-400 block">Email Address</span>
                  <span className="font-medium text-slate-900 dark:text-white text-[13px] truncate block">
                    {activeModalLead.email || 'No email provided'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => openEmailForLead(activeModalLead)}
                  className="h-8 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Email
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700">
              <span className="text-[12px] font-medium text-slate-700 dark:text-slate-200">
                Pipeline Stage
              </span>
              <select
                value={activeModalLead.status}
                onChange={(e) =>
                  updateLeadField(activeModalLead.id, 'status', e.target.value)
                }
                className="h-8 px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[12px] font-medium text-slate-900 dark:text-white focus:outline-none"
              >
                {STAGES.map((st) => (
                  <option key={`mod-st-${st}`} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-3">
              <h4 className="text-[12px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Automated Follow-Up Sequence Steps
              </h4>
              {activeModalLead.steps.map((step) => {
                const isSent = step.status === 'Sent';
                return (
                  <div
                    key={`mstep-${step.stepNum}`}
                    className={`p-4 rounded-xl border space-y-2 ${
                      isSent
                        ? 'bg-emerald-50/60 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60'
                        : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span
                          className={`w-6 h-6 rounded-full text-[11px] font-semibold flex items-center justify-center ${
                            isSent
                              ? 'bg-emerald-600 text-white'
                              : 'bg-indigo-600 text-white'
                          }`}
                        >
                          {isSent ? <Check className="w-3.5 h-3.5" /> : step.stepNum}
                        </span>
                        <span className="text-[13px] font-semibold text-slate-900 dark:text-white">
                          {step.title}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {step.channel} · {step.delayLabel}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        {isSent ? (
                          <span className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                            Sent {step.sentAt ? formatShortTime(new Date(step.sentAt)) : ''}
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => runNextFollowUp(activeModalLead.id, step.stepNum)}
                            className="h-7 px-2.5 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-medium cursor-pointer"
                          >
                            Send Now
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openWhatsAppForLead(activeModalLead, step.message)}
                          className="h-7 w-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-emerald-50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center cursor-pointer"
                          title="Open this step in WhatsApp"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                    <p className="text-[12px] text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900/80 p-3 rounded-lg border border-slate-200/70 dark:border-slate-800 leading-relaxed">
                      &ldquo;{step.message}&rdquo;
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* BULK LAUNCH AUTOMATION MODAL */}
      {bulkState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[2px]">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="text-[17px] font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-emerald-600" />
                  <span>Launch Automation</span>
                </h3>
                <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Opens WhatsApp or Email for each selected lead with the message pre-filled.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBulkState(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-[13px]">
              <label className="flex items-start gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  checked={bulkState.mode === 'step'}
                  onChange={() => setBulkState((p) => (p ? { ...p, mode: 'step' } : null))}
                  className="mt-1 accent-emerald-600"
                />
                <span>
                  <strong>Each lead&apos;s next scheduled step</strong>{' '}
                  <span className="text-slate-500 dark:text-slate-400 text-[12px]">
                    (uses templates and marks the step sent)
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2 cursor-pointer text-slate-800 dark:text-slate-200">
                <input
                  type="radio"
                  checked={bulkState.mode === 'custom'}
                  onChange={() => setBulkState((p) => (p ? { ...p, mode: 'custom' } : null))}
                  className="mt-1 accent-emerald-600"
                />
                <span>
                  <strong>One custom WhatsApp message to everyone</strong>
                </span>
              </label>

              {bulkState.mode === 'custom' && (
                <textarea
                  rows={3}
                  value={bulkState.customMsg}
                  onChange={(e) =>
                    setBulkState((p) => (p ? { ...p, customMsg: e.target.value } : null))
                  }
                  placeholder="Hi {{name}}, ... (supports {{name}}, {{company}}, {{service}})"
                  className="w-full rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 text-[13px] text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
                />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-600 dark:text-slate-300">
              <span className="font-medium">Next follow-up (blank = automatic):</span>
              <input
                type="date"
                value={bulkState.followUpOverride}
                onChange={(e) =>
                  setBulkState((p) => (p ? { ...p, followUpOverride: e.target.value } : null))
                }
                className="h-8 px-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
              />
              {bulkState.followUpOverride && (
                <button
                  type="button"
                  onClick={() =>
                    setBulkState((p) => (p ? { ...p, followUpOverride: '' } : null))
                  }
                  className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 underline cursor-pointer"
                >
                  use automatic
                </button>
              )}
            </div>

            {(() => {
              const total = bulkState.ids.length;
              const doneCount = Object.keys(bulkState.done).length;
              const nextId = bulkState.ids.find((id) => !bulkState.done[id]);
              const nextLead = nextId ? leads.find((l) => l.id === nextId) : null;
              return (
                <>
                  <div className="space-y-1">
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {doneCount} of {total} opened
                    </div>
                    <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-emerald-500 transition-all duration-200"
                        style={{
                          width: `${total ? Math.round((doneCount / total) * 100) : 0}%`,
                        }}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!nextLead}
                    onClick={() => nextId && bulkSendOne(nextId)}
                    className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[13px] font-medium flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    {nextLead ? (
                      <>
                        <MessageCircle className="w-4 h-4" />
                        <span>Open next: {nextLead.name}</span>
                      </>
                    ) : (
                      <>
                        <CheckCheck className="w-4 h-4" />
                        <span>All selected leads processed</span>
                      </>
                    )}
                  </button>
                </>
              );
            })()}

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {bulkState.ids.map((id) => {
                const lead = leads.find((l) => l.id === id);
                if (!lead) return null;
                const m = bulkMessageFor(lead, bulkState);
                const status = bulkState.done[id];
                return (
                  <div
                    key={`bulk-${id}`}
                    className={`p-3 rounded-xl border flex items-start gap-3 ${
                      status
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/60'
                        : 'bg-slate-50/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-700'
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[13px] font-semibold text-slate-900 dark:text-white">
                          {lead.name}
                        </span>
                        {isSampleLead(lead) && (
                          <span className="text-[10px] font-medium text-amber-600 dark:text-amber-400">
                            Sample
                          </span>
                        )}
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {m.channel}
                        </span>
                        {m.resend && (
                          <span className="text-[11px] text-amber-600 dark:text-amber-400">
                            (check-in)
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-slate-400">{lead.phone}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {m.message}
                      </p>
                    </div>
                    {status ? (
                      <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 shrink-0">
                        {status === 'sample' ? 'Simulated' : 'Opened'}
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => bulkSendOne(lead.id)}
                        className="h-7 px-3 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-medium cursor-pointer shrink-0"
                      >
                        Open
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              A browser tab cannot click Send inside WhatsApp automatically. For hands-free high-volume sending, connect the WhatsApp Business API to this workflow.
            </p>
          </div>
        </div>
      )}

      {/* Toast Stack */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-full px-4 sm:px-0 pointer-events-none">
          {toasts.map((t) => (
            <div
              key={`toast-${t.id}`}
              className={`pointer-events-auto px-4 py-3 rounded-xl border shadow-lg text-[13px] font-medium bg-white dark:bg-slate-900 ${
                t.type === 'success'
                  ? 'border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : t.type === 'error'
                  ? 'border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                  : 'border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100'
              }`}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
