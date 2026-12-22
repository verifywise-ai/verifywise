"""Generate the NYC LL 144 client presentation (GO ACE) for VerifyWise.

Grounded in actual VerifyWise EvalServer bias-audit code:
  - engine.py (selection rate, impact ratio / 4-5ths, intersectional)
  - presets/bias_audits/nyc_ll144.json (categories, threshold 0.80, 2% exclusion)
  - report_templates/ll144.py (report sections, scope, candidate notice refs)
"""

from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.enum.shapes import MSO_SHAPE

# ---- Brand tokens (VerifyWise) ----
GREEN = RGBColor(0x13, 0x71, 0x5B)
GREEN_DARK = RGBColor(0x0F, 0x5A, 0x47)
INK = RGBColor(0x1A, 0x1A, 0x1A)
SLATE = RGBColor(0x47, 0x4F, 0x5A)
MUTED = RGBColor(0x6B, 0x72, 0x80)
BORDER = RGBColor(0xD0, 0xD5, 0xDD)
LIGHT = RGBColor(0xF4, 0xF7, 0xF6)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)
AMBER = RGBColor(0xB5, 0x4708 // 256 if False else 0x54, 0x09)  # placeholder; set below
AMBER = RGBColor(0xB5, 0x54, 0x09)

FONT = "Inter"

LOGO_DARK = "/Users/gorkemcetin/verifywise/Clients/public/verifywise-logo.png"  # for light slides
LOGO_WHITE = "/Users/gorkemcetin/verifywise/research/vw-logo-white.png"          # for green slides
LOGO_RATIO = 197 / 1063  # height / width

WIDE_W, WIDE_H = Inches(13.333), Inches(7.5)

prs = Presentation()
prs.slide_width = WIDE_W
prs.slide_height = WIDE_H
BLANK = prs.slide_layouts[6]


def add_slide():
    return prs.slides.add_slide(BLANK)


def rect(slide, x, y, w, h, fill=None, line=None, line_w=None, shape=MSO_SHAPE.RECTANGLE):
    sp = slide.shapes.add_shape(shape, x, y, w, h)
    sp.shadow.inherit = False
    if fill is None:
        sp.fill.background()
    else:
        sp.fill.solid()
        sp.fill.fore_color.rgb = fill
    if line is None:
        sp.line.fill.background()
    else:
        sp.line.color.rgb = line
        sp.line.width = line_w or Pt(1)
    return sp


def textbox(slide, x, y, w, h, anchor=MSO_ANCHOR.TOP):
    tb = slide.shapes.add_textbox(x, y, w, h)
    tf = tb.text_frame
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    tf.margin_left = 0
    tf.margin_right = 0
    tf.margin_top = 0
    tf.margin_bottom = 0
    return tb, tf


def para(tf, text, size=14, color=INK, bold=False, align=PP_ALIGN.LEFT,
         space_after=6, space_before=0, bullet=False, level=0, font=FONT, italic=False):
    p = tf.paragraphs[0] if (len(tf.paragraphs) == 1 and not tf.paragraphs[0].runs) else tf.add_paragraph()
    p.alignment = align
    p.space_after = Pt(space_after)
    p.space_before = Pt(space_before)
    p.level = level
    run = p.add_run()
    run.text = (("•  " if bullet else "") + text)
    f = run.font
    f.size = Pt(size)
    f.color.rgb = color
    f.bold = bold
    f.italic = italic
    f.name = font
    return p


def runs(tf, segments, size=14, align=PP_ALIGN.LEFT, space_after=6, space_before=0):
    """segments: list of (text, color, bold)."""
    p = tf.paragraphs[0] if (len(tf.paragraphs) == 1 and not tf.paragraphs[0].runs) else tf.add_paragraph()
    p.alignment = align
    p.space_after = Pt(space_after)
    p.space_before = Pt(space_before)
    for text, color, bold in segments:
        r = p.add_run()
        r.text = text
        r.font.size = Pt(size)
        r.font.color.rgb = color
        r.font.bold = bold
        r.font.name = FONT
    return p


def logo(slide, white=False, x=None, y=None, w=Inches(1.4)):
    """Place the VerifyWise logo in a corner. Defaults to top-right."""
    h = Emu(int(int(w) * LOGO_RATIO))
    if x is None:
        x = Emu(int(WIDE_W) - int(w) - int(Inches(0.55)))
    if y is None:
        y = Inches(0.45)
    slide.shapes.add_picture(LOGO_WHITE if white else LOGO_DARK, x, y, width=w, height=h)


def footer(slide, idx):
    tb, tf = textbox(slide, Inches(0.6), Inches(7.06), Inches(8), Inches(0.3))
    para(tf, "VerifyWise  ·  NYC Local Law 144 Bias Audit", size=9, color=MUTED, space_after=0)
    tb2, tf2 = textbox(slide, Inches(11.5), Inches(7.06), Inches(1.2), Inches(0.3))
    para(tf2, str(idx), size=9, color=MUTED, align=PP_ALIGN.RIGHT, space_after=0)


def header(slide, kicker, title, idx):
    rect(slide, Inches(0.6), Inches(0.55), Inches(0.16), Inches(0.5), fill=GREEN)
    tb, tf = textbox(slide, Inches(0.95), Inches(0.5), Inches(9.2), Inches(1.0))
    para(tf, kicker.upper(), size=11, color=GREEN, bold=True, space_after=2)
    para(tf, title, size=26, color=INK, bold=True, space_after=0)
    logo(slide, white=False)
    footer(slide, idx)


# ============================================================== 1. TITLE
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
rect(s, 0, 0, Inches(0.35), WIDE_H, fill=GREEN)
rect(s, 0, Inches(6.7), WIDE_W, Inches(0.8), fill=LIGHT)

logo(s, white=False, x=Inches(1.1), y=Inches(0.7), w=Inches(2.0))

tb, tf = textbox(s, Inches(1.1), Inches(1.9), Inches(11.2), Inches(0.5))
para(tf, "INDEPENDENT BIAS AUDIT FOR AUTOMATED EMPLOYMENT DECISION TOOLS", size=13, color=GREEN, bold=True)

tb, tf = textbox(s, Inches(1.1), Inches(2.55), Inches(11.2), Inches(2.2))
para(tf, "NYC Local Law 144", size=52, color=INK, bold=True, space_after=4)
para(tf, "A bias audit for your hiring platform", size=24, color=SLATE, bold=False)

tb, tf = textbox(s, Inches(1.1), Inches(4.75), Inches(11.0), Inches(1.4))
runs(tf, [("Prepared for ", SLATE, False), ("GO ACE", INK, True),
          (", your candidate-to-job matching engine", SLATE, False)], size=18, space_after=10)
para(tf, "We sign as your independent auditor, write the audit, give you a summary you can post and draft the candidate notice.",
     size=14, color=MUTED)

tb, tf = textbox(s, Inches(1.1), Inches(6.85), Inches(11), Inches(0.4))
para(tf, "VerifyWise  ·  AI Governance Platform", size=12, color=MUTED, space_after=0)

# ============================================================== 2. THE ASK / WHY NOW
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "Where you are", "You already have the hard part done", 2)

