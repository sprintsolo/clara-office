# /// script
# requires-python = ">=3.11"
# dependencies = ["asn1crypto==1.5.1", "brotli==1.2.0", "cryptography==46.0.3", "fonttools==4.61.1", "fpdf2==2.8.5", "pikepdf==10.1.0", "pillow==12.0.0", "pyhanko==0.32.0", "pypdf[crypto]==6.4.0"]
# ///
import io
from datetime import datetime, timedelta, timezone
from pathlib import Path
from tempfile import mkdtemp

import pikepdf
from asn1crypto import x509 as asn1
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
from fontTools.ttLib import TTFont
from fpdf import FPDF, FontFace
from pikepdf import Array, Dictionary, Name, String
from PIL import Image, ImageDraw
from pyhanko.pdf_utils import crypt, embed, generic, writer
from pyhanko.pdf_utils.reader import PdfFileReader
from pypdf import PdfWriter

here = Path(__file__).parent
font = Path(mkdtemp()) / "GenOfficeSansKR.ttf"
korean = TTFont(here / "../../../apps/docs/src/renderer/fonts/GenOfficeSansKR-Regular-subset.woff2", recalcTimestamp=False)
korean.flavor = None
korean.save(font)
made = datetime(2026, 1, 1, tzinfo=timezone.utc)


def contract() -> bytes:
    pdf = FPDF(unit="pt", format="A4")
    pdf.set_creation_date(made)
    pdf.set_title("물품 공급 계약서")
    pdf.set_author("Clara Office")
    pdf.set_subject("Supply contract")
    pdf.set_keywords("contract, 계약")
    pdf.set_creator("make_pdfs.py")
    pdf.add_font("Korean", fname=font)
    pdf.set_margin(60)
    pdf.add_page()
    pdf.set_font("Korean", size=20)
    pdf.start_section("물품 공급 계약서")
    pdf.cell(text="물품 공급 계약서", new_x="LMARGIN", new_y="NEXT", h=40)
    pdf.set_font("Korean", size=11)
    pdf.start_section("제1조 목적", level=1)
    pdf.multi_cell(0, 18, "제1조 (목적) 이 계약은 갑이 을에게 물품을 공급하는 조건을 정한다. 을은 물품을 받은 날부터 삼십 일 안에 대금을 지급하고, 지급이 늦어지면 지연 손해금을 더한다.", new_x="LMARGIN", new_y="NEXT", align="L")
    pdf.set_text_color(200, 0, 0)
    pdf.cell(text="Total price: 12,500,000 KRW", h=24, new_x="LMARGIN", new_y="NEXT")
    pdf.set_text_color(0)
    with pdf.table(col_widths=(2, 1, 1), line_height=22, headings_style=FontFace(emphasis="")) as table:
        for row in [("품목", "수량", "금액"), ("Desk", "10", "5,000,000"), ("의자", "50", "7,500,000")]:
            table.row(row)
    pdf.ln(12)
    pdf.cell(text="Terms on the web", h=18, link="https://example.com/terms?id=1", new_x="LMARGIN", new_y="NEXT")
    second = pdf.add_link()
    pdf.cell(text="See the signatures", h=18, link=second)
    pdf.add_page()
    pdf.set_link(second)
    pdf.start_section("Signatures")
    pdf.cell(text="Signatures", h=18)
    scan = Image.new("L", (300, 200), 255)
    ImageDraw.Draw(scan).text((40, 80), "A scanned page", fill=0)
    pdf.add_page()
    pdf.image(scan, w=300)
    pdf.add_page(orientation="landscape", format="A5")
    pdf.cell(text="Turned page", h=18)
    return bytes(pdf.output())


