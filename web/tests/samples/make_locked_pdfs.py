# /// script
# requires-python = ">=3.11"
# dependencies = ["pikepdf==10.1.0", "pymupdf==1.26.7", "pyhanko==0.32.0"]
# ///
"""Locks form.pdf in more ways than make_pdfs.py does: `uv run make_locked_pdfs.py`. The passwords are "open" and "owner"."""
import io
from pathlib import Path

import pikepdf
import pymupdf
from pyhanko.pdf_utils import writer
from pyhanko.pdf_utils.crypt import StandardSecurityHandler, StandardSecuritySettingsRevision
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


def locked_for_fast_web_view() -> bytes:
    out = io.BytesIO()
    lock = pikepdf.Encryption(user="open", owner="owner", R=6)
    pikepdf.open(io.BytesIO(form)).save(out, encryption=lock, linearize=True, object_stream_mode=pikepdf.ObjectStreamMode.generate)
    return out.getvalue()


samples = {
    "form-lock-rc4-40.pdf": locked_by_mupdf(pymupdf.PDF_ENCRYPT_RC4_40),
    "form-lock-rc4-128.pdf": locked_by_mupdf(pymupdf.PDF_ENCRYPT_RC4_128),
    "form-lock-aes-256.pdf": locked_by_mupdf(pymupdf.PDF_ENCRYPT_AES_256),
    "form-lock-arrange-only.pdf": locked_by_mupdf(pymupdf.PDF_ENCRYPT_AES_256, EVERYTHING & ~pymupdf.PDF_PERM_MODIFY),
    "form-lock-without-id.pdf": locked_without_id(),
    "form-lock-web-view.pdf": locked_for_fast_web_view(),
}
for name, file in samples.items():
    (here / name).write_bytes(file)
    print(name, len(file))
