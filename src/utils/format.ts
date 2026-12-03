import type { FenceType, GateMounting, JobStatus, PaymentStatus } from '../types';

export function formatMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatFeet(feet: number): string {
  const safe = Number.isFinite(feet) ? feet : 0;
  return `${Math.round(safe * 10) / 10} LF`;
}

export function formatDateShort(iso: string | null): string {
  if (!iso) return 'Unscheduled';
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export const FENCE_TYPE_LABELS: Record<FenceType, string> = {
  VINYL: 'Vinyl',
  WOOD: 'Wood',
  CHAIN_LINK: 'Chain Link',
  ALUMINUM: 'Aluminum',
  ORNAMENTAL_IRON: 'Ornamental Iron',
  SPLIT_RAIL: 'Split Rail',
  COMPOSITE: 'Composite',
  UNIVERSAL: 'Universal',
};

export const JOB_STATUS_LABELS: Record<JobStatus, string> = {
  DRAFT: 'Draft',
  SENT: 'Quoted',
  ACCEPTED: 'Accepted',
  SCHEDULED: 'Scheduled',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  UNPAID: 'Unpaid',
  DEPOSIT_PAID: 'Deposit Paid',
  PAID_IN_FULL: 'Paid in Full',
};

export const GATE_MOUNTING_LABELS: Record<GateMounting, string> = {
  LINE: 'In-Line (Between Fence)',
  WALL: 'Wall-Hung (No Concrete on Hinge)',
  LINE_TO_WALL: 'Line to Wall',
  LATCHES_TO_WALL: 'Latches to Wall',
};

export function statusColorClass(status: JobStatus): string {
  switch (status) {
    case 'COMPLETED':
      return 'text-[#0E8C7B]';
    case 'SCHEDULED':
    case 'IN_PROGRESS':
      return 'text-[#1E2A3D]';
    case 'ACCEPTED':
      return 'text-[#0E8C7B]';
    case 'SENT':
      return 'text-[#B23800]';
    case 'DRAFT':
    default:
      return 'text-[#5A6577]';
  }
}

export function paymentColorClass(status: PaymentStatus): string {
  switch (status) {
    case 'PAID_IN_FULL':
      return 'text-[#0E8C7B]';
    case 'DEPOSIT_PAID':
      return 'text-[#B23800]';
    case 'UNPAID':
    default:
      return 'text-[#5A6577]';
  }
}