cards = [
    ("You have the data", "Race, ethnicity and gender are already on your candidates. That's usually the part that holds these audits up for weeks."),
    ("You have a deadline", "You're launching in late June. You're not browsing vendors, you're in procurement and you need this done."),
    ("You know what you need", "An independent auditor, the audit, a summary you can post on your site and notice language for candidates."),
]
cx = Inches(0.6)
cw = Inches(3.95)
gap = Inches(0.18)
for i, (t, body) in enumerate(cards):
    x = Emu(int(cx) + i * (int(cw) + int(gap)))
    rect(s, x, Inches(1.9), cw, Inches(2.5), fill=LIGHT, line=BORDER, line_w=Pt(1))
    tb, tf = textbox(s, Emu(int(x) + int(Inches(0.3))), Inches(2.2), Emu(int(cw) - int(Inches(0.6))), Inches(2.0))
    para(tf, t, size=17, color=INK, bold=True, space_after=8)
    para(tf, body, size=13, color=SLATE)

tb, tf = textbox(s, Inches(0.6), Inches(4.8), Inches(12.1), Inches(2.0))
para(tf, "What this call is about", size=15, color=GREEN, bold=True, space_after=6)
runs(tf, [("We're not here to sell you on AI governance. We confirm the scope, run the audit and hand you the exact files you need ",
           SLATE, False),
          ("before you launch", INK, True),
          (". An audit that holds up when a customer, a regulator or their lawyer starts asking questions.", SLATE, False)], size=15)