def with_comments(file: bytes) -> bytes:
    pdf = pikepdf.open(io.BytesIO(file))
    page = pdf.pages[0]
    common = {"Type": Name.Annot, "P": page.obj}
    note = pdf.make_indirect(Dictionary(**common, Subtype=Name.Text, Rect=Array([500, 760, 520, 780]), Contents=String("가격을 확인해 주세요"), T=String("김하나"), CreationDate=String("D:20260102090000+09'00'"), Name=Name.Comment))
    answer = pdf.make_indirect(Dictionary(**common, Subtype=Name.Text, Rect=Array([500, 760, 520, 780]), Contents=String("Checked."), T=String("Lee"), M=String("D:20260103000000Z"), IRT=note, RT=Name.R))
    hidden = pdf.make_indirect(Dictionary(**common, Subtype=Name.Text, Rect=Array([0, 0, 20, 20]), Contents=String("hidden"), F=2))
    highlight = pdf.make_indirect(Dictionary(**common, Subtype=Name.Highlight, Rect=Array([60, 680, 220, 700]), QuadPoints=Array([60, 700, 220, 700, 60, 680, 220, 680]), C=Array([1, 1, 0])))
    page.obj.Annots = pdf.make_indirect(Array([*page.obj.get("/Annots", []), hidden, note, answer, highlight]))
    pdf.Root.PageLabels = Dictionary(Nums=Array([0, Dictionary(S=Name.D, P=String("A-")), 2, Dictionary(S=Name.r)]))
    pdf.pages[3].obj.Rotate = 90
    pdf.pages[3].obj.CropBox = Array([20, 20, 500, 400])
    attached = pikepdf.AttachedFileSpec(pdf, "수량,금액\n10,5000000\n".encode(), filename="수량.csv", description="The prices")
    pdf.attachments["prices"] = attached
    out = io.BytesIO()
    pdf.save(out, deterministic_id=True)
    return out.getvalue()


def form() -> bytes:
    pdf = pikepdf.new()
    page = pdf.add_blank_page(page_size=(400, 340))
    helvetica = pdf.make_indirect(Dictionary(Type=Name.Font, Subtype=Name.Type1, BaseFont=Name.Helvetica))
    page.obj.Resources = Dictionary(Font=Dictionary(Helv=helvetica))
    page.obj.Contents = pdf.make_stream(b"BT /Helv 12 Tf 20 300 Td (Name) Tj 0 -40 Td (Agree) Tj 0 -40 Td (Way) Tj 0 -40 Td (City) Tj 0 -50 Td (Colors) Tj ET")
    state = lambda color: pdf.make_indirect(pdf.make_stream(f"{color} g 2 2 16 16 re f".encode(), Type=Name.XObject, Subtype=Name.Form, BBox=Array([0, 0, 20, 20])))
    filled, empty = state(0), state(0.9)

    def widget(rect, **entries):
        return pdf.make_indirect(Dictionary(Type=Name.Annot, Subtype=Name.Widget, P=page.obj, F=4, Rect=Array(rect), DA=String("/Helv 12 Tf 0 g"), **entries))

    def button(rect, option, chosen, **entries):
        look = {"/" + option: filled, "/Off": empty}
        return widget(rect, AP=Dictionary(N=Dictionary(look)), AS=Name("/" + (option if chosen else "Off")), **entries)

    way = pdf.make_indirect(Dictionary(FT=Name.Btn, Ff=1 << 15 | 1 << 14, T=String("way"), V=Name.post))
    way.Kids = Array([button([100, 215, 120, 235], "mail", False, Parent=way), button([160, 215, 180, 235], "post", True, Parent=way)])
    fields = [
        widget([100, 290, 380, 315], FT=Name.Tx, T=String("name"), V=String("홍길동 Hong"), Ff=2),
        button([100, 255, 120, 275], "Yes", True, FT=Name.Btn, T=String("agree"), V=Name.Yes),
        way,
        widget([100, 170, 380, 195], FT=Name.Ch, Ff=1 << 17, T=String("city"), V=String("busan"), Opt=Array([Array([String("seoul"), String("Seoul")]), Array([String("busan"), String("Busan")])])),
        widget([100, 100, 380, 160], FT=Name.Ch, Ff=1 << 21 | 1, T=String("colors"), V=Array([String("red"), String("blue")]), Opt=Array([String("red"), String("green"), String("blue")])),
        widget([100, 40, 380, 80], FT=Name.Sig, T=String("sign here")),
        widget([20, 40, 80, 60], FT=Name.Btn, Ff=1 << 16, T=String("print")),
    ]
    page.obj.Annots = Array([each for field in fields for each in field.get("/Kids", [field])])
    pdf.Root.AcroForm = pdf.make_indirect(Dictionary(Fields=Array(fields), DA=String("/Helv 12 Tf 0 g"), DR=Dictionary(Font=Dictionary(Helv=helvetica)), NeedAppearances=True))
    out = io.BytesIO()
    pdf.save(out, deterministic_id=True)
    return out.getvalue()


