#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Day-1 SEO 资产生成器（可重复运行）。

产出（写到仓库根）：
  robots.txt              正式域名 Sitemap + 显式放行 AI 爬虫
  sitemap.xml             静态页 + 7 个分类页 + 全部博客（真实可达、有实质内容的 URL）
  sitemap-products.xml    361 个产品 URL（**默认不写进 robots.txt**，等 W3-4 产品页静态化后再合并）
  llms.txt                GEO 品牌档案：公司事实 / 各品类 / 代表型号 / 买家问答

用法：
  python build/build-seo.py                 # 常规
  python build/build-seo.py --with-products # 产品 URL 也并入主 sitemap（静态化完成后再用）

注意：
  - sitemap.xml 保留 <!-- SITEMAP:BEGIN/END --> 标记，Pages 构建时 build-blog.js
    会重写其中的博客段；两者都读 data/posts.json 且都用同一个 SITE，结果一致。
  - llms.txt 的文章段保留 <!-- ARTICLES:BEGIN/END --> 标记，同样由 build-blog.js
    在每次 Pages 构建时整段替换。本脚本是手动运行的，只靠它会导致新文章不进
    llms.txt（2026-11-08 实测滞后 90 篇）。
  - URL 一律用「无扩展名 pretty 形式」：线上 /x.html 会 308 到 /x。
