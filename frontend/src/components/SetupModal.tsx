"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Settings,
  Database,
  Users,
  Mail,
  Download,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Trash2,
  UserPlus,
  RefreshCw,
  ExternalLink,
  ShieldCheck,
  Plus,
  Server,
  HardDrive,
} from "lucide-react";
import { Dialog, buttonStyles } from "./Dialog";
import {
  OdooInstanceProfile,
  OdooTestResponse,
  SetupConfigResponse,
  VersionCheckResponse,
} from "@/types/setup";
import {
  activateOdooInstance,
  deleteOdooInstance,
  fetchSetupConfig,
  updateSetupConfig,
  testOdooSetupConnection,
  upsertOdooInstance,
  upsertSetupUser,
  deleteSetupUser,
  fetchVersionCheck,
  installWindowsUpdate,
} from "@/lib/api";

interface SetupModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
  onToast: (msg: string, type: "success" | "error" | "info") => void;
  initialTab?: "odoo" | "users" | "email" | "updates";
  versionInfo?: VersionCheckResponse | null;
  onVersionUpdated?: (v: VersionCheckResponse) => void;
}

export function SetupModal({
  open,
  onClose,
  onSaved,
  onToast,
  initialTab = "odoo",
  versionInfo,
  onVersionUpdated,
}: SetupModalProps) {
  const [tab, setTab] = useState<"odoo" | "users" | "email" | "updates">(initialTab);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<OdooTestResponse | null>(null);

  const [config, setConfig] = useState<SetupConfigResponse | null>(null);

  // Odoo fields
  const [editingInstanceId, setEditingInstanceId] = useState<string | null>(null);
  const [instanceName, setInstanceName] = useState("");
  const [odooUrl, setOdooUrl] = useState("");
  const [odooDb, setOdooDb] = useState("");
  const [odooUsername, setOdooUsername] = useState("");
  const [odooApiKey, setOdooApiKey] = useState("");
  const [showOdooKey, setShowOdooKey] = useState(false);
  const [odooSslVerify, setOdooSslVerify] = useState(true);

  // Email / SMTP fields
  const [emailMode, setEmailMode] = useState<"smtp" | "odoo">("smtp");
  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState(587);
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPassword, setSmtpPassword] = useState("");
  const [smtpFromEmail, setSmtpFromEmail] = useState("");
  const [smtpFromName, setSmtpFromName] = useState("");

  // Access & User Logins
  const [requireLogin, setRequireLogin] = useState(false);
  const [newUsername, setNewUsername] = useState("");
  const [newDisplayName, setNewDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newRole, setNewRole] = useState<"admin" | "user">("user");
  const [isAddingUser, setIsAddingUser] = useState(false);

  // Version check
  const [checkedVersion, setCheckedVersion] = useState<VersionCheckResponse | null>(null);
  const [isCheckingVersion, setIsCheckingVersion] = useState(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false);
  const activeVersion = checkedVersion ?? versionInfo ?? null;

  const applyConfigData = useCallback((data: SetupConfigResponse) => {
    setConfig(data);
    const active = data.instances.find((i) => i.is_active) || data.instances[0];
    setEditingInstanceId(active?.id || null);
    setInstanceName(active?.name || "Primary Odoo");
    setOdooUrl(data.odoo_url || "");
    setOdooDb(data.odoo_db || "");
    setOdooUsername(data.odoo_username || "");
    setOdooApiKey("");
    setOdooSslVerify(data.odoo_ssl_verify);
    setEmailMode(data.email_mode);
    setSmtpHost(data.smtp_host || "");
    setSmtpPort(data.smtp_port || 587);
    setSmtpUser(data.smtp_user || "");
    setSmtpPassword("");
    setSmtpFromEmail(data.smtp_from_email || "");
    setSmtpFromName(data.smtp_from_name || "");
    setRequireLogin(data.require_login);
  }, []);

  const loadConfig = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await fetchSetupConfig();
      applyConfigData(data);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to load setup: ${msg}`, "error");
    } finally {
      setIsLoading(false);
    }
  }, [applyConfigData, onToast]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    async function syncOnOpen() {
      try {
        const data = await fetchSetupConfig();
        if (!cancelled) {
          applyConfigData(data);
          setTab(initialTab);
          setTestResult(null);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : String(err);
          onToast(`Failed to load setup: ${msg}`, "error");
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    syncOnOpen();
    return () => {
      cancelled = true;
    };
  }, [open, initialTab, applyConfigData, onToast]);

  const handleTestOdoo = async () => {
    setIsTesting(true);
    setTestResult(null);
    try {
      const res = await testOdooSetupConnection({
        odoo_url: odooUrl,
        odoo_db: odooDb,
        odoo_username: odooUsername,
        odoo_api_key: odooApiKey || undefined,
        odoo_ssl_verify: odooSslVerify,
      });
      setTestResult(res);
    } catch (err: unknown) {
      setTestResult({
        connected: false,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleSaveSettings = async () => {
    setIsSaving(true);
    try {
      let updated: SetupConfigResponse;
      if (tab === "odoo") {
        updated = await upsertOdooInstance({
          id: editingInstanceId || undefined,
          name: instanceName.trim() || odooDb.trim() || "Odoo Instance",
          odoo_url: odooUrl,
          odoo_db: odooDb,
          odoo_username: odooUsername,
          ...(odooApiKey ? { odoo_api_key: odooApiKey } : {}),
          odoo_ssl_verify: odooSslVerify,
          activate: true,
        });
      } else {
        updated = await updateSetupConfig({
          email_mode: emailMode,
          smtp_host: smtpHost,
          smtp_port: Number(smtpPort) || 587,
          smtp_user: smtpUser,
          ...(smtpPassword ? { smtp_password: smtpPassword } : {}),
          smtp_from_email: smtpFromEmail,
          smtp_from_name: smtpFromName,
          require_login: requireLogin,
        });
      }
      applyConfigData(updated);
      setSmtpPassword("");
      onToast("Setup saved and Odoo client reconfigured!", "success");
      onSaved();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to save setup: ${msg}`, "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSelectInstanceToEdit = (inst: OdooInstanceProfile) => {
    setEditingInstanceId(inst.id);
    setInstanceName(inst.name);
    setOdooUrl(inst.odoo_url);
    setOdooDb(inst.odoo_db);
    setOdooUsername(inst.odoo_username);
    setOdooApiKey("");
    setOdooSslVerify(inst.odoo_ssl_verify);
    setTestResult(null);
  };

  const handleNewInstance = () => {
    setEditingInstanceId(null);
    setInstanceName("");
    setOdooUrl("");
    setOdooDb("");
    setOdooUsername("");
    setOdooApiKey("");
    setOdooSslVerify(true);
    setTestResult(null);
  };

  const handleActivateInstance = async (instanceId: string) => {
    try {
      const updated = await activateOdooInstance(instanceId);
      applyConfigData(updated);
      onToast("Switched active Odoo instance!", "success");
      onSaved();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to switch instance: ${msg}`, "error");
    }
  };

  const handleDeleteInstance = async (instanceId: string) => {
    try {
      const updated = await deleteOdooInstance(instanceId);
      applyConfigData(updated);
      onToast("Removed Odoo instance profile.", "info");
      onSaved();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to delete instance: ${msg}`, "error");
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUsername.trim() || !newPassword) {
      onToast("Username and password are required.", "error");
      return;
    }
    setIsAddingUser(true);
    try {
      await upsertSetupUser({
        username: newUsername.trim(),
        display_name: newDisplayName.trim() || newUsername.trim(),
        password: newPassword,
        role: newRole,
      });
      setNewUsername("");
      setNewDisplayName("");
      setNewPassword("");
      await loadConfig();
      onToast("User login saved!", "success");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to save user: ${msg}`, "error");
    } finally {
      setIsAddingUser(false);
    }
  };

  const handleDeleteUser = async (username: string) => {
    try {
      await deleteSetupUser(username);
      await loadConfig();
      onToast(`Removed user '${username}'.`, "info");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Failed to delete user: ${msg}`, "error");
    }
  };

  const handleCheckUpdates = async () => {
    setIsCheckingVersion(true);
    try {
      const v = await fetchVersionCheck(true);
      setCheckedVersion(v);
      onVersionUpdated?.(v);
      if (v.update_available) {
        onToast(`New version v${v.latest_version} is available!`, "info");
      } else if (!v.check_error) {
        onToast(`You are on the latest version (v${v.current_version}).`, "success");
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Update check failed: ${msg}`, "error");
    } finally {
      setIsCheckingVersion(false);
    }
  };

  const handleInstallWindowsUpdate = async () => {
    setIsInstallingUpdate(true);
    try {
      const res = await installWindowsUpdate();
      onToast(res.message, res.started ? "success" : "info");
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      onToast(`Auto-update failed: ${msg}`, "error");
      setIsInstallingUpdate(false);
    }
  };

  const modalTabs = [
    { id: "odoo" as const, label: "Odoo Login & Token", Icon: Database },
    { id: "users" as const, label: "User Logins", Icon: Users },
    { id: "email" as const, label: "Email / SMTP", Icon: Mail },
    {
      id: "updates" as const,
      label: "Updates",
      Icon: Download,
      badge: activeVersion?.update_available ? "New" : undefined,
    },
  ];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="max-w-2xl"
      icon={<Settings className="w-[18px] h-[18px]" />}
      title="System setup & logins"
      description="Configure your Odoo credentials, API token, app user logins, and check for Windows Docker updates."
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonStyles.secondary}>
            Close
          </button>
          {tab !== "updates" && (
            <button
              type="button"
              onClick={handleSaveSettings}
              disabled={isSaving || isLoading}
              className={buttonStyles.primary}
            >
              {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              Save setup
            </button>
          )}
        </>
      }
    >
      {/* Sub-tabs */}
      <div className="px-6 border-b border-slate-200 flex items-center gap-4 overflow-x-auto bg-slate-50/60">
        {modalTabs.map(({ id, label, Icon, badge }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-1.5 py-2.5 border-b-2 text-[12.5px] font-medium whitespace-nowrap transition ${
                active
                  ? "border-teal-700 text-slate-900"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${active ? "text-teal-700" : "text-slate-400"}`} />
              {label}
              {badge && (
                <span className="px-1.5 py-px rounded-full text-[10px] font-semibold bg-teal-600 text-white">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="px-6 py-5 max-h-[65vh] overflow-y-auto space-y-4">
        {isLoading ? (
          <div className="py-10 flex items-center justify-center gap-2 text-[13px] text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin text-teal-700" />
            Loading configuration…
          </div>
        ) : (
          <>
            {/* TAB 1: ODOO LOGIN & TOKEN */}
            {tab === "odoo" && (
              <div className="space-y-4">
                {/* Saved Instances / DB Switcher */}
                {config && config.instances.length > 0 && (
                  <div className="rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200/80 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-semibold text-slate-700 flex items-center gap-1.5">
                        <Server className="w-3.5 h-3.5 text-teal-700" />
                        Odoo instances & databases ({config.instances.length})
                      </span>
                      <button
                        type="button"
                        onClick={handleNewInstance}
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-teal-700 hover:text-teal-800"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add instance / DB
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {config.instances.map((inst) => (
                        <div
                          key={inst.id}
                          className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-[12.5px] ring-1 ring-inset transition ${
                            inst.is_active
                              ? "bg-white ring-teal-600/30 shadow-xs"
                              : "bg-white/60 ring-slate-200/70"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectInstanceToEdit(inst)}
                            className="text-left min-w-0 flex-1"
                          >
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-slate-900 truncate">{inst.name}</span>
                              {inst.is_active && (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-600/20">
                                  Active
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate font-mono">
                              {inst.odoo_db} · {inst.odoo_url}
                            </div>
                          </button>
                          <div className="flex items-center gap-1.5 flex-shrink-0">
                            {!inst.is_active && (
                              <button
                                type="button"
                                onClick={() => handleActivateInstance(inst.id)}
                                className="px-2 py-1 rounded text-[11.5px] font-medium bg-slate-900 text-white hover:bg-slate-800"
                              >
                                Use
                              </button>
                            )}
                            {config.instances.length > 1 && (
                              <button
                                type="button"
                                onClick={() => handleDeleteInstance(inst.id)}
                                className="p-1 text-slate-400 hover:text-rose-600"
                                aria-label={`Delete ${inst.name}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[12.5px] font-medium text-slate-700 mb-1">
                      Instance label {editingInstanceId === null && <span className="text-teal-700 font-normal">· creating new profile</span>}
                    </label>
                    <input
                      type="text"
                      value={instanceName}
                      onChange={(e) => setInstanceName(e.target.value)}
                      placeholder="e.g. Obaid Gases Prod or My Existing DB"
                      className="w-full px-3 py-2 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[12.5px] font-medium text-slate-700 mb-1">
                      Odoo URL
                    </label>
                    <input
                      type="url"
                      value={odooUrl}
                      onChange={(e) => setOdooUrl(e.target.value)}
                      placeholder="https://your-company.odoo.com"
                      className="w-full px-3 py-2 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-medium text-slate-700 mb-1">
                      Database name
                    </label>
                    <input
                      type="text"
                      value={odooDb}
                      onChange={(e) => setOdooDb(e.target.value)}
                      placeholder="production_db"
                      className="w-full px-3 py-2 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                    />
                  </div>
                  <div>
                    <label className="block text-[12.5px] font-medium text-slate-700 mb-1">
                      Odoo username / email
                    </label>
                    <input
                      type="text"
                      value={odooUsername}
                      onChange={(e) => setOdooUsername(e.target.value)}
                      placeholder="admin@company.com"
                      className="w-full px-3 py-2 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[12.5px] font-medium text-slate-700 mb-1">
                      Odoo API token / password{" "}
                      {config?.has_odoo_api_key && (
                        <span className="font-normal text-slate-400">
                          · saved ({config.odoo_api_key_masked}) — leave blank to keep current
                        </span>
                      )}
                    </label>
                    <div className="relative">
                      <input
                        type={showOdooKey ? "text" : "password"}
                        value={odooApiKey}
                        onChange={(e) => setOdooApiKey(e.target.value)}
                        placeholder={config?.has_odoo_api_key ? "Enter new token to replace" : "Paste Odoo API key or password"}
                        className="w-full pl-3 pr-10 py-2 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                      />
                      <button
                        type="button"
                        onClick={() => setShowOdooKey((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                        aria-label={showOdooKey ? "Hide token" : "Show token"}
                      >
                        {showOdooKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <label className="inline-flex items-center gap-2 text-[12.5px] text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={odooSslVerify}
                      onChange={(e) => setOdooSslVerify(e.target.checked)}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                    Verify SSL certificate
                  </label>

                  <button
                    type="button"
                    onClick={handleTestOdoo}
                    disabled={isTesting || !odooUrl || !odooDb || !odooUsername}
                    className={buttonStyles.secondary}
                  >
                    {isTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    Test connection
                  </button>
                </div>

                {testResult && (
                  <div
                    className={`rounded-lg p-3 text-[12.5px] flex items-start gap-2 ring-1 ring-inset ${
                      testResult.connected
                        ? "bg-emerald-50 text-emerald-800 ring-emerald-600/20"
                        : "bg-rose-50 text-rose-800 ring-rose-600/20"
                    }`}
                  >
                    {testResult.connected ? (
                      <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-600" />
                    ) : (
                      <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5 text-rose-600" />
                    )}
                    <div>
                      {testResult.connected ? (
                        <span>
                          Connected to Odoo {testResult.server_version} (UID: {testResult.authenticated_uid}). Click{" "}
                          <strong>Save setup</strong> to apply.
                        </span>
                      ) : (
                        <span>Connection failed: {testResult.error}</span>
                      )}
                    </div>
                  </div>
                )}

                {config?.data_dir && (
                  <div className="rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200/80 px-3 py-2 text-[11.5px] text-slate-500 flex items-center gap-2">
                    <HardDrive className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    <span className="truncate">
                      Local DB & config folder: <code className="font-mono text-slate-700">{config.data_dir}</code>
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* TAB 2: USER LOGINS */}
            {tab === "users" && (
              <div className="space-y-4">
                <div className="rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200/80 p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[13px] font-medium text-slate-900">Require user login</div>
                    <div className="text-[12px] text-slate-500">
                      Prompt users to sign in before accessing the dashboard.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={requireLogin}
                    onChange={(e) => setRequireLogin(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                </div>

                <form onSubmit={handleAddUser} className="space-y-3 rounded-lg ring-1 ring-slate-200 p-3.5">
                  <div className="text-[12.5px] font-semibold text-slate-800 flex items-center gap-1.5">
                    <UserPlus className="w-3.5 h-3.5 text-teal-700" />
                    Add or update user login
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={newUsername}
                      onChange={(e) => setNewUsername(e.target.value)}
                      placeholder="Username (e.g. rahul)"
                      className="px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                    />
                    <input
                      type="text"
                      value={newDisplayName}
                      onChange={(e) => setNewDisplayName(e.target.value)}
                      placeholder="Display name"
                      className="px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                    />
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Password (min 4 chars)"
                      className="px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        value={newRole}
                        onChange={(e) => setNewRole(e.target.value as "admin" | "user")}
                        className="flex-1 px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                      <button type="submit" disabled={isAddingUser} className={buttonStyles.primary}>
                        {isAddingUser ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Add"}
                      </button>
                    </div>
                  </div>
                </form>

                <div className="space-y-1.5">
                  <div className="text-[12px] font-medium text-slate-500">
                    Configured users ({config?.users.length || 0})
                  </div>
                  {!config?.users.length ? (
                    <div className="text-[12.5px] text-slate-400 py-4 text-center rounded-lg ring-1 ring-dashed ring-slate-200">
                      No user logins configured yet.
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
                      {config.users.map((u) => (
                        <li key={u.username} className="px-3.5 py-2.5 flex items-center justify-between text-[13px]">
                          <div>
                            <span className="font-medium text-slate-900">{u.display_name}</span>
                            <span className="ml-2 font-mono text-[11.5px] text-slate-500">@{u.username}</span>
                            <span className="ml-2 px-1.5 py-0.5 rounded text-[10.5px] uppercase font-semibold bg-slate-100 text-slate-600">
                              {u.role}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u.username)}
                            className="p-1 text-slate-400 hover:text-rose-600 transition"
                            aria-label={`Delete ${u.username}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: EMAIL / SMTP */}
            {tab === "email" && (
              <div className="space-y-3.5">
                <div>
                  <label className="block text-[12.5px] font-medium text-slate-700 mb-1">Email mode</label>
                  <select
                    value={emailMode}
                    onChange={(e) => setEmailMode(e.target.value as "smtp" | "odoo")}
                    className="w-full px-3 py-2 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600/40"
                  >
                    <option value="smtp">Direct SMTP (Python aiosmtplib)</option>
                    <option value="odoo">Odoo Mail Engine (mail.mail)</option>
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[12px] font-medium text-slate-700 mb-1">SMTP Host</label>
                    <input
                      type="text"
                      value={smtpHost}
                      onChange={(e) => setSmtpHost(e.target.value)}
                      className="w-full px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-slate-700 mb-1">SMTP Port</label>
                    <input
                      type="number"
                      value={smtpPort}
                      onChange={(e) => setSmtpPort(Number(e.target.value))}
                      className="w-full px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-slate-700 mb-1">SMTP Username</label>
                    <input
                      type="text"
                      value={smtpUser}
                      onChange={(e) => setSmtpUser(e.target.value)}
                      className="w-full px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-slate-700 mb-1">
                      SMTP Password {config?.has_smtp_password ? "(saved)" : ""}
                    </label>
                    <input
                      type="password"
                      value={smtpPassword}
                      onChange={(e) => setSmtpPassword(e.target.value)}
                      placeholder={config?.has_smtp_password ? "Leave blank to keep" : "App password"}
                      className="w-full px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-slate-700 mb-1">From Email</label>
                    <input
                      type="email"
                      value={smtpFromEmail}
                      onChange={(e) => setSmtpFromEmail(e.target.value)}
                      className="w-full px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-slate-700 mb-1">From Name</label>
                    <input
                      type="text"
                      value={smtpFromName}
                      onChange={(e) => setSmtpFromName(e.target.value)}
                      className="w-full px-3 py-1.5 text-[13px] rounded-lg bg-slate-50 ring-1 ring-inset ring-slate-200"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* TAB 4: UPDATES & WINDOWS DOCKER */}
            {tab === "updates" && (
              <div className="space-y-4">
                <div className="rounded-xl bg-slate-50 ring-1 ring-inset ring-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-[12px] text-slate-500">Installed version</div>
                    <div className="text-[18px] font-semibold text-slate-900 font-mono">
                      v{activeVersion?.current_version || "1.0.0"}
                    </div>
                    <div className="text-[11.5px] text-slate-400 mt-0.5">
                      GitHub repo: {activeVersion?.github_repo || "klrab3490/odoo-ops-suite"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleCheckUpdates}
                    disabled={isCheckingVersion}
                    className={buttonStyles.secondary}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingVersion ? "animate-spin" : ""}`} />
                    Check for updates
                  </button>
                </div>

                {activeVersion?.update_available ? (
                  <div className="rounded-xl bg-teal-50/80 ring-1 ring-inset ring-teal-600/20 p-4 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-[14px] font-semibold text-teal-950">
                          New version available: v{activeVersion.latest_version}
                        </div>
                        {activeVersion.release_name && (
                          <div className="text-[12.5px] text-teal-800 mt-0.5">{activeVersion.release_name}</div>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {activeVersion.is_windows_app && activeVersion.windows_installer_url && (
                          <button
                            type="button"
                            onClick={handleInstallWindowsUpdate}
                            disabled={isInstallingUpdate}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-[12px] font-semibold transition"
                          >
                            {isInstallingUpdate ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="w-3.5 h-3.5" />
                            )}
                            {isInstallingUpdate ? "Downloading & installing…" : "Update & Restart"}
                          </button>
                        )}
                        {activeVersion.windows_installer_url && (
                          <a
                            href={activeVersion.windows_installer_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[12px] font-semibold transition"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Windows App (.exe)
                            <ExternalLink className="w-3 h-3 opacity-80" />
                          </a>
                        )}
                        {activeVersion.docker_compose_url && (
                          <a
                            href={activeVersion.docker_compose_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-semibold transition"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Docker Compose (.zip)
                            <ExternalLink className="w-3 h-3 opacity-80" />
                          </a>
                        )}
                        {activeVersion.server_release_url && (
                          <a
                            href={activeVersion.server_release_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-800 ring-1 ring-inset ring-slate-300 text-[12px] font-semibold transition"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Server Release (.zip)
                            <ExternalLink className="w-3 h-3 opacity-80" />
                          </a>
                        )}
                        {!activeVersion.windows_installer_url &&
                          !activeVersion.docker_compose_url &&
                          !activeVersion.server_release_url && (
                            <a
                              href={activeVersion.download_url || activeVersion.release_url || "#"}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[12.5px] font-semibold transition"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Download new version
                              <ExternalLink className="w-3 h-3 opacity-80" />
                            </a>
                          )}
                      </div>
                    </div>
                    {activeVersion.release_notes && (
                      <pre className="text-[12px] text-teal-900/90 whitespace-pre-wrap font-sans bg-white/70 rounded-lg p-3 ring-1 ring-teal-600/10 max-h-40 overflow-y-auto">
                        {activeVersion.release_notes}
                      </pre>
                    )}
                    <div className="text-[12px] text-teal-900">
                      On Windows Docker Desktop, run <code className="px-1.5 py-0.5 rounded bg-white/80 font-mono">update-windows.bat</code> or{" "}
                      <code className="px-1.5 py-0.5 rounded bg-white/80 font-mono">docker compose -f docker-compose.windows.yml pull && docker compose -f docker-compose.windows.yml up -d</code>.
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl bg-white ring-1 ring-slate-200 p-4 text-[13px] text-slate-600">
                    {activeVersion?.check_error
                      ? `Update status: ${activeVersion.check_error}`
                      : "You are running the latest published version."}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Dialog>
  );
}
