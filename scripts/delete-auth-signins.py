#!/usr/bin/env python3
"""Remove selected Firebase Authentication sign-ins. Run interactively in Cloud Shell."""

import argparse
import json
import re
import subprocess
import sys
import time
from http.client import HTTPException
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, Request, build_opener

PROJECT = "digital-corps-badge-tracker"
BASE = f"https://identitytoolkit.googleapis.com/v1/projects/{PROJECT}/accounts:"
ATOM = r"[a-z0-9!#$%&'*+/=?^_`{|}~-]+"
LABEL = r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
EMAIL = re.compile(rf"{ATOM}(?:\.{ATOM})*@{LABEL}(?:\.{LABEL})*")


class AuthError(Exception):
    """An operational error safe to display."""


class AccountGone(AuthError):
    pass


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def addresses(values):
    if not 1 <= len(values) <= 10:
        raise ValueError("Enter 1 to 10 exact email addresses.")
    selected = [value.lower() for value in values]
    for value in selected:
        if not EMAIL.fullmatch(value) or len(value) > 254 or len(value.split("@")[0]) > 64:
            raise ValueError("An address is invalid. Enter each complete email address as a separate argument.")
    if len(set(selected)) != len(selected):
        raise ValueError("Each email address must appear only once.")
    return selected


def access_token():
    try:
        result = subprocess.run(
            ["gcloud", "auth", "print-access-token", "--quiet"],
            check=True, capture_output=True, timeout=45, text=True,
        )
        token = result.stdout.strip()
        if not token or len(token.split()) != 1:
            raise ValueError()
        return token
    except (OSError, subprocess.SubprocessError, ValueError):
        raise AuthError("Google credentials unavailable. Open and authorize Google Cloud Shell.") from None


class FirebaseAuth:
    def __init__(self, token):
        self.token = token
        self.opener = build_opener(NoRedirect())

    def _post(self, endpoint, body, fields):
        req = Request(
            BASE + endpoint + "?fields=" + fields,
            data=json.dumps(body).encode(),
            headers={"Authorization": "Bearer " + self.token, "Content-Type": "application/json",
                     "X-Goog-User-Project": PROJECT},
        )
        try:
            with self.opener.open(req, timeout=20) as response:
                raw = response.read(16385)
        except HTTPError as error:
            # Do not echo Google response text, user records, or credentials.
            if error.code == 400:
                try:
                    payload = json.loads(error.read(4096))
                except (ValueError, OSError, HTTPException):
                    payload = {}
                if isinstance(payload, dict) and isinstance(payload.get("error"), dict):
                    if payload["error"].get("message") == "USER_NOT_FOUND":
                        raise AccountGone("Firebase returned USER_NOT_FOUND.") from None
            hint = " Check project IAM permissions." if error.code in (401, 403) else ""
            raise AuthError(f"Firebase returned HTTP {error.code}.{hint}") from None
        except (URLError, OSError, HTTPException):
            raise AuthError("Firebase connection interrupted.") from None
        try:
            result = json.loads(raw)
        except (ValueError, UnicodeError):
            result = None
        if len(raw) > 16384 or not isinstance(result, dict) or "error" in result:
            raise AuthError("Firebase returned an unexpected response.")
        return result

    def lookup(self, emails):
        try:
            data = self._post("lookup", {"email": emails}, "users(email,localId)")
        except AccountGone:
            if len(emails) == 1:
                return {}
            # A batch-level USER_NOT_FOUND does not identify the missing address.
            matches = {}
            for email in emails:
                matches.update(self.lookup([email]))
            if len(set(matches.values())) != len(matches):
                raise AuthError("Account lookup returned conflicting identities.")
            return matches
        rows = data.get("users", [])
        if set(data) - {"users"} or not isinstance(rows, list):
            raise AuthError("Invalid account lookup response.")
        matches = {}
        for row in rows:
            if not isinstance(row, dict) or not isinstance(row.get("email"), str):
                raise AuthError("Account lookup returned an incomplete record.")
            email = row["email"].lower()
            uid = row.get("localId")
            if (email not in emails or email in matches or not isinstance(uid, str)
                    or not uid or len(uid) > 128 or uid in matches.values()):
                raise AuthError("Account lookup could not uniquely identify the requested sign-ins.")
            matches[email] = uid
        return matches

    def delete(self, uid):
        # Batch deletion suppresses Firebase Auth per-user deletion triggers,
        # including extensions that remove Firestore data on account deletion.
        result = self._post("batchDelete", {"localIds": [uid], "force": True},
                            "errors(index,localId,message)")
        errors = result.get("errors", [])
        if set(result) - {"errors"} or not isinstance(errors, list) or len(errors) > 1:
            raise AuthError("Unexpected deletion response.")
        if errors:
            entry = errors[0]
            if not isinstance(entry, dict) or not isinstance(entry.get("message"), str):
                raise AuthError("Unreadable per-account deletion result.")
            if "index" in entry and (type(entry["index"]) is not int or entry["index"] != 0):
                raise AuthError("Deletion response did not match the inspected account.")
            if ("localId" in entry and entry["localId"] != uid) or not ({"index", "localId"} & entry.keys()):
                raise AuthError("Deletion response did not match the inspected account.")
            if entry["message"] == "USER_NOT_FOUND":
                raise AccountGone("Original sign-in already removed.")
            raise AuthError("Firebase rejected removal of the inspected account.")


