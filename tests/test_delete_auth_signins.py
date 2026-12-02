import builtins
import importlib.util
import io
import json
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError

FILE = Path(__file__).resolve().parents[1] / "scripts" / "delete-auth-signins.py"
SPEC = importlib.util.spec_from_file_location("delete_auth_signins", FILE)
tool = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(tool)


class DeleteSigninsTests(unittest.TestCase):
    first = "one@example.org"
    second = "two@example.org"

    def run_tool(self, auth, emails, confirmed=True):
        output = io.StringIO()
        with redirect_stdout(output):
            status = tool.run(auth, emails, lambda: confirmed)
        return status, output.getvalue()

    def test_confirmation_and_addresses(self):
        self.assertEqual(tool.addresses(["M'EMBER@example.org", "-tag@example.org"]),
                         ["m'ember@example.org", "-tag@example.org"])
        for values in ([], ["bad"], ["user@-domain.edu"], ["x..y@example.org"],
                       [self.first, self.first.upper()], [self.first] * 11):
            with self.subTest(values=values), self.assertRaises(ValueError):
                tool.addresses(values)
        with patch.object(tool.sys.stdin, "isatty", return_value=False), patch.object(builtins, "input") as ask:
            self.assertFalse(tool.confirm_in_terminal())
            ask.assert_not_called()
        with patch.object(tool.sys.stdin, "isatty", return_value=True), patch.object(builtins, "input", side_effect=["delete", "DELETE"]):
            self.assertFalse(tool.confirm_in_terminal())
            self.assertTrue(tool.confirm_in_terminal())
        auth = Mock()
        auth.lookup.return_value = {self.first: "uid-a"}
        status, _ = self.run_tool(auth, [self.first], confirmed=False)
        self.assertEqual(status, 1)
        auth.delete.assert_not_called()

    def test_preserves_replacement_and_skips_missing(self):
        auth = Mock()
        auth.lookup.side_effect = [{self.first: "old"}, {self.first: "new"}]
        status, text = self.run_tool(auth, [self.first, self.second])
        self.assertEqual(status, 1)
        self.assertIn("replacement sign-in preserved", text)
        self.assertIn("no matching sign-in", text)
        auth.delete.assert_not_called()

    def test_disappearance_during_preview_or_deletion(self):
        auth = Mock()
        auth.lookup.side_effect = [{self.first: "one", self.second: "two"}, {}, {self.second: "two"}]
        auth.delete.side_effect = tool.AccountGone("already gone")
        status, text = self.run_tool(auth, [self.first, self.second])
        self.assertEqual(status, 0)
        self.assertIn("no longer present", text)
        self.assertIn("already removed", text)
        auth.delete.assert_called_once_with("two")

    def test_partial_failure_reports_each_outcome_without_retry(self):
        auth = Mock()
        auth.lookup.side_effect = [{self.first: "old-a", self.second: "old-b"},
                                   {self.first: "old-a"}, {self.second: "old-b"}]
        auth.delete.side_effect = [tool.AuthError("connection interrupted"), None]
        with patch.object(tool.time, "sleep") as wait:
            status, text = self.run_tool(auth, [self.first, self.second])
        wait.assert_called_once()
        self.assertGreater(wait.call_args.args[0], 0)
        self.assertEqual(status, 1)
        self.assertIn("unconfirmed", text)
        self.assertIn(self.second + " - original sign-in removed", text)
        self.assertEqual([call.args[0] for call in auth.delete.call_args_list], ["old-a", "old-b"])
        self.assertNotIn("old-b", text)

    def test_missing_or_failed_lookup_cannot_authorize_deletion(self):
        auth = Mock()
        auth.lookup.return_value = {}
        self.assertEqual(self.run_tool(auth, [self.first])[0], 0)
        auth.lookup.side_effect = [{self.first: "uid-a"}, tool.AuthError("lookup failed")]
        self.assertEqual(self.run_tool(auth, [self.first])[0], 1)
        auth.delete.assert_not_called()

    def test_network_calls_are_only_auth_lookup_and_delete_with_expected_fields(self):
        auth = tool.FirebaseAuth("test-credential")
        requests = []
        responses = [json.dumps({"users": [{"email": self.first.upper(), "localId": "target"}]}), "{}"]
        def reply(request, timeout):
            requests.append(request)
            return io.BytesIO(responses.pop(0).encode())
        auth.opener = Mock()
        auth.opener.open.side_effect = reply
        self.assertEqual(auth.lookup([self.first]), {self.first: "target"})
        auth.delete("target")
        self.assertEqual([req.full_url for req in requests],
                         [tool.BASE + "lookup?fields=users(email,localId)",
                          tool.BASE + "batchDelete?fields=errors(index,localId,message)"])
        self.assertEqual([json.loads(req.data) for req in requests],
                         [{"email": [self.first]}, {"localIds": ["target"], "force": True}])
        self.assertTrue(all(req.get_method() == "POST" for req in requests))

    def test_lookup_fails_closed_if_google_returns_unexpected_records(self):
        auth = tool.FirebaseAuth("test-credential")
        record = {"email": self.first, "localId": "one"}
        for invalid in ({"unknown": True}, {"users": None}, {"users": [{}]}, {"users": [record, record]},
                        {"users": [{"email": self.second, "localId": "two"}]}):
            with self.subTest(response=invalid), patch.object(auth, "_post", return_value=invalid):
                with self.assertRaises(tool.AuthError):
                    auth.lookup([self.first])

    def test_http_errors_do_not_echo_response_body_or_auth_token(self):
        auth = tool.FirebaseAuth("secret-token")
        auth.opener = Mock()
        def http_failure(code, message):
            return HTTPError("https://example.org", code, "error", {},
                             io.BytesIO(json.dumps({"error": {"message": message}}).encode()))
        auth.opener.open.side_effect = http_failure(403, "private detail")
        with self.assertRaisesRegex(tool.AuthError, "HTTP 403") as caught:
            auth.lookup([self.first])
        self.assertNotIn("private detail", str(caught.exception))
        self.assertNotIn("secret-token", str(caught.exception))
        auth.opener.open.side_effect = http_failure(400, "USER_NOT_FOUND")
        with self.assertRaises(tool.AccountGone):
            auth.delete("uid")
        auth.opener.open.side_effect = http_failure(400, "USER_NOT_FOUND")
        self.assertEqual(auth.lookup([self.first]), {})

    def test_batch_not_found_requires_individual_exact_lookups(self):
        auth = tool.FirebaseAuth("test-credential")
        record = {"email": self.first, "localId": "uid"}
        with patch.object(auth, "_post", side_effect=[tool.AccountGone(), {"users": [record]}, tool.AccountGone()]) as post:
            self.assertEqual(auth.lookup([self.first, self.second]), {self.first: "uid"})
            self.assertEqual([call.args[1]["email"] for call in post.call_args_list],
                             [[self.first, self.second], [self.first], [self.second]])

    def test_token_is_for_current_signed_in_cloud_shell_identity(self):
        with patch.object(tool.subprocess, "run", return_value=Mock(stdout="fake-token\n")) as gcloud:
            self.assertEqual(tool.access_token(), "fake-token")
            self.assertEqual(gcloud.call_args.args[0], ["gcloud", "auth", "print-access-token", "--quiet"])

    def test_batch_delete_checks_per_user_errors_on_successful_http_responses(self):
        auth = tool.FirebaseAuth("test-credential")
        with patch.object(auth, "_post", return_value={"errors": []}):
            auth.delete("uid")
        for identity in ({"index": 0}, {"localId": "uid"}):
            result = {"errors": [{**identity, "message": "USER_NOT_FOUND"}]}
            with self.subTest(response=result), patch.object(auth, "_post", return_value=result):
                with self.assertRaises(tool.AccountGone):
                    auth.delete("uid")
        for invalid in (
            {"errors": None}, {"errorList": []}, {"errors": [None]}, {"errors": [{}, {}]},
            {"errors": [{"index": 0, "localId": "uid", "message": "INTERNAL_ERROR"}]},
            {"errors": [{"localId": "different", "message": "USER_NOT_FOUND"}]},
            {"errors": [{"index": 1, "message": "USER_NOT_FOUND"}]},
            {"errors": [{"message": "USER_NOT_FOUND"}]}, {"errors": [{"index": 0}]},
        ):
            with self.subTest(response=invalid), patch.object(auth, "_post", return_value=invalid):
                with self.assertRaises(tool.AuthError) as caught:
                    auth.delete("uid")
                self.assertNotIsInstance(caught.exception, tool.AccountGone)


if __name__ == "__main__":
    unittest.main()
