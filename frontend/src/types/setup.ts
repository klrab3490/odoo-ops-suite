export interface SetupUserPublic {
  username: string;
  display_name: string;
  role: "admin" | "user";
  created_at: string;
}

export interface OdooInstanceProfile {
  id: string;
  name: string;
  odoo_url: string;
  odoo_db: string;
  odoo_username: string;
  has_odoo_api_key: boolean;
  odoo_api_key_masked: string;
  odoo_ssl_verify: boolean;
  is_active: boolean;
}

export interface OdooInstanceUpsertPayload {
  id?: string;
  name: string;
  odoo_url: string;
  odoo_db: string;
  odoo_username: string;
  odoo_api_key?: string;
  odoo_ssl_verify: boolean;
  activate?: boolean;
}

export interface SetupConfigResponse {
  odoo_url: string;
  odoo_db: string;
  odoo_username: string;
  has_odoo_api_key: boolean;
  odoo_api_key_masked: string;
  odoo_ssl_verify: boolean;
  active_instance_id?: string | null;
  instances: OdooInstanceProfile[];
  data_dir: string;
  db_path: string;
  db_exists: boolean;
  email_mode: "smtp" | "odoo";
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  has_smtp_password: boolean;
  smtp_from_email: string;
  smtp_from_name: string;
  require_login: boolean;
  has_api_key: boolean;
  users: SetupUserPublic[];
  is_configured: boolean;
}

export interface SetupConfigUpdatePayload {
  odoo_url?: string;
  odoo_db?: string;
  odoo_username?: string;
  odoo_api_key?: string;
  odoo_ssl_verify?: boolean;
  email_mode?: "smtp" | "odoo";
  smtp_host?: string;
  smtp_port?: number;
  smtp_user?: string;
  smtp_password?: string;
  smtp_from_email?: string;
  smtp_from_name?: string;
  require_login?: boolean;
  api_key?: string;
}

export interface OdooTestResponse {
  connected: boolean;
  server_version?: string | null;
  authenticated_uid?: number | null;
  error?: string | null;
}

export interface VersionCheckResponse {
  current_version: string;
  github_repo: string;
  update_check_enabled?: boolean;
  is_windows_app?: boolean;
  update_available: boolean;
  latest_version?: string | null;
  release_name?: string | null;
  release_url?: string | null;
  download_url?: string | null;
  windows_installer_url?: string | null;
  docker_compose_url?: string | null;
  server_release_url?: string | null;
  published_at?: string | null;
  release_notes?: string | null;
  check_error?: string | null;
}

export interface WindowsUpdateInstallResponse {
  started: boolean;
  version?: string | null;
  installer_path?: string | null;
  message: string;
}
