"""Prepare the original AOTM-2011 archive. Usage in classic-context.md."""
import gzip
import hashlib
import json
import sys
from pathlib import Path

SOURCE = "bafd7329784201d874be6b4f440d832b243d011dc6f1d51f99a78b7465e4c83b"


def rows(source):
    # Stream objects in the top-level array so the full archive need not fit in RAM.
    decoder = json.JSONDecoder()
    remaining = ""
    while True:
        block = source.read(1 << 20)
        remaining += block
        pos = 0
        while pos < len(remaining):
            if remaining[pos] in "[, \t\n\r]":
                pos += 1
                continue
            try:
                item, pos = decoder.raw_decode(remaining, pos)
            except json.JSONDecodeError:
                if not block:
                    raise
                break
            yield item
        remaining = remaining[pos:]
        if not block:
            return


def main(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != SOURCE:
        raise ValueError("Use the unmodified AOTM-2011 playlist archive")
    with gzip.open(path, "rt", encoding="utf8") as source:
        for playlist in rows(source):
            tracks = [{"t": t, "a": a} for ((a, t), _) in playlist["playlist"] if a and t]
            if len(tracks) < 10:
                continue
            # The evaluator selects one eligible playlist per author key.
            key = playlist["user"].get("name") or playlist["mix_id"]
            digest = hashlib.sha256(("classic2/" + str(key)).encode()).digest()
            print(json.dumps([int.from_bytes(digest[:6], "big"), playlist["mix_id"], tracks],
                             ensure_ascii=False))


if __name__ == "__main__":
    main(Path(sys.argv[1]))