# ============================================================== 3. WHAT LL 144 REQUIRES
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "The law", "What NYC Local Law 144 asks for", 3)

tb, tf = textbox(s, Inches(0.6), Inches(1.85), Inches(12.1), Inches(0.9))
runs(tf, [("If you use an ", SLATE, False),
          ("Automated Employment Decision Tool (AEDT)", INK, True),
          (" to hire or promote in NYC, the law (NYC Admin Code §§ 20-870 to 20-874) asks for three things:",
           SLATE, False)], size=15)

reqs = [
    ("1", "An annual bias audit by an independent auditor", "Someone who didn't build or run the tool. You can't sign off on your own tool."),
    ("2", "A summary posted on your website", "The results, the audit date and a description of the data you used, public for anyone to read."),
    ("3", "Notice to candidates", "Tell candidates at least 10 business days before you use the tool on them (6 RCNY § 5-303)."),
]
y = Inches(2.85)
for num, t, body in reqs:
    rect(s, Inches(0.6), y, Inches(0.7), Inches(1.05), fill=GREEN)
    tbn, tfn = textbox(s, Inches(0.6), y, Inches(0.7), Inches(1.05), anchor=MSO_ANCHOR.MIDDLE)
    para(tfn, num, size=28, color=WHITE, bold=True, align=PP_ALIGN.CENTER, space_after=0)
    rect(s, Inches(1.3), y, Inches(11.4), Inches(1.05), fill=LIGHT, line=BORDER, line_w=Pt(1))
    tb, tf = textbox(s, Inches(1.6), y, Inches(10.9), Inches(1.05), anchor=MSO_ANCHOR.MIDDLE)
    para(tf, t, size=16, color=INK, bold=True, space_after=3)
    para(tf, body, size=13, color=SLATE, space_after=0)
    y = Emu(int(y) + int(Inches(1.2)))

tb, tf = textbox(s, Inches(0.6), Inches(6.65), Inches(12.1), Inches(0.5))
para(tf, "The audit is the heavy lift: selection rates and impact ratios across sex and race or ethnicity, plus the intersectional cut.",
     size=13, color=MUTED, italic=True)

# ============================================================== 4. ENGAGEMENT — 5 deliverables
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "The engagement", "We sign as your auditor and do the work", 4)

items = [
    ("Check the tool is in scope", "Does your matching engine rank, score or recommend candidates that recruiters then act on? If so, it's almost certainly an AEDT."),
    ("Run the audit", "Selection rates, impact ratios, race and ethnicity, sex and gender, and the gender-by-race cut. This is the part the law cares about most."),
    ("Sign and deliver the report", "Method, calculations, findings, a description of the data and the audit date, signed by VerifyWise as your independent auditor."),
    ("Give you a summary to post", "A results summary built for your website, with the audit date and a description of the source data. The thing you specifically asked for."),
    ("Draft the candidate notice", "An AEDT notice template, a data-use disclosure and the candidate-rights wording, so you meet the notification rule."),
]
col_w = Inches(6.0)
row_h = Inches(1.45)
positions = [
    (Inches(0.6), Inches(1.85)), (Inches(6.73), Inches(1.85)),
    (Inches(0.6), Inches(3.45)), (Inches(6.73), Inches(3.45)),
    (Inches(0.6), Inches(5.05)),
]
for (x, yy), (t, body) in zip(positions, items):
    rect(s, x, yy, col_w, row_h, fill=WHITE, line=BORDER, line_w=Pt(1))
    tb, tf = textbox(s, Emu(int(x) + int(Inches(0.35))), Emu(int(yy) + int(Inches(0.16))),
                     Emu(int(col_w) - int(Inches(0.6))), Emu(int(row_h) - int(Inches(0.3))))
    para(tf, t, size=15, color=GREEN_DARK, bold=True, space_after=4)
    para(tf, body, size=12, color=SLATE, space_after=0)

