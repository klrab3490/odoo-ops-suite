"use client";

import React from "react";
import { Paperclip, Mail } from "lucide-react";
import { CustomerAuditItem, ReminderLevel } from "@/types/odoo";
import { REMINDER_TEMPLATES } from "@/lib/templates";
import { Dialog, buttonStyles } from "./Dialog";

interface EmailPreviewModalProps {
  customer: CustomerAuditItem | null;
  template: ReminderLevel;
  customNote: string;
  onClose: () => void;
}

export function EmailPreviewModal({
  customer,
  template,
  customNote,
  onClose,
}: EmailPreviewModalProps) {
  if (!customer) return null;

  const tmpl = REMINDER_TEMPLATES[template];

  const meta: { label: string; value: React.ReactNode }[] = [
    {
      label: "To",
      value: customer.email ? (
        <span className="font-mono text-[12.5px] text-slate-800 break-all">{customer.email}</span>
      ) : (
        <span className="text-rose-600">No email address in Odoo</span>
      ),
    },
    { label: "Subject", value: <span className="font-medium text-slate-900">{tmpl.subject}</span> },
    {
      label: "Attachment",
      value: (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[11.5px]">
          <Paperclip className="w-3 h-3 text-slate-400" />
          Outstanding - {customer.customer_name}.pdf
        </span>
      ),
    },
  ];

  return (
    <Dialog
      open
      onClose={onClose}
      size="max-w-2xl"
      icon={<Mail className="w-[18px] h-[18px]" />}
      title="Email preview"
      description={
        <>
          {tmpl.name} <span className="text-slate-400">· template {tmpl.template_id}</span>
        </>
      }
      footer={
        <button type="button" onClick={onClose} className={buttonStyles.secondary}>
          Close
        </button>
      }
    >
      <dl className="px-6 py-3 border-b border-slate-100 text-[13px] space-y-1.5">
        {meta.map((m) => (
          <div key={m.label} className="flex items-baseline gap-3">
            <dt className="w-20 flex-shrink-0 text-slate-500">{m.label}</dt>
            <dd className="min-w-0">{m.value}</dd>
          </div>
        ))}
      </dl>

        {/* Rendered HTML Email Preview */}
        <div className="p-6 overflow-y-auto scroll-quiet text-xs bg-slate-100/80 flex-1">
          <div className="max-w-[590px] mx-auto bg-white p-6 rounded-lg ring-1 ring-slate-200 shadow-[0_2px_8px_-2px_rgb(15_23_42/0.08)] font-sans">
            {/* EMAIL BRAND HEADER */}
            <div className="flex justify-between items-center mb-3">
              <div>
                <span className="text-[11px] text-slate-500 font-medium">Your Partner Outstanding</span>
                <div className="text-lg font-bold text-sky-800 leading-tight">
                  {customer.customer_name}
                </div>
              </div>
              <div className="bg-white p-1 rounded-lg border border-slate-100 flex items-center justify-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/logo.png"
                  alt="Obaid Gases LLC"
                  className="h-9 w-auto object-contain"
                />
              </div>
            </div>
            <hr className="border-0 border-t border-slate-200 my-3" />

            {/* EMAIL BODY CONTENT */}
            <div className="text-slate-700 leading-relaxed space-y-3 text-[13px]">
              {/* Alert Banner for Escalation / Urgent Notice */}
              {tmpl.urgentNotice && (
                <div
                  className={`p-3 rounded font-bold text-xs border-l-4 ${
                    template === "urgent_supply_hold"
                      ? "bg-rose-50 border-rose-600 text-rose-800"
                      : template === "urgent_payment"
                      ? "bg-orange-50 border-orange-600 text-orange-800"
                      : template === "pending_payment"
                      ? "bg-sky-50 border-sky-600 text-sky-800"
                      : "bg-amber-50 border-amber-600 text-amber-800"
                  }`}
                >
                  {tmpl.urgentNotice}
                </div>
              )}

              <p className="font-medium">Dear {customer.customer_name},</p>
              <p>
                Greetings from <strong>Obaid Gases LLC</strong>.
              </p>
              <p>{tmpl.intro}</p>

              {/* Special Note from Accounts */}
              {customNote.trim() && (
                <div className="bg-sky-50 border-l-4 border-sky-600 p-3 rounded text-sky-900 my-2">
                  <strong className="block text-xs uppercase tracking-wider text-sky-800 mb-0.5">
                    Note from Accounts:
                  </strong>
                  {customNote.trim()}
                </div>
              )}

              <p>
                If there are any discrepancies or if you require further clarification, please do
                not hesitate to contact our Finance Department.
              </p>
              <p>We appreciate your continued business and prompt cooperation.</p>

              {/* SIGN-OFF */}
              <div className="pt-4 border-t border-slate-100 text-slate-600 space-y-0.5 text-xs">
                <p className="font-medium text-slate-800">Best regards,</p>
                <p className="font-bold text-slate-900">Rahul A B,</p>
                <p>Finance Department,</p>
                <p className="font-bold text-slate-800">Obaid Gases LLC</p>
                <p className="font-mono text-slate-600">+971523535577</p>
                <p>
                  <a
                    href="https://www.obaidgases.com"
                    target="_blank"
                    rel="noreferrer"
                    className="text-teal-600 hover:underline"
                  >
                    https://www.obaidgases.com
                  </a>
                </p>
              </div>
            </div>

            {/* EMAIL FOOTER */}
            <hr className="border-0 border-t border-slate-200 mt-6 mb-3" />
            <div className="text-center text-[11px] text-slate-400 space-y-0.5">
              <strong className="text-slate-600">Obaid Gases LLC</strong> &bull; United Arab Emirates
              <br />
              <span className="text-[10px] text-slate-400 mt-1 inline-block">Powered by Odoo ERP</span>
            </div>
          </div>
        </div>

    </Dialog>
  );
}