def run(auth, emails, confirm):
    print(f"Firebase Authentication | {PROJECT}")
    inspected = auth.lookup(emails)
    for email in emails:
        state = "selected for sign-in removal" if email in inspected else "no matching sign-in; skipped"
        print(f"  {email} - {state}")
    if not inspected:
        return 0
    print("Existing DC Central records, including approvals, stay in Firestore. "
          "Registering again creates a new user ID. Work saved under the old ID stays there.")
    if not confirm():
        print("Cancelled. No sign-ins removed.")
        return 1

    failed = False
    next_delete = 0.0
    for email in emails:
        if email not in inspected:
            continue
        # Firebase allows one batch deletion per second. Wait before rechecking
        # the address so that the identity check immediately precedes deletion.
        delay = next_delete - time.monotonic()
        if delay > 0:
            time.sleep(delay)
        try:
            current = auth.lookup([email]).get(email)
        except AuthError as error:
            print(f"{email} - recheck failed; skipped. {error}")
            failed = True
            continue
        if current is None:
            print(f"{email} - sign-in no longer present at this address; skipped.")
            continue
        if current != inspected[email]:
            print(f"{email} - identity changed; replacement sign-in preserved.")
            failed = True
            continue
        try:
            # Delete the originally inspected UID, never a UID chosen by a later lookup.
            next_delete = time.monotonic() + 1.1
            auth.delete(inspected[email])
        except AccountGone:
            print(f"{email} - original sign-in already removed.")
        except AuthError as error:
            print(f"{email} - removal unconfirmed. {error} Check Authentication before retrying.")
            failed = True
        else:
            print(f"{email} - original sign-in removed.")
    return 1 if failed else 0


def confirm_in_terminal():
    return sys.stdin.isatty() and input("Type DELETE to remove the selected sign-ins: ") == "DELETE"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("email", nargs="+", help="exact member email address")
    args = parser.parse_args()
    try:
        emails = addresses(args.email)
    except ValueError as error:
        parser.error(str(error))
    try:
        return run(FirebaseAuth(access_token()), emails, confirm_in_terminal)
    except AuthError as error:
        print(f"Cannot inspect sign-ins. {error}", file=sys.stderr)
        return 1
    except (KeyboardInterrupt, EOFError):
        print("\nStopped. Check any in-progress removal in Firebase Authentication.", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