# highlight box bottom-right
rect(s, Inches(6.73), Inches(5.05), Inches(6.0), Inches(1.45), fill=GREEN)
tb, tf = textbox(s, Inches(7.05), Inches(5.2), Inches(5.4), Inches(1.2), anchor=MSO_ANCHOR.MIDDLE)
para(tf, "All five in one place", size=16, color=WHITE, bold=True, space_after=4)
para(tf, "The audit, the signed report, the website summary and the candidate notice come from us together, not stitched across three vendors.",
     size=12, color=WHITE, space_after=0)

# ============================================================== 5. HOW THE AUDIT WORKS (methodology)
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "Methodology", "How the audit works", 5)

# left: the math
rect(s, Inches(0.6), Inches(1.9), Inches(6.0), Inches(4.6), fill=LIGHT, line=BORDER, line_w=Pt(1))
tb, tf = textbox(s, Inches(0.9), Inches(2.15), Inches(5.4), Inches(4.2))
para(tf, "The four-fifths rule (the EEOC standard)", size=16, color=INK, bold=True, space_after=8)
para(tf, "Selection rate", size=13, color=GREEN_DARK, bold=True, space_after=2)
para(tf, "For each group: how many were selected, divided by how many applied.", size=13, color=SLATE, space_after=8)
para(tf, "Impact ratio", size=13, color=GREEN_DARK, bold=True, space_after=2)
para(tf, "That group's rate divided by the rate of the best-performing group.", size=13, color=SLATE, space_after=8)
para(tf, "The 0.80 line", size=13, color=GREEN_DARK, bold=True, space_after=2)
para(tf, "Any group that lands below 0.80 gets flagged for a closer look.", size=13, color=SLATE, space_after=8)
para(tf, "Small groups set aside", size=13, color=GREEN_DARK, bold=True, space_after=2)
para(tf, "Groups under 2% of the pool are kept out of the ratio so a handful of people don't trip a false flag.",
     size=13, color=SLATE, space_after=0)

# right: dimensions
rect(s, Inches(6.73), Inches(1.9), Inches(6.0), Inches(4.6), fill=WHITE, line=BORDER, line_w=Pt(1))
tb, tf = textbox(s, Inches(7.03), Inches(2.15), Inches(5.4), Inches(4.2))
para(tf, "What we look at", size=16, color=INK, bold=True, space_after=8)
para(tf, "Sex and gender", size=14, color=INK, bold=True, bullet=True, space_after=4)
para(tf, "Race and ethnicity (the EEO Component 1 categories)", size=14, color=INK, bold=True, bullet=True, space_after=4)
para(tf, "Gender by race together, which LL 144 requires", size=14, color=INK, bold=True, bullet=True, space_after=10)
para(tf, "For every group you get the applicant count, selection rate, impact ratio and whether it was flagged, plus a summary of all flags and exclusions.",
     size=13, color=SLATE, space_after=8)
para(tf, "A flag means take a closer look. It isn't proof of a legal violation on its own.",
     size=12, color=MUTED, italic=True, space_after=0)

# ============================================================== 6. WHAT WE NEED (data)
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "Getting started", "What we need from you", 6)

tb, tf = textbox(s, Inches(0.6), Inches(1.85), Inches(12.1), Inches(0.6))
para(tf, "One CSV, one row per candidate, covering the time period you pick:", size=15, color=SLATE)

# data fields table
fields = [
    ("Candidate ID", "Any unique identifier (no names needed)"),
    ("Gender", "The sex or gender category"),
    ("Race or ethnicity", "The EEO Component 1 category"),
    ("Model score or ranking", "What the matching engine put out"),
    ("Outcome", "Whether they were selected, advanced or hired"),
    ("Time period", "The window the data covers"),
]
y = Inches(2.6)
for i, (field, desc) in enumerate(fields):
    bg = LIGHT if i % 2 == 0 else WHITE
    rect(s, Inches(0.6), y, Inches(7.5), Inches(0.55), fill=bg, line=BORDER, line_w=Pt(0.5))
    tb, tf = textbox(s, Inches(0.85), y, Inches(3.3), Inches(0.55), anchor=MSO_ANCHOR.MIDDLE)
    para(tf, field, size=13, color=INK, bold=True, space_after=0)
    tb, tf = textbox(s, Inches(4.2), y, Inches(3.8), Inches(0.55), anchor=MSO_ANCHOR.MIDDLE)
    para(tf, desc, size=12, color=SLATE, space_after=0)
    y = Emu(int(y) + int(Inches(0.55)))

