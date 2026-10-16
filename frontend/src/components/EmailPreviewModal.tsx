"use client";

import React from "react";
import { X, Eye, Paperclip, Mail } from "lucide-react";
import { CustomerAuditItem, ReminderLevel } from "@/types/odoo";
import { REMINDER_TEMPLATES } from "@/lib/templates";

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

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
        {/* Modal Top Header */}
        <div className="px-6 py-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Eye className="w-5 h-5 text-teal-400" />
            <h3 className="font-bold text-sm">Statement Email Preview</h3>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Email Metadata Header Bar */}
        <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 text-xs space-y-2">
          <div className="flex items-center">
            <span className="font-bold text-slate-500 w-24">To:</span>
            <span className="font-mono text-slate-800 font-semibold flex items-center space-x-1">
              <Mail className="w-3.5 h-3.5 text-slate-400 mr-1" />
              {customer.email || <span className="text-rose-500 italic">No email address on file in Odoo</span>}
            </span>
          </div>
          <div className="flex items-center">
            <span className="font-bold text-slate-500 w-24">Subject:</span>
            <span className="font-semibold text-slate-900">{tmpl.subject}</span>
          </div>
          <div className="flex items-center">
            <span className="font-bold text-slate-500 w-24">Attachment:</span>
            <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-teal-50 text-teal-700 border border-teal-200 font-mono text-[11px]">
              <Paperclip className="w-3 h-3 mr-1" />
              Outstanding - {customer.customer_name}.pdf
            </span>
          </div>
        </div>

        {/* Rendered HTML Email Preview */}
        <div className="p-6 overflow-y-auto space-y-4 text-xs bg-slate-100 flex-1">
          <div className="max-w-[590px] mx-auto bg-white p-6 rounded-xl border border-slate-200 shadow-sm font-sans">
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

        {/* Modal Bottom Close */}
        <div className="px-6 py-3 bg-slate-50 border-t border-slate-200 flex justify-end text-xs">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-100 transition shadow-2xs"
          >
            Close Preview
          </button>
        </div>
      </div>
    </div>
  );
}
