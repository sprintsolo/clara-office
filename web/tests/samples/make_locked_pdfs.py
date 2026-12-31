# /// script
# requires-python = ">=3.11"
# dependencies = ["pikepdf==10.1.0", "pymupdf==1.26.7", "pyhanko==0.32.0"]
# ///
"""Locks form.pdf in more ways than make_pdfs.py does: `uv run make_locked_pdfs.py`. The passwords are "open" and "owner"."""
import io
import re
from pathlib import Path

import pikepdf
import pymupdf
from pyhanko.pdf_utils import writer
from pyhanko.pdf_utils.crypt import IDENTITY, StandardSecurityHandler, StandardSecuritySettingsRevision
from pyhanko.pdf_utils.reader import PdfFileReader

here = Path(__file__).parent
form = (here / "form.pdf").read_bytes()


EVERYTHING = -4


def locked_by_mupdf(method: int, rights: int = EVERYTHING) -> bytes:
    return pymupdf.open(stream=form).tobytes(encryption=method, user_pw="open", owner_pw="owner", permissions=rights)


def locked_without_id() -> bytes:
    new = writer.copy_into_new_writer(PdfFileReader(io.BytesIO(form)))
    lock = StandardSecurityHandler.build_from_pw_legacy(StandardSecuritySettingsRevision.RC4_OR_AES128, b"", "owner", "open", keylen_bytes=16, use_aes128=True)
    new._assign_security_handler(lock)
    out = io.BytesIO()
    new.write(out)
    file = out.getvalue()
    start = file.rindex(b"/ID")
    end = file.index(b"]", start) + 1
    return file[:start] + b" " * (end - start) + file[end:]


def locked_except_texts() -> bytes:
    new = writer.copy_into_new_writer(PdfFileReader(io.BytesIO(form)))
    lock = StandardSecurityHandler.build_from_pw("owner", "open")
    lock.crypt_filter_config._default_string_filter_name = IDENTITY
    new._assign_security_handler(lock)
    out = io.BytesIO()
    new.write(out)
    return out.getvalue()


def locked_for_fast_web_view() -> bytes:
    out = io.BytesIO()
    lock = pikepdf.Encryption(user="open", owner="owner", R=6)
    pikepdf.open(io.BytesIO(form)).save(out, encryption=lock, linearize=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    return out.getvalue()


def locked_with_values_apart() -> bytes:
    out = io.BytesIO()
    pikepdf.open(io.BytesIO(form)).save(out, encryption=pikepdf.Encryption(user="open", owner="owner", R=6), object_stream_mode=pikepdf.ObjectStreamMode.disable)
    file = out.getvalue()
    trailer = file[file.rindex(b"trailer") :]
    lock = int(re.search(rb"/Encrypt (\d+) 0 R", trailer)[1])
    first = int(re.search(rb"/Size (\d+)", trailer)[1])
    former = int(re.search(rb"startxref\s+(\d+)", trailer)[1])
    values = re.search(rb"\n%d 0 obj\n(.*?)\nendobj" % lock, file, re.S)[1]
    apart: list[bytes] = []

    def moved(match: re.Match) -> bytes:
        apart.append(match[2])
        return match[1] + b" %d 0 R" % (first + len(apart) - 1)

    for value in (rb"(/StdCF) (<<[^<>]*>>)", rb"(/CF) (<<.*?>>)", rb"(/(?:O|U|OE|UE|Perms)) (<[0-9a-f]*>)", rb"(/(?:P|R|V)) (-?\d+)", rb"(/St[mr]F) (/\w+)"):
        values = re.sub(value, moved, values, flags=re.S)
    objects = {lock: values} | {first + index: value for index, value in enumerate(apart)}
    added, table = b"", b""
    for number, value in objects.items():
        table += b"%d 1\n%010d 00000 n \n" % (number, len(file) + len(added))
        added += b"%d 0 obj\n%b\nendobj\n" % (number, value)
    start = len(file) + len(added)
    entries = re.search(rb"trailer\s*<<(.*)>>", trailer, re.S)[1].replace(b"/Size %d" % first, b"/Size %d" % (first + len(apart)))
    return file + added + b"xref\n" + table + b"trailer <<%b /Prev %d >>\nstartxref\n%d\n%%%%EOF\n" % (entries, former, start)


samples = {
    "form-lock-rc4-40.pdf": locked_by_mupdf(pymupdf.PDF_ENCRYPT_RC4_40),
    "form-lock-rc4-128.pdf": locked_by_mupdf(pymupdf.PDF_ENCRYPT_RC4_128),
    "form-lock-aes-256.pdf": locked_by_mupdf(pymupdf.PDF_ENCRYPT_AES_256),
    "form-lock-arrange-only.pdf": locked_by_mupdf(pymupdf.PDF_ENCRYPT_AES_256, EVERYTHING & ~pymupdf.PDF_PERM_MODIFY),
    "form-lock-no-print.pdf": locked_by_mupdf(pymupdf.PDF_ENCRYPT_RC4_40, EVERYTHING & ~pymupdf.PDF_PERM_PRINT),
    "form-lock-without-id.pdf": locked_without_id(),
    "form-lock-web-view.pdf": locked_for_fast_web_view(),
    "form-lock-except-texts.pdf": locked_except_texts(),
    "form-lock-values-apart.pdf": locked_with_values_apart(),
}
for name, file in samples.items():
    (here / name).write_bytes(file)
    print(name, len(file))
