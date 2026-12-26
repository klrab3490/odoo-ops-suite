import os
import tempfile
import unittest
from unittest.mock import MagicMock, patch
from fastapi.testclient import TestClient

from app.main import app
from app.services import setup_service


class TestSetupAPI(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)
        self.tmpdir = tempfile.TemporaryDirectory()
        self.orig_setup_path = setup_service.SETUP_FILE_PATH
        self.orig_data_dir = setup_service.settings.DATA_DIR
        setup_service.SETUP_FILE_PATH = os.path.join(self.tmpdir.name, "setup_config.json")
        setup_service.settings.DATA_DIR = self.tmpdir.name
        setup_service._VERSION_CACHE["data"] = None
        setup_service._VERSION_CACHE["timestamp"] = 0.0

    def tearDown(self):
        setup_service.SETUP_FILE_PATH = self.orig_setup_path
        setup_service.settings.DATA_DIR = self.orig_data_dir
        self.tmpdir.cleanup()

    def test_get_and_update_setup_config(self):
        res = self.client.put(
            "/api/v1/setup",
            json={
                "odoo_url": "https://demo.odoo.com/",
                "odoo_db": "demo_db",
                "odoo_username": "rahul@example.com",
                "odoo_api_key": "secret-token-1234",
                "odoo_ssl_verify": True,
                "require_login": False,
            },
        )
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertEqual(data["odoo_url"], "https://demo.odoo.com")
        self.assertEqual(data["odoo_db"], "demo_db")
        self.assertEqual(data["odoo_username"], "rahul@example.com")
        self.assertTrue(data["has_odoo_api_key"])
        self.assertTrue(data["odoo_api_key_masked"].endswith("1234"))
        self.assertTrue(data["is_configured"])

    def test_multi_instance_odoo_profiles(self):
        # Add first instance
        res1 = self.client.post(
            "/api/v1/setup/instances",
            json={
                "name": "Obaid Gases Prod",
                "odoo_url": "https://prod.odoo.com",
                "odoo_db": "prod_db",
                "odoo_username": "admin@prod.com",
                "odoo_api_key": "prod-token",
                "odoo_ssl_verify": True,
                "activate": True,
            },
        )
        self.assertEqual(res1.status_code, 200)

        # Add second instance (e.g. user's own existing DB)
        res2 = self.client.post(
            "/api/v1/setup/instances",
            json={
                "name": "Company 2 DB",
                "odoo_url": "https://second.odoo.com",
                "odoo_db": "second_db",
                "odoo_username": "user@second.com",
                "odoo_api_key": "second-token",
                "odoo_ssl_verify": True,
                "activate": True,
            },
        )
        self.assertEqual(res2.status_code, 200)
        d2 = res2.json()
        self.assertEqual(d2["odoo_db"], "second_db")
        self.assertGreaterEqual(len(d2["instances"]), 2)

        # Switch back to first instance
        first_id = next(i["id"] for i in d2["instances"] if i["odoo_db"] == "prod_db")
        act_res = self.client.post(f"/api/v1/setup/instances/{first_id}/activate")
        self.assertEqual(act_res.status_code, 200)
        self.assertEqual(act_res.json()["odoo_db"], "prod_db")

    def test_user_login_lifecycle(self):
        create_res = self.client.post(
            "/api/v1/setup/users",
            json={
                "username": "rahul",
                "display_name": "Rahul",
                "password": "mypassword123",
                "role": "admin",
            },
        )
        self.assertEqual(create_res.status_code, 200)
        self.assertEqual(create_res.json()["username"], "rahul")

        ok_login = self.client.post(
            "/api/v1/setup/login",
            json={"username": "rahul", "password": "mypassword123"},
        )
        self.assertEqual(ok_login.status_code, 200)
        self.assertTrue(ok_login.json()["authenticated"])

        bad_login = self.client.post(
            "/api/v1/setup/login",
            json={"username": "rahul", "password": "wrong"},
        )
        self.assertEqual(bad_login.status_code, 401)

        del_res = self.client.delete("/api/v1/setup/users/rahul")
        self.assertEqual(del_res.status_code, 200)

    @patch("app.routers.setup.OdooClient")
    def test_test_odoo_connection(self, mock_client_cls):
        inst = MagicMock()
        inst.get_server_version.return_value = {"server_version": "18.0"}
        inst.authenticate.return_value = 2
        mock_client_cls.return_value = inst

        res = self.client.post(
            "/api/v1/setup/test-odoo",
            json={
                "odoo_url": "https://demo.odoo.com",
                "odoo_db": "demo_db",
                "odoo_username": "rahul@example.com",
                "odoo_api_key": "tok",
                "odoo_ssl_verify": True,
            },
        )
        self.assertEqual(res.status_code, 200)
        self.assertTrue(res.json()["connected"])
        self.assertEqual(res.json()["server_version"], "18.0")
        self.assertEqual(res.json()["authenticated_uid"], 2)

    @patch("app.routers.setup.OdooClient")
    def test_test_odoo_never_sends_saved_key_to_other_url(self, mock_client_cls):
        self.client.post("/api/v1/setup/instances", json={
            "name": "Prod", "odoo_url": "https://prod.odoo.com", "odoo_db": "prod_db",
            "odoo_username": "admin@prod.com", "odoo_api_key": "prod-token",
            "odoo_ssl_verify": True, "activate": True,
        })
        res = self.client.post("/api/v1/setup/test-odoo", json={
            "odoo_url": "https://attacker.example.com", "odoo_db": "x",
            "odoo_username": "y", "odoo_ssl_verify": True,
        })
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.json()["connected"])
        mock_client_cls.assert_not_called()

        inst = MagicMock()
        inst.get_server_version.return_value = {"server_version": "18.0"}
        inst.authenticate.return_value = 2
        mock_client_cls.return_value = inst
        res2 = self.client.post("/api/v1/setup/test-odoo", json={
            "odoo_url": "https://prod.odoo.com/", "odoo_db": "prod_db",
            "odoo_username": "admin@prod.com", "odoo_ssl_verify": True,
        })
        self.assertTrue(res2.json()["connected"])
        self.assertEqual(mock_client_cls.call_args.kwargs["api_key"], "prod-token")

    def test_activating_instance_without_key_does_not_reuse_previous_key(self):
        self.client.post("/api/v1/setup/instances", json={
            "name": "Prod", "odoo_url": "https://prod.odoo.com", "odoo_db": "prod_db",
            "odoo_username": "admin@prod.com", "odoo_api_key": "prod-token",
            "odoo_ssl_verify": True, "activate": True,
        })
        self.assertEqual(setup_service.settings.ODOO_API_KEY, "prod-token")
        self.client.post("/api/v1/setup/instances", json={
            "name": "Other", "odoo_url": "https://other.odoo.com", "odoo_db": "other_db",
            "odoo_username": "u@other.com", "odoo_ssl_verify": True, "activate": True,
        })
        self.assertEqual(setup_service.settings.ODOO_DB, "other_db")
        self.assertEqual(setup_service.settings.ODOO_API_KEY, "")
        self.assertEqual(setup_service.odoo_client.password, "")

    @patch("app.services.setup_service.httpx.Client")
    def test_version_check_detects_new_release(self, mock_httpx_client):
        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = {
            "tag_name": "v9.9.0",
            "name": "Release v9.9.0",
            "html_url": "https://github.com/klrab3490/odoo-ops-suite/releases/tag/v9.9.0",
            "published_at": "2026-12-24T12:00:00Z",
            "body": "Windows Docker release",
            "assets": [
                {
                    "name": "OdooSOA-Setup-v9.9.0.exe",
                    "browser_download_url": "https://github.com/klrab3490/odoo-ops-suite/releases/download/v9.9.0/OdooSOA-Setup-v9.9.0.exe",
                },
                {
                    "name": "odoo-docker-compose-v9.9.0.zip",
                    "browser_download_url": "https://github.com/klrab3490/odoo-ops-suite/releases/download/v9.9.0/odoo-docker-compose-v9.9.0.zip",
                },
                {
                    "name": "odoo-server-v9.9.0.zip",
                    "browser_download_url": "https://github.com/klrab3490/odoo-ops-suite/releases/download/v9.9.0/odoo-server-v9.9.0.zip",
                },
            ],
        }
        mock_httpx_client.return_value.__enter__.return_value.get.return_value = mock_resp

        res = self.client.get("/api/v1/setup/version?refresh=true")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["update_available"])
        self.assertEqual(data["latest_version"], "9.9.0")
        self.assertTrue(data["windows_installer_url"].endswith(".exe"))
        self.assertTrue(data["docker_compose_url"].endswith("odoo-docker-compose-v9.9.0.zip"))
        self.assertTrue(data["server_release_url"].endswith("odoo-server-v9.9.0.zip"))

    def test_install_update_requires_windows_app(self):
        with patch.dict(os.environ, {"IS_WINDOWS_APP": "0"}, clear=False):
            res = self.client.post("/api/v1/setup/install-update")
            self.assertEqual(res.status_code, 400)
            self.assertIn("Windows App", res.json()["detail"])

    @patch("app.services.setup_service.threading.Timer")
    @patch("app.services.setup_service.subprocess.Popen")
    @patch("app.services.setup_service.httpx.Client")
    @patch("app.services.setup_service.check_latest_version")
    def test_install_update_windows_app_downloads_and_launches(
        self, mock_check_ver, mock_httpx_client, mock_popen, mock_timer
    ):
        from app.schemas.setup import VersionCheckResponse

        mock_check_ver.return_value = VersionCheckResponse(
            current_version="1.0.3",
            github_repo="klrab3490/odoo-ops-suite",
            is_windows_app=True,
            update_available=True,
            latest_version="1.0.4",
            windows_installer_url="https://github.com/klrab3490/odoo-ops-suite/releases/download/v1.0.4/OdooSOA-Setup-v1.0.4.exe",
        )
        stream_resp = MagicMock()
        stream_resp.iter_bytes.return_value = [b"MZfake-exe-bytes"]
        mock_httpx_client.return_value.__enter__.return_value.stream.return_value.__enter__.return_value = stream_resp

        with patch.dict(os.environ, {"IS_WINDOWS_APP": "1"}, clear=False), patch(
            "app.services.setup_service.sys.platform", "win32"
        ):
            res = self.client.post("/api/v1/setup/install-update")

        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertTrue(data["started"])
        self.assertEqual(data["version"], "1.0.4")
        mock_popen.assert_called_once()
        mock_timer.return_value.start.assert_called_once()


    @patch("app.services.setup_service.os._exit")
    @patch("app.services.setup_service.subprocess.run")
    def test_update_exit_stops_ui_server_first(self, mock_run, mock_exit):
        with patch.dict(os.environ, {"ODOO_SOA_UI_PID": "4242"}, clear=False):
            setup_service._stop_ui_and_exit()
        self.assertEqual(mock_run.call_args.args[0], ["taskkill", "/PID", "4242", "/T", "/F"])
        mock_exit.assert_called_once_with(0)

    @patch("app.services.setup_service.os._exit")
    @patch("app.services.setup_service.subprocess.run")
    def test_update_exit_without_ui_pid_just_exits(self, mock_run, mock_exit):
        env = {k: v for k, v in os.environ.items() if k != "ODOO_SOA_UI_PID"}
        with patch.dict(os.environ, env, clear=True):
            setup_service._stop_ui_and_exit()
        mock_run.assert_not_called()
        mock_exit.assert_called_once_with(0)

if __name__ == "__main__":
    unittest.main()