# right callout: no model access
rect(s, Inches(8.4), Inches(2.6), Inches(4.3), Inches(3.3), fill=GREEN, line=None)
tb, tf = textbox(s, Inches(8.7), Inches(2.9), Inches(3.7), Inches(2.8))
para(tf, "We don't need your model", size=17, color=WHITE, bold=True, space_after=8)
para(tf, "LL 144 looks at outcomes, not what's inside the model. Inputs, outputs and hiring results are usually enough, which means we can start sooner.",
     size=13, color=WHITE, space_after=10)
para(tf, "We'll send you a CSV template right after this call.", size=13, color=WHITE, bold=True, space_after=0)

# ============================================================== 7. TIMELINE
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "Speed", "Fast, without promising what we can't keep", 7)

steps = [
    ("Today", "Confirm scope", "We check the matching engine is an in-scope AEDT."),
    ("Same day", "Look at the data", "You send the file, we check it's clean and complete."),
    ("Then", "Commit to a date", "We give you a firm delivery date, roughly 72 hours if the data is ready."),
    ("Delivery", "Report and summary", "The audit, the signed report, the website summary and the candidate notice."),
]
n = len(steps)
x0 = Inches(0.6)
sw = Inches(2.95)
gap = Inches(0.13)
ty = Inches(2.6)
# connecting line
rect(s, Inches(0.9), Emu(int(ty) + int(Inches(0.18))), Inches(11.5), Pt(2), fill=BORDER)
for i, (when, t, body) in enumerate(steps):
    x = Emu(int(x0) + i * (int(sw) + int(gap)))
    # node
    rect(s, Emu(int(x) + int(Inches(0.25))), ty, Inches(0.4), Inches(0.4), fill=GREEN, shape=MSO_SHAPE.OVAL)
    tb, tf = textbox(s, x, Emu(int(ty) + int(Inches(0.55))), sw, Inches(3.0))
    para(tf, when.upper(), size=11, color=GREEN, bold=True, space_after=3)
    para(tf, t, size=16, color=INK, bold=True, space_after=5)
    para(tf, body, size=12.5, color=SLATE, space_after=0)

rect(s, Inches(0.6), Inches(5.7), Inches(12.1), Inches(1.0), fill=LIGHT, line=BORDER, line_w=Pt(1))
tb, tf = textbox(s, Inches(0.95), Inches(5.7), Inches(11.4), Inches(1.0), anchor=MSO_ANCHOR.MIDDLE)
runs(tf, [("We won't quote a date blind.  ", GREEN_DARK, True),
          ("72 hours is realistic for a single matching model with clean data. We lock the date after a same-day look at your file, so it's a date we can actually hit.",
           SLATE, False)], size=14)

# ============================================================== 8. PRICING
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "Price", "A number you can plan around", 8)

rect(s, Inches(0.6), Inches(2.1), Inches(5.7), Inches(3.6), fill=GREEN)
tb, tf = textbox(s, Inches(1.0), Inches(2.5), Inches(5.0), Inches(3.0))
para(tf, "ESTIMATE", size=13, color=WHITE, bold=True, space_after=6)
para(tf, "~ $5,000", size=54, color=WHITE, bold=True, space_after=8)
para(tf, "For one candidate-to-job matching model with the data ready.", size=14, color=WHITE, space_after=6)
para(tf, "If the scope holds, don't expect this number to move much.", size=13, color=WHITE, space_after=0)

tb, tf = textbox(s, Inches(6.7), Inches(2.1), Inches(6.0), Inches(4.0))
para(tf, "What's in it", size=16, color=INK, bold=True, space_after=8)
for it in ["The signed independent bias audit",
           "Selection rate and impact ratio analysis",
           "Sex, race or ethnicity and the intersectional cut",
           "The website summary you can post",
           "Candidate notice templates",
           "Method, findings and a description of the data"]:
    para(tf, it, size=14, color=SLATE, bullet=True, space_after=6)

