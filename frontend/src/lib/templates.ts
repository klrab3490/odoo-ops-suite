import { ReminderLevel, ReminderTemplateInfo } from "@/types/odoo";

export const REMINDER_TEMPLATES: Record<ReminderLevel, ReminderTemplateInfo> = {
  standard: {
    id: "standard",
    template_id: 25,
    name: "Standard Statement",
    subject: "Outstanding Statement of Account from Obaid Gases LLC",
    description: "Polite monthly statement review request with attached SOA PDF.",
    badgeLabel: "Template ID 25",
    badgeColor: "bg-blue-50 text-blue-700 border-blue-200",
    intro:
      "Please find attached the Outstanding Statement of Account (SOA) as on date, for your kind reference. We kindly request you to review the statement and arrange for the settlement of any pending dues at your earliest convenience.",
  },
  pending_payment: {
    id: "pending_payment",
    template_id: 31,
    name: "Pending Payment Reminder",
    subject: "Payment Reminder – Pending Invoices – Obaid Gases LLC",
    description: "Gentle reminder for pending dues approaching or newly past due date.",
    badgeLabel: "Template ID 31",
    badgeColor: "bg-sky-50 text-sky-800 border-sky-200",
    intro:
      "We hope this email finds you well. This is a gentle reminder regarding the pending payment on your account as per the attached Statement of Account (SOA). We kindly request you to review the statement and arrange for settlement at your earliest convenience.",
    urgentNotice: "REMINDER: Pending Invoices Due for Settlement",
  },
  credit_exceeded: {
    id: "credit_exceeded",
    template_id: 28,
    name: "Credit Period Exceeded",
    subject: "Payment Reminder – Invoices Exceeding Credit Period – Obaid Gases LLC",
    description: "Firm reminder that invoices have passed agreed credit terms.",
    badgeLabel: "Template ID 28",
    badgeColor: "bg-amber-50 text-amber-800 border-amber-200",
    intro:
      "Our records indicate that your account has outstanding invoices that have exceeded the agreed credit period. We kindly request you to review the attached Statement of Account (SOA) and arrange for payment at your earliest convenience to maintain your credit facility in good standing.",
    urgentNotice: "NOTICE: Payment Past Due Credit Terms",
  },
  urgent_payment: {
    id: "urgent_payment",
    template_id: 30,
    name: "Urgent Payment Reminder",
    subject: "Urgent Payment Reminder – Overdue Invoices – Obaid Gases LLC",
    description: "Urgent notification requesting immediate settlement of past-due balances.",
    badgeLabel: "Template ID 30",
    badgeColor: "bg-orange-50 text-orange-800 border-orange-200",
    intro:
      "This is an urgent reminder regarding outstanding invoices on your account that remain unpaid past their due dates. We kindly request your prompt attention and immediate arrangement for settlement to bring your account up to date and avoid further credit action.",
    urgentNotice: "URGENT REMINDER: Immediate Payment Required for Overdue Invoices",
  },
  urgent_supply_hold: {
    id: "urgent_supply_hold",
    template_id: 29,
    name: "Urgent: Supply Hold Warning",
    subject: "Urgent Payment Reminder – Overdue Account – Obaid Gases LLC",
    description: "Critical notice warning of delivery hold & account suspension.",
    badgeLabel: "Template ID 29",
    badgeColor: "bg-rose-50 text-rose-800 border-rose-200",
    intro:
      "This is an urgent reminder regarding overdue invoices on your account that are significantly past the agreed credit terms. We kindly request you to arrange payment immediately to prevent any interruption to your account and to ensure the continuous supply of products and services.",
    urgentNotice: "CRITICAL: Immediate Payment Required to Avoid Supply Suspension",
  },
};