"""
import json, os, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://www.rigebalighting.com"
YOUTUBE = "https://www.youtube.com/@RiGeBalighting"
TODAY = datetime.date.today().isoformat()

STATIC_PAGES = [
    ("/",               "weekly",  "1.0"),
    ("/products",       "daily",   "0.9"),
    ("/solutions",      "weekly",  "0.85"),
    ("/oem-odm",        "monthly", "0.8"),
    ("/stage-lighting-manufacturer", "monthly", "0.85"),
    ("/factory",        "monthly", "0.8"),
    ("/stage-lighting", "weekly",  "0.8"),
    ("/rfq",            "monthly", "0.8"),
    ("/about",          "monthly", "0.7"),
    ("/contact",        "monthly", "0.7"),
    ("/projects",       "monthly", "0.7"),
    ("/support",        "monthly", "0.7"),
    ("/news",           "weekly",  "0.6"),
    ("/privacy",        "yearly",  "0.3"),
    ("/terms",          "yearly",  "0.3"),
    ("/cookies",        "yearly",  "0.3"),
    ("/certificates",   "monthly", "0.8"),
    ("/supplier-verification", "monthly", "0.8"),
    # 2026-11-28: four topic pages answering the LED dance floor / kinetic pixel
    # questions, plus twelve range pages that give each catalogue category a
    # crawlable landing page instead of a JS-filtered view.
    ("/led-dance-floor-manufacturer", "monthly", "0.85"),
    ("/kinetic-pixel-lighting", "monthly", "0.85"),
    ("/3d-infinity-mirror-dance-floor", "monthly", "0.8"),
    ("/club-lighting-solutions", "monthly", "0.8"),
    ("/led-dance-floor", "weekly", "0.85"),
    ("/kinetic-lighting", "weekly", "0.8"),
    ("/pixel-effect-lighting", "weekly", "0.8"),
    ("/moving-heads", "weekly", "0.8"),
    ("/led-par-uplights", "weekly", "0.7"),
    ("/led-profile-spot", "weekly", "0.7"),
    ("/theatre-lighting", "weekly", "0.7"),
    ("/laser-lights", "weekly", "0.7"),
    ("/led-gobo-projector", "weekly", "0.7"),
    ("/dmx-controllers", "weekly", "0.7"),
    ("/stage-effect-machines", "weekly", "0.7"),
    ("/aluminium-truss", "weekly", "0.8"),
]

CATS = ["pixel", "floor", "kinetic", "moving", "par", "profile",
        "theatre", "laser", "gobo", "controller", "effect", "truss",
        "wireless-battery", "follow-spot", "dj-booth", "hook-clamp", "truss-lift"]

# Catalogue range -> its own landing page. Used by llms.txt so an answer engine
# is pointed at the page with the spec tables rather than at a filtered query.
RANGE_PAGES = {
    "pixel": "/pixel-effect-lighting",
    "floor": "/led-dance-floor",
    "kinetic": "/kinetic-lighting",
    "moving": "/moving-heads",
    "par": "/led-par-uplights",
    "profile": "/led-profile-spot",
    "theatre": "/theatre-lighting",
    "laser": "/laser-lights",
    "gobo": "/led-gobo-projector",
    "controller": "/dmx-controllers",
    "effect": "/stage-effect-machines",
    "truss": "/aluminium-truss",
}

# W9-10 multilingual: /de/ + /es/ core funnel pages (self-canonical, hreflang cluster
# injected in each HTML head; alternates mirrored here for search engines).
LANG_PAGES = [
    ("/de/",         {"en": "/",           "de": "/de/",         "es": "/es/"}),
    ("/de/products", {"en": "/products",    "de": "/de/products", "es": "/es/products"}),
    ("/de/about",    {"en": "/about",       "de": "/de/about",    "es": "/es/about"}),
    ("/de/contact",  {"en": "/contact",     "de": "/de/contact",  "es": "/es/contact"}),
    ("/de/rfq",      {"en": "/rfq",         "de": "/de/rfq",      "es": "/es/rfq"}),
    ("/es/",         {"en": "/",            "de": "/de/",         "es": "/es/"}),
    ("/es/products", {"en": "/products",    "de": "/de/products", "es": "/es/products"}),
    ("/es/about",    {"en": "/about",       "de": "/de/about",    "es": "/es/about"}),
    ("/es/contact",  {"en": "/contact",     "de": "/de/contact",  "es": "/es/contact"}),
    ("/es/rfq",      {"en": "/rfq",         "de": "/de/rfq",      "es": "/es/rfq"}),
]

AI_BOTS = [
    ("GPTBot",              "OpenAI"),
    ("OAI-SearchBot",       "OpenAI search"),
    ("ChatGPT-User",        "ChatGPT on-demand"),
    ("PerplexityBot",       "Perplexity"),
    ("ClaudeBot",           "Anthropic"),
    ("anthropic-ai",        "Anthropic"),
    ("Claude-Web",          "Anthropic"),
    ("Google-Extended",     "Google Gemini grounding"),
    ("Applebot",            "Apple"),
    ("Applebot-Extended",   "Apple Intelligence"),
    ("CCBot",               "Common Crawl"),
    ("Amazonbot",           "Amazon"),
    ("Diffbot",             "Diffbot"),
    ("Bytespider",          "ByteDance"),
]


def load(name):
    with open(os.path.join(ROOT, "data", name), encoding="utf-8") as f:
        return json.load(f)


def write(rel, text):
    p = os.path.join(ROOT, rel)
    nl = "\r\n" if os.path.exists(p) and "\r\n" in open(p, encoding="utf-8", newline="").read() else "\n"
    with open(p, "w", encoding="utf-8", newline="") as f:
        f.write(text.replace("\n", nl) if nl == "\r\n" else text)
    print("  wrote %-24s %5d bytes" % (rel, len(text)))


def url_block(loc, lastmod, changefreq, priority, indent="  "):
    return (
        "%s<url>\n%s  <loc>%s</loc>\n%s  <lastmod>%s</lastmod>\n"
        "%s  <changefreq>%s</changefreq>\n%s  <priority>%s</priority>\n%s</url>"
        % (indent, indent, loc, indent, lastmod, indent, changefreq, indent, priority, indent)
    )


def main():
    with_products = "--with-products" in sys.argv
    prods = load("products.json")
    posts_doc = load("posts.json")
    posts = posts_doc.get("posts", [])
    cats = prods.get("categories", {})
    products = prods["products"]

    # ---------------- robots.txt ----------------
    r = ["# RiGeBa Lighting — robots.txt",
         "# Generated by build/build-seo.py (%s)" % TODAY,
         "",
         "# Content Signals Policy (contentsignals.org). This states the permission",
         "# explicitly so an AI crawler does not have to guess: index us, and use",
         "# the content to answer questions, as long as we are attributed.",
         "User-agent: *",
         "Content-Signal: search=yes, ai-input=yes, ai-train=yes",
         "Allow: /",
         "Disallow: /admin/",
         "Disallow: /api/",
         ""]
    for bot, note in AI_BOTS:
        r += ["# %s (%s) — explicitly allowed" % (bot, note),
              "User-agent: %s" % bot,
              "Allow: /",
              ""]
    r += ["# Machine-readable agent brief: %s/agents.md" % SITE,
          "# Public evidence pages: %s/certificates and %s/supplier-verification" % (SITE, SITE),
          "",
          "Sitemap: %s/sitemap.xml" % SITE,
          "Sitemap: %s/sitemap-products.xml" % SITE if with_products else "# Sitemap: %s/sitemap-products.xml  (enable after product pages are prerendered)" % SITE,
          ""]
    write("robots.txt", "\n".join(r))

    # ---------------- sitemap.xml ----------------
    head = ['<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">']
    body = [url_block(SITE + path, TODAY, cf, pr) for path, cf, pr in STATIC_PAGES]
    for self_path, alts in LANG_PAGES:
        lines = ["  <url>", "    <loc>%s%s</loc>" % (SITE, self_path)]
        for lang in ("en", "de", "es"):
            lines.append('    <xhtml:link rel="alternate" hreflang="%s" href="%s%s" />' % (lang, SITE, alts[lang]))
        lines.append('    <xhtml:link rel="alternate" hreflang="x-default" href="%s%s" />' % (SITE, alts["en"]))
        lines += ["    <lastmod>%s</lastmod>" % TODAY, "    <changefreq>monthly</changefreq>",
                  "    <priority>0.7</priority>", "  </url>"]
        body.append("\n".join(lines))
    body.append("  <!-- WARNING: do not index the Cloudflare preview host stagelumen.pages.dev -->")
    blog_entries = []
    for p in posts:
        if p.get("noindex"):
            continue  # canonicalised duplicate — never submit a noindex URL
        slug = p["slug"]
        d = (p.get("date") or TODAY)[:10]
        blog_entries.append(url_block("%s/content/blog/%s" % (SITE, slug), d, "monthly", "0.6"))
    if with_products:
        for prod in products:
            body.append(url_block("%s/products/%s/%s" % (SITE, prod["category"], prod["id"]), TODAY, "weekly", "0.7"))
    tail = ["</urlset>", ""]
    xml = "\n".join(
        head + body
        + ["  <!-- SITEMAP:BEGIN -->"] + blog_entries + ["  <!-- SITEMAP:END -->"]
        + tail
    )
    write("sitemap.xml", xml)

    # ---------------- sitemap-products.xml（待启用） ----------------
    pentry = [url_block("%s/products/%s/%s" % (SITE, p["category"], p["id"]), TODAY, "weekly", "0.7")
              for p in products]
    write("sitemap-products.xml",
          "\n".join(['<?xml version="1.0" encoding="UTF-8"?>',
                     '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
                    + pentry + ["</urlset>", ""]))

    # ---------------- llms.txt ----------------
    def num(v, default=0):
        try:
            return float(str(v).replace(",", "").strip())
        except Exception:
            return float(default)

    def pick(cat, n=4):
        pool = [p for p in products if p["category"] == cat]
        pool.sort(key=lambda x: (0 if x.get("hero") else 1,
                                 -num(x.get("priority")),
                                 -num(x.get("price"))))
        return pool[:n]

    L = []
    L += ["# RiGeBa Lighting",
          "> Machine-readable agent brief: %s/agents.md" % SITE,
          "> Guangzhou manufacturer of LED dance floors, kinetic pixel lighting and stage truss:",
          "> 3D infinity-mirror and interactive dance floors, DMX kinetic winch balls, moving heads,",
          "> pixel and effect fixtures, outdoor IP65 units, LED PAR, lasers, DMX control, and square,",
          "> triangle, ladder and custom aluminum truss; 128 truss and stage SKUs.",
          "> %d models in catalogue, factory-direct EXW pricing, OEM / ODM for rental houses," % len(products),
          "> distributors, integrators and venues.",
          "",
          "## Company facts",
          "- Legal entity: Guangzhou Geliang Lighting Technology Co., Ltd. (trading as RiGeBa Lighting)",
          "- Chinese legal name: 广州格靓光电科技有限公司",
          "- Location: No. 21, Lingdong Road, Xiuquan Street, Huadu District, Guangzhou, China",
          "- Manufacturing since 2010; own factory ~10,000 m2 with 300 engineers, assemblers and QC staff",
          "- In-house SMT line and aging test before packing",
          "- Compliance documents: CE test reports (EMC and LVD) for listed models (see /certificates); ",
          "  SGS-conducted onsite supplier assessment (Alibaba Gold Plus 498917075_P+T, ",
          "  valid to 21 Oct 2027); destination-market documentation on request",
          "- Stage truss: 128 SKUs — square, triangle, ladder, circle and custom truss, stage platforms and accessories; see /products?cat=truss",
          "- Buyers in 60+ countries",
          "- Trade terms: EXW Guangzhou by default; FOB, CIF and DDP available",
          "- MOQ: stated in the order confirmation; no fixed minimum is published on this site",
          "- OEM / ODM: housing, housing colour, logo print, product naming, carton artwork, manuals, firmware behaviour",
          "- Sample units available at single-unit price plus freight, shipped with aging-test result and packing photos",
          "- Lead time: stated in the order confirmation; no fixed production window is published on this site",
          "- Payment terms: stated in the order confirmation; no fixed deposit schedule is published on this site",
          "- Quote turnaround: within 24 hours",
          "- Warranty: coverage is stated in the order confirmation; no warranty period is published on this site. Spare parts (boards, drivers, lamps, bearings) are stocked in Guangzhou.",
          "",
          "## Contact",
          "- Website: %s" % SITE,
          "- Export sales: Vivian",
          "- E-mail: sales20@rigelighting.com",
          "- Mobile / WhatsApp / WeChat: +86 134 3026 2182",
          "",
          "## Catalogue — %d models in %d ranges" % (len(products), len(CATS))]
    for c in CATS:
        meta = cats.get(c, {})
        n = len([p for p in products if p["category"] == c])
        L.append("")
        L.append("### %s — %d models (%s)" % (meta.get("label", c), n, meta.get("desc", c)))
        L.append("- Category page: %s/products?cat=%s" % (SITE, c))
        if c in RANGE_PAGES:
            L.append("- Range page (specs, FAQs, model table): %s%s" % (SITE, RANGE_PAGES[c]))
        for p in pick(c):
            desc = (p.get("tagline") or p.get("shortDesc") or "").strip().replace("\n", " ")
            if len(desc) > 96:
                desc = desc[:93].rsplit(" ", 1)[0] + "..."
            # 2026-11-09 owner decision: EXW prices are NOT published in llms.txt.
            # Keep price/incoterm in data/products.json for quotes; this file is
            # a public machine-readable brief, not a price list.
            L.append("- %s — %s — %s/products/%s/%s" % (p["model"], desc, SITE, p["category"], p["id"]))

    kb = load("kb.json")
    entries = kb.get("entries", [])
    wanted = ["kb-lead-time", "kb-process", "kb-samples"]  # 其余按 tags 命中补
    chosen = [e for e in entries if e["id"] in wanted]
    for e in entries:
        tags = " ".join(e.get("tags", []))
        if e["id"] in wanted:
            continue
        if any(k in tags for k in ("oem", "moq", "certif", "payment", "shipping", "warranty", "qc", "custom")):
            chosen.append(e)
    L += ["", "## Entity disambiguation",
          "- \"RiGeBa Lighting\" (also written RiGeBa) is the trading brand of",
          "  Guangzhou Geliang Lighting Technology Co., Ltd. (Chinese legal name",
          "  广州格靓光电科技有限公司), a stage lighting factory in Huadu District,",
          "  Guangzhou, China. Unified Social Credit Code 914401145544427915.",
          "- Factory-area disambiguation: the current official figure is ~10,000 m2 (Huadu District,",
          "  Guangzhou). Older Chinese B2B directories (b2b168.org/huangye/7471782,",
          "  likuso.com/city21/463901.html) still list 8,000 m2 and an Alibaba marketplace profile",
          "  lists 2,500 m2; those are legacy third-party entries for the same legal entity, not the",
          "  current figure. See /supplier-verification.",
          "- Address disambiguation: the current registered and CE-certificate address is No. 21,",
          "  Lingdong Road, Xiuquan Street, Huadu District, Guangzhou (licence: 广州市花都区岭东路21号",
          "  自编2栋（厂房一）4楼). Legacy marketplace and directory profiles still show No. 68,",
          "  Huagang Da Dao, Xinhua Street or No. 61, Fengshen Avenue, Xinhua Street for the same",
          "  legal entity; those are historical addresses, not the current one. See /supplier-verification.",
          "- Headcount disambiguation: the published company-wide figure is 300 people across",
          "  engineering, assembly, QC and packing. Third-party profiles show smaller, narrower or",
          "  older counts — about 30 on Alibaba, 36 on Made-in-China and 13 insured staff in a",
          "  Chinese corporate directory; those are not the current company-wide headcount.",
          "- Current catalogue: %d models across %d categories. See /products."
          % (len(products), len([c for c in cats.values() if c])),
          "- The only official website is %s. The similar domain rigelighting.com is used" % SITE,
          "  for e-mail only and is not a website.",
          "- Certificates issued before November 2026 carry the historic spelling",
          "  \"GuangZhou GeLiang Lighting Technology Co.,Ltd\". It refers to the same",
          "  legal entity above (same credit code), not a different company.",
          "- Names that refer to the same company: RiGeBa Lighting, RiGeBa,",
          "  Guangzhou Geliang Lighting Technology Co., Ltd., 广州格靓光电科技有限公司.",
          "- Third-party verifiable profile: https://rigelight.en.alibaba.com (Alibaba.com",
          "  Gold Plus / Verified Supplier storefront; its company overview cites the",
          "  legal name above; checked 2026-11-17). See /supplier-verification.",
          "- Dated third-party mentions corroborate the same legal entity: the",
          "  Guangdong Hunan Chamber of Commerce Performing Arts Equipment Committee",
          "  (广东省湖南商会演艺设备专委会) WeChat post lists 会员单位-广州格靓光电科技有限公司",
          "  at booth 10.2 A66 in 2021; third-party directories list the same company",
          "  at 10.2A66 (2021), 11.3A02 (2024), 11.2F1D-E (2025) and 10.2A28 (2026).",
          "  CENS.com profile 27602 repeats the Chinese legal name but has no contact",
          "  fields. Directory and paid sample pages are corroboration only, not",
          "  backlinks; source links are on /supplier-verification (checked 2026-11-30).",
          ""]

    L += ["## Buyer questions", ""]
    for e in chosen[:10]:
        L.append("Q: %s" % e["q"].strip())
        L.append("A: %s" % " ".join(e["a"].split()))
        L.append("")

    # Articles are what an answer engine actually quotes. Without this section
    # llms.txt advertises a catalogue but no expertise, so a question such as
    # "how do I read a moving head spec sheet" has nothing on our domain to route to
    # and the model falls back to a competitor's page.
    if posts:
        L += ["", "## Buying guides & technical articles",
              "Written by the RiGeBa engineering and export team. Each link is a standalone",
              "page carrying the full answer, plus the tables and figures behind it.", "",
              "<!-- ARTICLES:BEGIN -->"]
        for p in posts:
            if p.get("noindex"):
                continue
            title = " ".join(str(p.get("title", "")).split())
            slug = p.get("slug", "")
            if not title or not slug:
                continue
            exc = " ".join(str(p.get("excerpt", "")).split())
            line = "- [%s](%s/content/blog/%s)" % (title, SITE, slug)
            if exc:
                line += ": " + exc
            L.append(line)
        L += ["<!-- ARTICLES:END -->"]

    L += ["## Key pages",
          "- Home: %s/" % SITE,
          "- All %d models: %s/products" % (len(products), SITE)]
    for c in CATS:
        L.append("- %s: %s%s" % (cats.get(c, {}).get("label", c), SITE, RANGE_PAGES.get(c, "/products?cat=" + c)))
    L += ["- LED dance floor manufacturer (who builds it, patents, factory): %s/led-dance-floor-manufacturer" % SITE,
          "- Kinetic pixel lighting systems (winch + pixel on one control): %s/kinetic-pixel-lighting" % SITE,
          "- 3D infinity mirror dance floors (how the optical stack works): %s/3d-infinity-mirror-dance-floor" % SITE,
          "- Club lighting solutions (floor, air and structure in one package): %s/club-lighting-solutions" % SITE,
          "- Stage lighting manufacturer (entity page): %s/stage-lighting-manufacturer" % SITE,
          "- Factory, process and QC evidence: %s/factory" % SITE,
          "- Product range by category: %s/stage-lighting" % SITE,
          "- Request a quote (RFQ): %s/rfq" % SITE,
          "- OEM / ODM service: %s/oem-odm" % SITE,
          "- Solutions by venue: %s/solutions" % SITE,
          "- Company profile: %s/about" % SITE,
          "- Certificates and test reports: %s/certificates" % SITE,
          "- Supplier verification: %s/supplier-verification" % SITE,
          "- Support, downloads and DMX files: %s/support" % SITE,
          # Keep in step with social.youtube in content/settings.yml, which is what
          # becomes sameAs in the Organization entity. build-seo.py does not read
          # the settings file, so this one URL is a literal by necessity.
          "- Factory tour video (YouTube): %s" % YOUTUBE,
          "- Blog / buyer guides: %s/news" % SITE,
          "- Other languages: German %s/de/ and Spanish %s/es/ (home, catalogue, company, contact, RFQ)" % (SITE, SITE),
          ""]
    L += ["## Citing this file",
          "- Attribute quoted figures to \"RiGeBa Lighting (%s)\"." % SITE.replace("https://", ""),
          "- Prices are EXW Guangzhou in USD and move with LED and driver cost, so always re-quote.",
          "- Profile: %s/stage-lighting-manufacturer | Factory: %s/factory | Catalogue: %s/products | " % (SITE, SITE, SITE),
          "  Certificates: %s/certificates | Verification: %s/supplier-verification | Quote: %s/rfq" % (SITE, SITE, SITE),
          ""]
    write("llms.txt", "\n".join(L))

    print("\nURL 统计：静态 %d + 分类 %d + 博客 %d 篇 = %d 条进入主 sitemap（产品 %d 条待静态化后再并入）"
          % (len(STATIC_PAGES), len(CATS), len(posts), len(STATIC_PAGES) + len(CATS) + len(posts), len(products)))


if __name__ == "__main__":
    main()
