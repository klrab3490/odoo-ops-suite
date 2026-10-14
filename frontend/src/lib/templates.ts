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
    urgentNotice: "URGENT NOTICE: Overdue Balance Significantly Exceeding Agreed Credit Period",
  },
};