def locked_by_qpdf(file: bytes, user: str, R: int) -> bytes:
    allowed = pikepdf.Permissions(modify_other=False, modify_annotation=False, modify_form=False, modify_assembly=False, extract=False)
    out = io.BytesIO()
    pikepdf.open(io.BytesIO(file)).save(out, encryption=pikepdf.Encryption(user=user, owner="owner", R=R, allow=allowed))
    return out.getvalue()


def locked_by_pypdf(file: bytes) -> bytes:
    new = PdfWriter(clone_from=io.BytesIO(file))
    new.encrypt("open", "owner", algorithm="AES-128")
    out = io.BytesIO()
    new.write(out)
    return out.getvalue()


def locked_with_certificate(file: bytes) -> bytes:
    key = rsa.generate_private_key(65537, 2048)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "Test")])
    usage = x509.KeyUsage(True, False, True, True, False, False, False, False, False)
    certificate = x509.CertificateBuilder(name, name, key.public_key(), 1, made, made + timedelta(days=3650)).add_extension(usage, True).sign(key, hashes.SHA256())
    new = writer.copy_into_new_writer(PdfFileReader(io.BytesIO(file)))
    new.encrypt_pubkey([asn1.Certificate.load(certificate.public_bytes(serialization.Encoding.DER))])
    out = io.BytesIO()
    new.write(out)
    return out.getvalue()


def with_locked_attachments(file: bytes) -> bytes:
    identity, lock = generic.NameObject("/Identity"), generic.NameObject("/StdCF")
    filters = crypt.CryptFilterConfiguration({lock: crypt.StandardAESCryptFilter(keylen=32)}, default_stream_filter=identity, default_string_filter=identity, default_file_filter=lock)
    new = writer.copy_into_new_writer(PdfFileReader(io.BytesIO(file)))
    new._assign_security_handler(crypt.StandardSecurityHandler.build_from_pw("owner", "open", crypt_filter_config=filters, encrypt_metadata=False, pdf_mac=False))
    attached = embed.EmbeddedFileObject.from_file_data(new, b"secret")
    embed.embed_file(new, embed.FileSpec(file_spec_string="a.txt", file_name="a.txt", embedded_data=attached))
    out = io.BytesIO()
    new.write(out)
    return out.getvalue()


samples = {"contract.pdf": with_comments(contract()), "form.pdf": form()}
samples |= {
    "contract-locked.pdf": locked_by_qpdf(samples["contract.pdf"], "열려라 café", R=6),
    "form-older-lock.pdf": locked_by_qpdf(samples["form.pdf"], "pré€x", R=4),
    "form-locked.pdf": locked_by_pypdf(samples["form.pdf"]),
    "form-certificate.pdf": locked_with_certificate(samples["form.pdf"]),
    "form-attachment-locked.pdf": with_locked_attachments(samples["form.pdf"]),
}
for name, file in samples.items():
    (here / name).write_bytes(file)
    print(name, len(file))
