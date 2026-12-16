# Builds a synthetic statement laid out like a TD Cash Back Visa eStatement, for parser tests.
import sys
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

out = sys.argv[1]
rows = [
    ("OCT 13", "OCT 14", "TIM HORTONS #2231 GUELPH ON", "$4.52"),
    ("OCT 14", "OCT 15", "ZEHRS #554 GUELPH ON", "$63.18"),
    ("OCT 15", "OCT 16", "PAYMENT - THANK YOU", "-$512.34"),
    ("OCT 18", "OCT 19", "OPENAI *CHATGPT SUBSCR SAN FRANCISCO CA", "$28.21"),
    ("FX", "", "FOREIGN CURRENCY USD 20.00 @ EXCHANGE RATE 1.410500", ""),
    ("OCT 22", "OCT 23", "UBER* EATS PENDING TORONTO ON", "$37.40"),
    ("OCT 30", "NOV 01", "AMZN MKTP CA*2K81L0 WWW.AMAZON.CAON", "$1,124.99"),
    ("NOV 02", "NOV 03", "AMZN MKTP CA*7Y2K0 WWW.AMAZON.CAON", "$42.99-"),
    ("NOV 05", "NOV 06", "NETFLIX.COM 866-579-7172 ON", "$20.99"),
    ("NOV 11", "NOV 12", "PURCHASE INTEREST", "$3.10"),
]
c = canvas.Canvas(out, pagesize=letter)
c.setFont("Helvetica-Bold", 12); c.drawString(40, 750, "TD CASH BACK VISA* CARD")
c.setFont("Helvetica", 9)
c.drawString(40, 735, "STATEMENT DATE: November 12, 2026")
c.drawString(40, 722, "STATEMENT PERIOD: October 13, 2026 to November 12, 2026")
summary = [("PREVIOUS STATEMENT BALANCE", "$512.34"), ("Payments & Credits", "-$555.33"), ("Purchases & Debits", "$1,279.29"),
           ("Cash Advances", "$0.00"), ("Interest", "$3.10"), ("Fees", "$0.00"), ("NEW BALANCE", "$1,239.40"),
           ("CREDIT LIMIT", "$3,000.00"), ("AVAILABLE CREDIT", "$1,760.60"), ("MINIMUM PAYMENT", "$37.12")]
y = 700
for k, v in summary:
    c.drawString(360, y, k); c.drawRightString(560, y, v); y -= 13
c.drawString(360, y, "PAYMENT DUE DATE"); c.drawRightString(560, y, "December 3, 2026")
y = 560
c.setFont("Helvetica-Bold", 8)
c.drawString(40, y, "TRANSACTION"); c.drawString(100, y, "POSTING"); c.drawString(160, y, "ACTIVITY DESCRIPTION"); c.drawRightString(560, y, "AMOUNT($)")
y -= 10; c.drawString(40, y, "DATE"); c.drawString(100, y, "DATE")
c.setFont("Helvetica", 8)
y -= 16
for i, (d1, d2, desc, amt) in enumerate(rows):
    if i == 6:
        c.showPage(); c.setFont("Helvetica", 8); y = 740
        c.drawString(40, y + 14, "TRANSACTION DATE  POSTING DATE  ACTIVITY DESCRIPTION (CONTINUED)")
    if d1 == "FX":
        c.drawString(170, y, desc)
    else:
        c.drawString(40, y, d1); c.drawString(100, y, d2); c.drawString(160, y, desc); c.drawRightString(560, y, amt)
    y -= 14
c.save()
