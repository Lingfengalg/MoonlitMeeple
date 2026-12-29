# SPDX-License-Identifier: GPL-3.0-or-later
"""Local, synthetic accounts only. No live application, account file or network access."""
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import hashlib
import hmac
import json
import os
from pathlib import Path
import sqlite3
import stat
from tempfile import TemporaryDirectory
from threading import Barrier
import unittest
from unittest.mock import patch

from server import account_store as accounts


CODE = "00182736"  # Disposable, leading-zero fixture.
PASSWORD = "only a test 🧪"
LIFETIME = 30 * 24 * 60 * 60


def write_invite(folder, rounds):
    salt = bytes(range(16))
    digest = hashlib.pbkdf2_hmac("sha256", CODE.encode("ascii"), salt, rounds)
    content = {"salt": salt.hex(), "digest": digest.hex()}
    (folder / "invite.json").write_text(json.dumps(content), encoding="utf-8")
    return content


def query(store, statement):
    with closing(sqlite3.connect(store.path.as_uri() + "?mode=ro", uri=True)) as db:
        return db.execute(statement).fetchall()


class ProductionKDFTest(unittest.TestCase):
    def test_actual_invitation_and_password_format(self):
        # Real work factor once. The remaining tests lower only the iteration count.
        with TemporaryDirectory() as temp:
            folder = Path(temp).resolve()
            config = write_invite(folder, 600_000)
            store = accounts.AccountStore(folder)
            name, token = store.register("青月A", PASSWORD, CODE)
            self.assertEqual(store.lookup(token), name)
            self.assertRegex(token, r"^[a-f0-9]{64}$")
            salt, digest = query(store, "SELECT salt, password_hash FROM accounts")[0]
            self.assertEqual(len(salt), 16)
            self.assertNotEqual(salt, bytes.fromhex(config["salt"]))
            self.assertEqual(digest, hashlib.pbkdf2_hmac("sha256", PASSWORD.encode(), salt, 600_000))
            token_hash = query(store, "SELECT token_hash FROM sessions")[0][0]
            self.assertEqual(token_hash, hashlib.sha256(token.encode("ascii")).digest())
            raw = store.path.read_bytes()
            for secret in (CODE.encode(), PASSWORD.encode(), token.encode(), bytes.fromhex(token),
                           config["digest"].encode(), bytes.fromhex(config["digest"])):
                self.assertNotIn(secret, raw)
            self.assertEqual(set(folder.iterdir()), {folder / "invite.json", store.path})
            if os.name == "posix":
                for path in (folder, folder / "invite.json", store.path):
                    self.assertFalse(stat.S_IMODE(path.stat().st_mode) & 0o077)


class AccountStoreTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        # Spaces, a URL fragment character and non-ASCII names exercise SQLite URI quoting.
        self.root = Path(temp.name).resolve()
        self.folder = self.root / "临时账号 #1"
        self.folder.mkdir(mode=0o700)
        self.now = 1_700_000_000.0
        work = patch.object(accounts, "ITERATIONS", 2)
        work.start()
        self.addCleanup(work.stop)
        self.config = write_invite(self.folder, 2)
        self.store = self.reopen()

    def reopen(self):
        return accounts.AccountStore(self.folder, clock=lambda: self.now)

    def register(self, name="小江", password=PASSWORD):
        return self.store.register(name, password, CODE)

    def test_missing_malformed_or_ambiguous_configuration_fails_closed(self):
        folder = self.root / "empty"
        folder.mkdir(mode=0o700)
        invite = folder / "invite.json"
        salt, digest = self.config["salt"], self.config["digest"]
        for content in [None, b"bad", b"{}", b"0" * 1025, b"\xff", b"[1,2]",
                        json.dumps({**self.config, "extra": 1}).encode(),
                        json.dumps({**self.config, "digest": digest.upper()}).encode(),
                        json.dumps({**self.config, "salt": salt[:-1]}).encode(),
                        json.dumps({**self.config, "salt": 5}).encode(),
                        json.dumps({**self.config, "digest": "x" * 64}).encode(),
                        ('{"salt":"%s","salt":"%s","digest":"%s"}' % (salt, salt, digest)).encode()]:
            if content is not None:
                invite.write_bytes(content)
            with self.assertRaisesRegex(ValueError, "[\u4e00-\u9fff]"):
                accounts.AccountStore(folder)
            self.assertFalse((folder / "accounts.sqlite3").exists())

    def test_invite_is_eight_ascii_digits_reusable_and_has_no_expiry(self):
        original = (self.folder / "invite.json").read_bytes()
        for bad in [None, int(CODE), True, "", "1234567", "123456789", "99999999", "〇〇一八二七三六",
                    "００１８２７３６", CODE + "\n", " " + CODE, "a0182736"]:
            with self.subTest(code=repr(bad)), self.assertRaisesRegex(ValueError, "邀请码"):
                self.store.register("来客", PASSWORD, bad)
        self.assertEqual(query(self.store, "SELECT COUNT(*) FROM accounts"), [(0,)])
        self.register("来客")
        self.now += 50 * 365 * 86400
        fresh = self.reopen()
        name, token = fresh.register("新客", PASSWORD, CODE)
        self.assertEqual(fresh.lookup(token), name)
        self.assertEqual((self.folder / "invite.json").read_bytes(), original)
        rows = query(fresh, "SELECT salt, password_hash FROM accounts")
        self.assertEqual(len(rows), 2)
        self.assertNotEqual(rows[0][0], rows[1][0])
        self.assertNotEqual(rows[0][1], rows[1][1])

    def test_normalized_names_casefold_and_canonical_display_survive_restart(self):
        name, first = self.register("ＡｌｉＣＥ_江7")
        self.assertEqual(name, "AliCE_江7")
        for alias in ["alice_江7", "ALICE_江7", "ＡＬＩＣＥ＿江７"]:
            with self.assertRaisesRegex(ValueError, "已被使用"):
                self.register(alias)
        fresh = self.reopen()
        shown, second = fresh.login("aLiCe_江7", PASSWORD)
        self.assertEqual(shown, name)
        self.assertNotEqual(first, second)
        self.assertEqual(fresh.lookup(first), name)
        self.assertEqual(self.store.lookup(second), name)
        self.assertEqual(self.register("苏-_" + "9" * 13)[0], "苏-_" + "9" * 13)

    def test_disallow_system_impersonation_controls_and_unapproved_alphabet(self):
        for invalid in ["", "A", "甲" * 17, "甲 乙", "A\nB", "甲\u202e乙", "甲\u200b乙",
                        "甲\u0000乙", "ab😄", "أبت", "系统", "系统消息", "管理员_01", "ＡＤＭＩＮ",
                        "s_y_s-t_e-m", "Root", "机器人7", "客服", "O'Neil", "' OR 1=1 --", 7, None]:
            with self.subTest(name=repr(invalid)), self.assertRaises(ValueError):
                self.register(invalid)
        self.assertEqual(query(self.store, "SELECT COUNT(*) FROM accounts"), [(0,)])

    def test_password_boundaries_preserve_spaces_unicode_and_punctuation(self):
        for bad in [None, True, 12345678, b"12345678", " short ", " " * 8, "\u3000" * 8,
                    "a" * 129, "testtest\ud800"]:
            with self.subTest(password=repr(bad)), self.assertRaises(ValueError):
                self.register("来客", bad)
        for i, text in enumerate(["🌙" * 8, "雨" * 128, " 前后空白也算在密码里 ", "x'); DROP TABLE sessions;--"]):
            name, _ = self.register(f"账号{i}", text)
            self.assertEqual(self.store.login(name, text)[0], name)
            with self.assertRaises(ValueError):
                self.store.login(name, text.strip() + "!")

    def test_wrong_name_and_wrong_password_have_one_failure_response(self):
        self.register()
        failures = set()
        with patch.object(accounts, "_derive", wraps=accounts._derive) as derive, \
                patch.object(accounts.hmac, "compare_digest", wraps=hmac.compare_digest) as compare:
            for name, password in [("不存在", PASSWORD), ("小江", "wrong password")]:
                with self.assertRaises(ValueError) as error:
                    self.store.login(name, password)
                failures.add(str(error.exception))
            self.assertEqual((derive.call_count, compare.call_count), (2, 2))
        for name, password in [("管理员", PASSWORD), ("未知", "tiny"), (None, None)]:
            with self.assertRaises(ValueError) as error:
                self.store.login(name, password)
            failures.add(str(error.exception))
        self.assertEqual(failures, {"账号或密码错误。"})
        self.assertEqual(query(self.store, "SELECT COUNT(*) FROM sessions"), [(1,)])

    def test_expiration_boundary_no_sliding_renewal_or_lookup_writes(self):
        name, token = self.register()
        issued = self.now
        with closing(sqlite3.connect(self.store.path.as_uri() + "?mode=ro", uri=True)) as observer:
            before = observer.execute("PRAGMA data_version").fetchone()
            for age in [0, 1, 12345, LIFETIME - 0.001]:
                self.now = issued + age
                self.assertEqual(self.store.lookup(token), name)
            self.now = issued + LIFETIME
            self.assertIsNone(self.store.lookup(token))
            self.assertEqual(observer.execute("PRAGMA data_version").fetchone(), before)
        self.assertEqual(self.store.login(name, PASSWORD)[0], name)
        self.assertEqual(query(self.store, "SELECT COUNT(*) FROM sessions"), [(1,)])

    def test_session_limit_is_per_person_oldest_first_and_logout_is_idempotent(self):
        _, other = self.register("旁观者")
        name, first = self.register()
        tokens = [first] + [self.store.login(name, PASSWORD)[1] for _ in range(9)]
        self.assertEqual(len(set(tokens)), len(tokens))
        self.assertEqual([self.store.lookup(t) for t in tokens], [None] * 2 + [name] * 8)
        self.assertEqual(self.store.lookup(other), "旁观者")
        fresh = self.reopen()
        for invalid in [None, False, 5, b"bad", "", "a" * 63, "0" * 65, tokens[-1] + "\n", "' OR 1=1"]:
            self.assertIsNone(fresh.lookup(invalid))
            self.assertIsNone(fresh.logout(invalid))
        for _ in range(2):
            self.assertIsNone(fresh.logout(tokens[-1]))
        self.assertIsNone(self.store.lookup(tokens[-1]))
        self.assertEqual(self.store.lookup(tokens[-2]), name)
        self.assertEqual(self.store.lookup(other), "旁观者")

    def test_first_session_failure_rolls_back_the_whole_registration(self):
        _, token = self.register("原玩家")
        with patch.object(accounts.secrets, "token_hex", return_value=token):
            with self.assertRaises(ValueError):
                self.register("新玩家")
        self.assertEqual(query(self.store, "SELECT name FROM accounts"), [("原玩家",)])
        self.assertEqual(self.store.lookup(token), "原玩家")
        self.assertEqual(self.register("新玩家")[0], "新玩家")

    def test_concurrent_alias_registration_has_exactly_one_winner(self):
        barrier = Barrier(2)
        another = self.reopen()
        def attempt(store, name):
            barrier.wait(timeout=5)
            try:
                return store.register(name, PASSWORD, CODE)
            except ValueError as error:
                return str(error)
        with ThreadPoolExecutor(max_workers=2) as pool:
            tasks = [pool.submit(attempt, self.store, "Alice"), pool.submit(attempt, another, "ＡＬＩＣＥ")]
            results = [task.result(timeout=10) for task in tasks]
        self.assertEqual(results.count("该用户名已被使用。"), 1)
        name, token = next(value for value in results if isinstance(value, tuple))
        self.assertEqual(self.store.lookup(token), name)
        self.assertEqual(query(self.store, "SELECT COUNT(*) FROM accounts"), [(1,)])
        self.assertEqual(query(self.store, "SELECT COUNT(*) FROM sessions"), [(1,)])

    def test_existing_store_cannot_follow_a_replaced_database(self):
        _, first = self.register("原玩家")
        self.store.path.rename(self.root / "retired.sqlite3")
        replacement = self.reopen()
        _, second = replacement.register("新玩家", PASSWORD, CODE)
        with self.assertRaises(ValueError):
            self.store.lookup(first)
        with self.assertRaises(ValueError):
            self.register("走错数据库")
        self.assertEqual(replacement.lookup(second), "新玩家")
        self.assertEqual(query(replacement, "SELECT COUNT(*) FROM accounts"), [(1,)])

    def test_hard_linked_invitation_or_database_cannot_be_used(self):
        _, token = self.register()
        alias = self.root / "invite-alias"
        os.link(self.folder / "invite.json", alias)
        with self.assertRaises(ValueError):
            self.reopen()
        alias.unlink()
        os.link(self.store.path, self.root / "data-alias")
        with self.assertRaises(ValueError):
            self.store.lookup(token)


if __name__ == "__main__":
    unittest.main()
