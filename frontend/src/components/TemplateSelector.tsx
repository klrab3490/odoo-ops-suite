"use client";

import React from "react";
import { MailCheck } from "lucide-react";
import { ReminderLevel } from "@/types/odoo";
import { REMINDER_TEMPLATES } from "@/lib/templates";

interface TemplateSelectorProps {
  selectedTemplate: ReminderLevel;
  onSelectTemplate: (template: ReminderLevel) => void;
  customNote: string;
  onCustomNoteChange: (note: string) => void;
}

export function TemplateSelector({
  selectedTemplate,
  onSelectTemplate,
  customNote,
  onCustomNoteChange,
}: TemplateSelectorProps) {
  const templates = Object.values(REMINDER_TEMPLATES);

  return (
    <div className="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-xs space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div className="flex items-center space-x-2">
          <MailCheck className="w-5 h-5 text-teal-600" />
          <h2 className="text-sm font-bold text-slate-900 uppercase tracking-wide">
            1. Select Email Escalation Template
          </h2>
        </div>
        <span className="text-xs text-slate-500 hidden sm:inline">
          Choose tone based on payment delay &amp; risk
        </span>
      </div>

      {/* Escalation Tiered Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {templates.map((tmpl) => {
          const isSelected = selectedTemplate === tmpl.id;
          let borderColor = "border-slate-200 hover:border-slate-300";
          let bgColor = "hover:bg-slate-50/60";

          if (isSelected) {
            if (tmpl.id === "urgent_supply_hold") {
              borderColor = "border-rose-600 ring-2 ring-rose-600/20";
              bgColor = "bg-rose-50/30";
            } else if (tmpl.id === "urgent_payment") {
              borderColor = "border-orange-600 ring-2 ring-orange-600/20";
              bgColor = "bg-orange-50/30";
            } else if (tmpl.id === "credit_exceeded") {
              borderColor = "border-amber-600 ring-2 ring-amber-600/20";
              bgColor = "bg-amber-50/30";
            } else if (tmpl.id === "pending_payment") {
              borderColor = "border-sky-600 ring-2 ring-sky-600/20";
              bgColor = "bg-sky-50/30";
            } else {
              borderColor = "border-teal-600 ring-2 ring-teal-600/20";
              bgColor = "bg-teal-50/30";
            }
          }

          return (
            <label
              key={tmpl.id}
              onClick={() => onSelectTemplate(tmpl.id)}
              className={`relative flex flex-col p-4 border-2 rounded-xl cursor-pointer transition-all ${borderColor} ${bgColor}`}
            >
              <div className="flex items-center justify-between mb-2">
                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${tmpl.badgeColor}`}
                >
                  {tmpl.badgeLabel}
                </span>
                <input
                  type="radio"
                  name="email-template"
                  value={tmpl.id}
                  checked={isSelected}
                  onChange={() => onSelectTemplate(tmpl.id)}
                  className={`h-4 w-4 ${
                    tmpl.id === "urgent_supply_hold"
                      ? "text-rose-600 focus:ring-rose-500"
                      : tmpl.id === "urgent_payment"
                      ? "text-orange-600 focus:ring-orange-500"
                      : tmpl.id === "credit_exceeded"
                      ? "text-amber-600 focus:ring-amber-500"
                      : tmpl.id === "pending_payment"
                      ? "text-sky-600 focus:ring-sky-500"
                      : "text-teal-600 focus:ring-teal-500"
                  }`}
                />
              </div>
              <span className="font-bold text-slate-900 text-sm">{tmpl.name}</span>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">{tmpl.description}</p>
              <div className="mt-3 pt-2 border-t border-slate-100 text-[11px] text-slate-500 font-medium truncate">
                Subj: {tmpl.subject}
              </div>
            </label>
          );
        })}
      </div>

      {/* Custom Note from Accounts */}
      <div className="pt-1">
        <label
          htmlFor="custom-note"
          className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5"
        >
          Optional Special Note from Accounts (Injected directly into email body):
        </label>
        <input
          id="custom-note"
          type="text"
          value={customNote}
          onChange={(e) => onCustomNoteChange(e.target.value)}
          placeholder="e.g., Please arrange payment before Thursday to avoid holds on upcoming gas deliveries."
          className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600 bg-slate-50 transition"
        />
      </div>
    </div>
  );
}
