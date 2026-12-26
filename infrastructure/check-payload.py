"""Check a locally built Tauri NSIS installer against its portable executable."""
import lzma
from pathlib import Path
import struct
import sys
import zlib


def check(condition, message):
    if not condition:
        raise SystemExit(message)


installer, exe, *installed = map(Path, sys.argv[1:])
data = installer.read_bytes()
check(data[:2] == b"MZ" and zlib.crc32(data[512:-4]) == struct.unpack("<I", data[-4:])[0],
      "Installer checksum mismatch")
start = data.index(b"NullsoftInst") + 20
check(data[start:start+5] == bytes.fromhex("5d00008000"), "Expected solid LZMA")
payload = lzma.decompress(
    data[start+5:-4], format=lzma.FORMAT_RAW,
    filters=[dict(id=lzma.FILTER_LZMA1, dict_size=8388608)],
)
# Tauri marks the installed executable with its bundle type during packaging.
app = exe.read_bytes()
marker = b"__TAURI_BUNDLE_TYPE_VAR_UNK"
check(app.count(marker) == 1, "Expected one Tauri bundle marker")
expected = app.replace(marker, b"__TAURI_BUNDLE_TYPE_VAR_NSS")
check(payload.count(struct.pack("<I", len(expected)) + expected) == 1,
      "Unexpected embedded executable")
for path in installed:
    check(path.read_bytes() == expected, "Installed executable mismatch")
print("NSIS checksum and executable match", installer.name)
