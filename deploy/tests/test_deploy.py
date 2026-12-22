from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[2]


class DeploymentFilesTest(unittest.TestCase):
    def read(self, name):
        return (ROOT / name).read_text(encoding="utf-8")

    def test_workflow_has_no_production_ssh_action_or_secrets(self):
        workflow = self.read(".github/workflows/deploy.yml")
        self.assertNotIn("appleboy/ssh-action", workflow)
        self.assertNotRegex(workflow, r"CLOUDCONE_(HOST|USER|SSH_KEY|PROJECT_DIR)")
        self.assertIn("PYTHONPATH=backend python -m unittest discover -s backend/tests", workflow)
        self.assertIn("docker compose up --build --wait", workflow)

    def test_compose_uses_private_env_and_persistent_data(self):
        compose = self.read("docker-compose.yml")
        self.assertIn("CAREER_ENV_FILE", compose)
        self.assertIn("career-data:/app/data", compose)
        self.assertIn("career-uploads:/app/uploads", compose)
        self.assertIn("DATABASE_PATH: /app/data/career_demo.sqlite3", compose)
        self.assertIn("career-internal-api", compose)

    def test_proxy_override_keeps_caddy_out_of_the_project(self):
        override = self.read("deploy/compose.caddy.yml")
        caddy = self.read("deploy/Caddyfile.career.example")
        self.assertIn("external: true", override)
        self.assertIn("career-demo-web:80", caddy)
        self.assertNotIn("127.0.0.1", caddy)

    def test_deploy_script_is_serialized_and_gated_by_successful_run(self):
        script = self.read("deploy/pull.py")
        self.assertIn("flock", script)
        self.assertIn('conclusion"] == "success"', script)
        self.assertIn("run_id", script)
        self.assertIn('"ls-remote"', script)
        self.assertIn("quick_check", script)
        self.assertIn("rolled_back", script)
        self.assertNotIn("CLOUDCONE_SSH_KEY", script)

    def test_dockerignore_excludes_local_secrets_and_data(self):
        ignore = self.read(".dockerignore")
        for pattern in ("**/.env*", "**/*.sqlite*", "**/*.db", "**/*.pem", "**/*.key"):
            self.assertIn(pattern, ignore)

    def test_deploy_script_has_no_literal_credentials(self):
        script = self.read("deploy/pull.py")
        self.assertNotRegex(script, r"(sk-[A-Za-z0-9]{16,}|Bearer\s+[A-Za-z0-9._-]{16,})")
        self.assertNotIn("SUB2API_API_KEY", script)


if __name__ == "__main__":
    unittest.main()
