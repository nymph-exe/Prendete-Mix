"""Build an offline, deterministic playlist continuation trial from TidyTuesday 2020-01-21."""
import csv
import hashlib
import json
import sys
from pathlib import Path

source = Path(sys.argv[1])
data = source.read_bytes()
if hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest() != "ee61502c75c7e9a3c68ecf689a9604c834d02139":
    raise ValueError("Use the unmodified 2020-01-21 spotify_songs.csv")
rows = {}
with source.open(encoding="utf-8", newline="") as f:
    for r in csv.DictReader(f):
        if not r["track_id"] or r["track_name"] in ("", "NA") or r["track_artist"] in ("", "NA"):
            continue
        pid = r["playlist_id"]
        pl = rows.setdefault(pid, dict(id=pid, name=r["playlist_name"], genre=r["playlist_genre"],
                                      style=r["playlist_subgenre"], tracks={}))
        pl["tracks"][r["track_id"]] = dict(id=r["track_id"], t=r["track_name"], a=r["track_artist"])
json.dump(list(rows.values()), sys.stdout)
