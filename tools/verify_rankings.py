# SPDX-License-Identifier: GPL-3.0-or-later
"""Compare the selected facts against an independently obtained date snapshot, offline."""
from pathlib import Path
import argparse
import csv
import hashlib
import json


def check(source):
    web = Path(__file__).resolve().parents[1]/"web"
    table = json.loads((web/"rankings.json").read_bytes())
    entries = table["entries"]
    expected = {str(row["bggId"]):(str(row["rank"]),row["title"]) for row in entries}
    if len(expected)!=len(entries):
        raise ValueError("Duplicate BGG IDs")
    with source.open("rb") as f:
        sha = hashlib.file_digest(f,"sha256").hexdigest()
    if sha!=table["snapshotSha256"]:
        raise ValueError("Wrong CSV. Use the exact date and commit in docs/rankings.md")
    with source.open("r",encoding="utf-8-sig",newline="") as f:
        # Physical row order can differ from rank order.
        for row in csv.DictReader(f):
            key = row["ID"]
            if key in expected and expected.pop(key)!=(row["Rank"],row["Name"]):
                raise ValueError("Name or rank mismatch for "+key)
    if expected:
        raise ValueError("Missing IDs: "+", ".join(sorted(expected)))
    print(len(entries),"exact ID, name and rank matches",sha)


if __name__=="__main__":
    args=argparse.ArgumentParser()
    args.add_argument("csv",type=Path)
    check(args.parse_args().csv)