tb, tf = textbox(s, Inches(0.6), Inches(6.0), Inches(12.1), Inches(0.8))
para(tf, "The price only moves if the scope grows, say several separate models or more than one audit cycle. We'll tell you before anything changes.",
     size=12.5, color=MUTED, italic=True)

# ============================================================== 9. FAQ
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "Questions you'll probably ask", "Short answers, up front", 9)

faqs = [
    ("Can you really do it in 72 hours?", "If the data is clean and complete, yes. We give you the firm date after a same-day look at the file."),
    ("Do you need our model?", "Usually no. LL 144 looks at outcomes, so your inputs, outputs and hiring results are normally enough."),
    ("What if you find bias?", "A flag means take a closer look, not that you broke the law. We report it straight. What you do about it is a separate, optional talk."),
    ("Can't our own team do it?", "Not for this. LL 144 needs an independent auditor. The team running the tool can't sign off on it."),
    ("Will our customers accept it?", "It's built to the LL 144 requirements and comes with the website summary procurement teams expect to see."),
    ("Have you audited tools like ours?", "Yes. Resume screening, candidate ranking, conversational AI, matching engines and recruitment automation all fit."),
]
positions = [
    (Inches(0.6), Inches(1.9)), (Inches(6.73), Inches(1.9)),
    (Inches(0.6), Inches(3.5)), (Inches(6.73), Inches(3.5)),
    (Inches(0.6), Inches(5.1)), (Inches(6.73), Inches(5.1)),
]
for (x, yy), (q, a) in zip(positions, faqs):
    rect(s, x, yy, Inches(6.0), Inches(1.45), fill=LIGHT, line=BORDER, line_w=Pt(1))
    tb, tf = textbox(s, Emu(int(x) + int(Inches(0.3))), Emu(int(yy) + int(Inches(0.14))),
                     Inches(5.5), Inches(1.2))
    para(tf, q, size=13.5, color=GREEN_DARK, bold=True, space_after=4)
    para(tf, a, size=12, color=SLATE, space_after=0)

# ============================================================== 10. SCOPE BOUNDARIES (trust)
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "Scope", "Where the audit starts and stops", 10)

# in scope
rect(s, Inches(0.6), Inches(1.95), Inches(6.0), Inches(4.5), fill=WHITE, line=GREEN, line_w=Pt(1.5))
rect(s, Inches(0.6), Inches(1.95), Inches(6.0), Inches(0.6), fill=GREEN)
tb, tf = textbox(s, Inches(0.9), Inches(1.95), Inches(5.4), Inches(0.6), anchor=MSO_ANCHOR.MIDDLE)
para(tf, "What the audit covers", size=15, color=WHITE, bold=True, space_after=0)
tb, tf = textbox(s, Inches(0.9), Inches(2.8), Inches(5.4), Inches(3.5))
for it in ["Selection rates by sex or gender and race or ethnicity",
           "Impact ratios using the EEOC four-fifths rule",
           "The gender-by-race intersectional cut",
           "Flags for any group below the 0.80 line",
           "The signed report and the summary you can post"]:
    para(tf, it, size=13.5, color=INK, bullet=True, space_after=8)

# out of scope
rect(s, Inches(6.73), Inches(1.95), Inches(6.0), Inches(4.5), fill=WHITE, line=BORDER, line_w=Pt(1.5))
rect(s, Inches(6.73), Inches(1.95), Inches(6.0), Inches(0.6), fill=SLATE)
tb, tf = textbox(s, Inches(7.03), Inches(1.95), Inches(5.4), Inches(0.6), anchor=MSO_ANCHOR.MIDDLE)
para(tf, "What it does not do", size=15, color=WHITE, bold=True, space_after=0)
tb, tf = textbox(s, Inches(7.03), Inches(2.8), Inches(5.4), Inches(3.5))
for it in ["Declare the tool \"bias-free\"",
           "Decide for you whether the system is an AEDT",
           "Test categories that aren't in your data",
           "Judge whether the tool is valid or job-related",
           "Cover any law other than NYC LL 144"]:
    para(tf, it, size=13.5, color=SLATE, bullet=True, space_after=8)

