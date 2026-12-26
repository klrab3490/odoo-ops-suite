"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  Paperclip,
  Mail,
  Send,
  Plus,
  X,
  Loader2,
  RotateCcw,
  AlertCircle,
  Save,
  Check,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { CustomerAuditItem, ReminderLevel } from "@/types/odoo";
import { REMINDER_TEMPLATES } from "@/lib/templates";
import { splitToAndCc, parseEmailList, isValidEmail } from "@/lib/email-utils";
import { Dialog, buttonStyles } from "./Dialog";

interface RecipientItem {
  id: string;
  email: string;
  role: "to" | "cc";
}

interface EmailPreviewModalProps {
  customer: CustomerAuditItem | null;
  template: ReminderLevel;
  customNote: string;
  onClose: () => void;
  onSend?: (outstandingId: number, toEmails: string[], ccEmails: string[]) => Promise<void>;
  onSaveToOdoo?: (outstandingId: number, toEmails: string[], ccEmails: string[]) => Promise<void>;
}

export function EmailPreviewModal({
  customer,
  template,
  customNote,
  onClose,
  onSend,
  onSaveToOdoo,
}: EmailPreviewModalProps) {
  const [recipients, setRecipients] = useState<RecipientItem[]>([]);
  const [newEmailInput, setNewEmailInput] = useState("");
  const [newEmailRole, setNewEmailRole] = useState<"to" | "cc">("to");
  const [showAddForm, setShowAddForm] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Initialize recipients when customer changes
  useEffect(() => {
    if (customer) {
      const { to, cc } = splitToAndCc(customer.email);
      const initial: RecipientItem[] = [
        ...to.map((em, idx) => ({ id: `to-${idx}-${em}`, email: em, role: "to" as const })),
        ...cc.map((em, idx) => ({ id: `cc-${idx}-${em}`, email: em, role: "cc" as const })),
      ];
      setRecipients(initial);
      setNewEmailInput("");
      setNewEmailRole("to");
      setShowAddForm(false);
      setSendError(null);
      setSavedSuccess(false);
    }
  }, [customer]);

  const toList = useMemo(() => recipients.filter((r) => r.role === "to").map((r) => r.email), [recipients]);
  const ccList = useMemo(() => recipients.filter((r) => r.role === "cc").map((r) => r.email), [recipients]);

  if (!customer) return null;

  const tmpl = REMINDER_TEMPLATES[template];

  // Set role for a specific recipient (TO or CC)
  const setRole = (id: string, role: "to" | "cc") => {
    setRecipients((prev) => prev.map((r) => (r.id === id ? { ...r, role } : r)));
    setSavedSuccess(false);
  };

  // Remove recipient
  const removeRecipient = (id: string) => {
    setRecipients((prev) => prev.filter((r) => r.id !== id));
    setSavedSuccess(false);
  };

  // Preset 1: 1st email in To, rest in CC
  const applyPreset1To = () => {
    setRecipients((prev) =>
      prev.map((r, idx) => ({
        ...r,
        role: idx === 0 ? "to" : "cc",
      }))
    );
    setSavedSuccess(false);
  };

  // Preset 2: First 2 emails in To, rest in CC
  const applyPreset2To = () => {
    setRecipients((prev) =>
      prev.map((r, idx) => ({
        ...r,
        role: idx < 2 ? "to" : "cc",
      }))
    );
    setSavedSuccess(false);
  };

  // Preset 3: All emails in To
  const applyPresetAllTo = () => {
    setRecipients((prev) =>
      prev.map((r) => ({
        ...r,
        role: "to",
      }))
    );
    setSavedSuccess(false);
  };

  // Reset to original Odoo addresses
  const handleReset = () => {
    const { to, cc } = splitToAndCc(customer.email);
    const initial: RecipientItem[] = [
      ...to.map((em, idx) => ({ id: `to-${idx}-${em}`, email: em, role: "to" as const })),
      ...cc.map((em, idx) => ({ id: `cc-${idx}-${em}`, email: em, role: "cc" as const })),
    ];
    setRecipients(initial);
    setSendError(null);
    setSavedSuccess(false);
  };

  // Add a new recipient
  const handleAddSubmit = () => {
    const trimmed = newEmailInput.trim();
    if (!trimmed) {
      setShowAddForm(false);
      return;
    }
    const parsed = parseEmailList(trimmed);
    if (parsed.length === 0) return;

    setRecipients((prev) => {
      const existing = new Set(prev.map((r) => r.email.toLowerCase()));
      const next = [...prev];
      for (const em of parsed) {
        if (!existing.has(em.toLowerCase())) {
          existing.add(em.toLowerCase());
          next.push({
            id: `manual-${Date.now()}-${em}`,
            email: em,
            role: newEmailRole,
          });
        }
      }
      return next;
    });

    setNewEmailInput("");
    setShowAddForm(false);
    setSavedSuccess(false);
  };

  // Save to Odoo
  const handleSaveToOdoo = async () => {
    if (!onSaveToOdoo || recipients.length === 0) return;
    setIsSaving(true);
    try {
      await onSaveToOdoo(customer.outstanding_id, toList, ccList);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setSendError(`Failed to save to Odoo: ${msg}`);
    } finally {
      setIsSaving(false);
    }
  };

  // Send statement
  const handleSend = async () => {
    if (!onSend || toList.length === 0) return;
    setIsSending(true);
    setSendError(null);
    try {
      await onSend(customer.outstanding_id, toList, ccList);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setSendError(msg);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="max-w-2xl"
      icon={<Mail className="w-[18px] h-[18px]" />}
      title="Email preview & recipient setup"
      description={
        <>
          {tmpl.name} <span className="text-slate-400">· template {tmpl.template_id}</span>
        </>
      }
      footer={
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-800 transition"
              title="Reset recipients to default Odoo addresses"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset defaults
            </button>
            {onSaveToOdoo && recipients.length > 0 && (
              <button
                type="button"
                onClick={handleSaveToOdoo}
                disabled={isSaving}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[12px] font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 shadow-sm transition disabled:opacity-50"
                title="Persist this recipient order (To first, then CC) permanently in Odoo"
              >
                {isSaving ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" />
                    Saving to Odoo...
                  </>
                ) : savedSuccess ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700 font-semibold">Saved in Odoo</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5 text-teal-600" />
                    Save order to Odoo
                  </>
                )}
              </button>
            )}
            {sendError && (
              <span className="text-[12px] text-rose-600 font-medium truncate max-w-xs" title={sendError}>
                {sendError}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} disabled={isSending} className={buttonStyles.secondary}>
              Close
            </button>
            {onSend && (
              <button
                type="button"
                onClick={handleSend}
                disabled={isSending || toList.length === 0}
                className={buttonStyles.primary}
                title={toList.length === 0 ? "At least one recipient in 'To' is required" : undefined}
              >
                {isSending ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Dispatching...
                  </>
                ) : (
                  <>
                    <Send className="w-3.5 h-3.5" />
                    Send Statement ({toList.length} To{ccList.length > 0 ? `, ${ccList.length} CC` : ""})
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      }
    >
      {/* Recipient Management & Selection Panel */}
      <div className="px-6 py-4 border-b border-slate-100 bg-slate-50/70 text-[13px] space-y-3">
        {/* Presets and summary bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs text-slate-500">
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span className="font-semibold text-slate-700">Quick split:</span>
            <button
              type="button"
              onClick={applyPreset1To}
              className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium transition text-[11.5px] shadow-sm"
              title="First email in To, all remaining in CC"
            >
              1 To · rest CC
            </button>
            <button
              type="button"
              onClick={applyPreset2To}
              className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium transition text-[11.5px] shadow-sm"
              title="First 2 emails in To, all remaining in CC"
            >
              2 To · rest CC
            </button>
            <button
              type="button"
              onClick={applyPresetAllTo}
              className="px-2 py-0.5 rounded bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-medium transition text-[11.5px] shadow-sm"
              title="All emails in To (no CC)"
            >
              All in To
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs font-mono">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-100 text-sky-800 font-semibold border border-sky-200">
              {toList.length} TO
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-100 text-purple-800 font-semibold border border-purple-200">
              {ccList.length} CC
            </span>
          </div>
        </div>

        {/* Recipients List with TO / CC Segmented Toggles */}
        <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1 scroll-quiet">
          {recipients.length === 0 ? (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>No email addresses configured in Odoo for this customer. Please add one below.</span>
            </div>
          ) : (
            recipients.map((rec) => {
              const isTo = rec.role === "to";
              return (
                <div
                  key={rec.id}
                  className="flex items-center justify-between gap-3 p-1.5 pl-2.5 rounded-lg bg-white border border-slate-200/90 shadow-sm hover:border-slate-300 transition"
                >
                  <div className="min-w-0 flex-1 flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full flex-shrink-0 ${isTo ? "bg-sky-500" : "bg-purple-500"}`}
                    />
                    <span className="font-mono text-[12.5px] text-slate-800 truncate" title={rec.email}>
                      {rec.email}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    {/* Clear Segmented Selector: TO vs CC */}
                    <div className="inline-flex rounded-md p-0.5 bg-slate-100 border border-slate-200 text-[11px] font-semibold">
                      <button
                        type="button"
                        onClick={() => setRole(rec.id, "to")}
                        className={`px-2.5 py-0.5 rounded transition ${
                          isTo
                            ? "bg-sky-600 text-white shadow-sm font-bold"
                            : "text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                        }`}
                        title="Set this recipient to TO"
                      >
                        TO
                      </button>
                      <button
                        type="button"
                        onClick={() => setRole(rec.id, "cc")}
                        className={`px-2.5 py-0.5 rounded transition ${
                          !isTo
                            ? "bg-purple-600 text-white shadow-sm font-bold"
                            : "text-slate-500 hover:text-slate-800 hover:bg-slate-200/60"
                        }`}
                        title="Set this recipient to CC"
                      >
                        CC
                      </button>
                    </div>

                    {/* Delete button */}
                    <button
                      type="button"
                      onClick={() => removeRecipient(rec.id)}
                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                      title="Remove recipient"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Inline Add Recipient Form */}
        {showAddForm ? (
          <div className="p-2.5 rounded-lg bg-white border border-teal-200 shadow-sm flex items-center gap-2">
            <input
              type="email"
              value={newEmailInput}
              autoFocus
              placeholder="Enter email address (e.g. manager@hotel.com)"
              onChange={(e) => setNewEmailInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddSubmit();
                } else if (e.key === "Escape") {
                  setShowAddForm(false);
                  setNewEmailInput("");
                }
              }}
              className="flex-1 px-2.5 py-1 rounded border border-slate-200 text-[12.5px] font-mono outline-none focus:ring-1 focus:ring-teal-500"
            />
            {/* Choose role for the new recipient */}
            <div className="inline-flex rounded-md p-0.5 bg-slate-100 border border-slate-200 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setNewEmailRole("to")}
                className={`px-2 py-0.5 rounded transition ${
                  newEmailRole === "to" ? "bg-sky-600 text-white font-bold" : "text-slate-500"
                }`}
              >
                As TO
              </button>
              <button
                type="button"
                onClick={() => setNewEmailRole("cc")}
                className={`px-2 py-0.5 rounded transition ${
                  newEmailRole === "cc" ? "bg-purple-600 text-white font-bold" : "text-slate-500"
                }`}
              >
                As CC
              </button>
            </div>
            <button
              type="button"
              onClick={handleAddSubmit}
              className="px-3 py-1 rounded bg-teal-700 text-white text-[12px] font-medium hover:bg-teal-800 transition"
            >
              Add
            </button>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setNewEmailInput("");
              }}
              className="p-1 text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowAddForm(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[12px] text-teal-700 hover:bg-teal-50 border border-dashed border-teal-300 transition font-medium"
          >
            <Plus className="w-3.5 h-3.5" />
            Add recipient
          </button>
        )}

        {/* Subject & Attachment preview */}
        <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between text-[12px] text-slate-600">
          <div className="flex items-center gap-2 truncate">
            <span className="font-semibold text-slate-700">Subject:</span>
            <span className="truncate text-slate-900 font-medium">{tmpl.subject}</span>
          </div>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white text-slate-700 border border-slate-200 font-mono text-[11px] flex-shrink-0">
            <Paperclip className="w-3 h-3 text-slate-400" />
            Outstanding - {customer.customer_name}.pdf
          </span>
        </div>
      </div>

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
                src="/platform-logo.png"
                alt="Odoo Ops Suite"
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
