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


if __name__ == "__main__":
    unittest.main()