tb, tf = textbox(s, Inches(0.6), Inches(6.6), Inches(12.1), Inches(0.5))
para(tf, "Saying where the audit stops is part of why it holds up when a customer, a regulator or their lawyer reads it closely.",
     size=13, color=MUTED, italic=True)

# ============================================================== 11. WHY VERIFYWISE
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=WHITE)
header(s, "Why VerifyWise", "Built to do exactly this", 11)

cards = [
    ("We sign as your auditor", "LL 144 needs an independent auditor. We are one. This isn't you certifying your own tool."),
    ("The method is baked in", "Selection rate, impact ratio and the intersectional cut are part of the platform, not worked out by hand each time."),
    ("You get every file", "The audit, the signed report, the website summary and the candidate notice all come together."),
    ("It holds up to a read", "Method, calculations, data description, scope and limits are all written down for procurement and regulators."),
    ("Light touch on your side", "We rarely need your model. Inputs, outputs and hiring results are usually all it takes."),
    ("Quick once data is in", "A same-day look at the file, then a firm date. Built for a launch you can't move."),
]
positions = [
    (Inches(0.6), Inches(1.95)), (Inches(4.73), Inches(1.95)), (Inches(8.86), Inches(1.95)),
    (Inches(0.6), Inches(4.25)), (Inches(4.73), Inches(4.25)), (Inches(8.86), Inches(4.25)),
]
cw = Inches(3.85)
ch = Inches(2.05)
for (x, yy), (t, body) in zip(positions, cards):
    rect(s, x, yy, cw, ch, fill=LIGHT, line=BORDER, line_w=Pt(1))
    tb, tf = textbox(s, Emu(int(x) + int(Inches(0.28))), Emu(int(yy) + int(Inches(0.28))),
                     Emu(int(cw) - int(Inches(0.55))), Emu(int(ch) - int(Inches(0.45))))
    para(tf, t, size=14.5, color=GREEN_DARK, bold=True, space_after=6)
    para(tf, body, size=12, color=SLATE, space_after=0)

# ============================================================== 12. NEXT STEPS / CLOSE
s = add_slide()
rect(s, 0, 0, WIDE_W, WIDE_H, fill=GREEN)
rect(s, 0, 0, Inches(0.35), WIDE_H, fill=GREEN_DARK)
logo(s, white=True)

tb, tf = textbox(s, Inches(1.0), Inches(0.9), Inches(11), Inches(1.0))
para(tf, "NEXT STEPS", size=14, color=WHITE, bold=True, space_after=4)
para(tf, "Let's start this week", size=40, color=WHITE, bold=True)

steps = [
    ("1", "Send us the file today", "We look at it the same day so we can give you a firm date."),
    ("2", "Confirm scope tomorrow", "We check the matching engine is an in-scope AEDT under LL 144."),
    ("3", "Lock the date and price", "A firm delivery date and the ~$5,000 number, both checked against your data."),
]
y = Inches(2.6)
for num, t, body in steps:
    rect(s, Inches(1.0), y, Inches(0.65), Inches(0.95), fill=WHITE)
    tbn, tfn = textbox(s, Inches(1.0), y, Inches(0.65), Inches(0.95), anchor=MSO_ANCHOR.MIDDLE)
    para(tfn, num, size=26, color=GREEN, bold=True, align=PP_ALIGN.CENTER, space_after=0)
    tb, tf = textbox(s, Inches(1.9), y, Inches(10.5), Inches(0.95), anchor=MSO_ANCHOR.MIDDLE)
    para(tf, t, size=19, color=WHITE, bold=True, space_after=2)
    para(tf, body, size=14, color=RGBColor(0xE6, 0xF0, 0xEC), space_after=0)
    y = Emu(int(y) + int(Inches(1.1)))

tb, tf = textbox(s, Inches(1.0), Inches(6.3), Inches(11), Inches(0.8))
runs(tf, [("If we settle scope and a date tomorrow, is there anything stopping us from starting this week?",
           WHITE, True)], size=17)

prs.save("/Users/gorkemcetin/verifywise/research/VerifyWise_NYC_LL144_GO_ACE.pptx")
print("Saved deck with", len(prs.slides._sldIdLst), "slides")
