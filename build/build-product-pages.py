#!/usr/bin/env python3
"""W3-4 产品页静态化：把 product-detail.html 模板生成 361 个静态页。

用法：
  python build/build-product-pages.py           # 生成到 products/{category}/{id}.html
  python build/build-product-pages.py --one rg-tb140s28d-f60   # 只生成一个（调试）

设计：
  - URL：/products/{category}/{id}（线上 /x.html 会 308 到 /x，故文件名带 .html、
    sitemap/canonical 一律用无扩展名形式）。
  - 静态页是 product-detail.html 的副本，改动点：
      1) <head>：真实 title / meta description / canonical / og / twitter
      2) 静态 Product + BreadcrumbList JSON-LD（data-jsonld="product-static" 等），
         并剥掉模板里的运行时注入 try/catch 块（避免双重 Product 实体）
      3) <body> 开头注入 window.__PRODUCT_ID__ / window.__PRODUCT_URL__，
         模板脚本优先用它取产品（不再依赖 ?id=）
      4) SSR 预填：h1 / 面包屑 / 主图 / 价格 / 交期 / 规格 / 描述 —— 无 JS 爬虫也有实质内容；
         浏览器端 JS 会用同样数据再填一遍，内容一致。
  - 幂等：每次全量重写；--prune 时删除 products/ 下不在当前产品库里的陈旧页面。
  - 产品库更新后重跑本脚本 + `python build/build-seo.py --with-products`。
"""
import json
import os
import re
import sys
import shutil
from html import escape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://www.rigebalighting.com"
TEMPLATE = os.path.join(ROOT, "product-detail.html")
OUTDIR = os.path.join(ROOT, "products")

BRAND = "RiGeBa Lighting"
MAX_TITLE = 65
TITLE_CAT = {
    "moving": "Moving Head Light", "pixel": "LED Pixel Light", "theatre": "Theatre Light",
    "par": "LED PAR Light", "laser": "Stage Laser", "controller": "DMX Controller",
    "profile": "LED Profile Spot", "effect": "Stage Effect Machine",
    "kinetic": "Kinetic LED Winch", "gobo": "Gobo Projector",
    "truss": "Stage Truss", "floor": "LED Dance Floor",
    "wireless-battery": "Wireless Battery LED Light", "follow-spot": "Follow Spot Light",
    "dj-booth": "LED DJ Booth", "hook-clamp": "Light Hook & Clamp",
    "truss-lift": "Truss Lift",
}

# 面包屑第 3 级：分类 -> 分类落地页（短标签 + pretty URL）。
# 产品页不再直接挂在 /products 总表下，而是走各自的商业分类页，
# 让 812 个详情页的权重汇聚到 17 个 range page，而不是一个泛目录。
CAT_RANGE = {
    "floor": ("LED Dance Floors", "led-dance-floor"),
    "kinetic": ("Kinetic Lighting", "kinetic-lighting"),
    "pixel": ("Pixel & Effect Lighting", "pixel-effect-lighting"),
    "moving": ("Moving Heads", "moving-heads"),
    "par": ("LED PAR & Uplights", "led-par-uplights"),
    "profile": ("LED Profile Spot", "led-profile-spot"),
    "theatre": ("Theatre Lighting", "theatre-lighting"),
    "laser": ("Laser Lights", "laser-lights"),
    "gobo": ("LED Gobo Projectors", "led-gobo-projector"),
    "controller": ("DMX Controllers", "dmx-controllers"),
    "effect": ("Stage Effect Machines", "stage-effect-machines"),
    "truss": ("Aluminium Truss", "aluminium-truss"),
}


def tidy(s):
    """Deterministic cleanup only - never invents product facts."""
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    s = re.sub(r"(?i)^\s*(new|hot|brand new)\s+", "", s)
    out = []
    for w in s.split():
        if w.isalpha() and w.islower() and len(w) > 2:
            w = w.capitalize()
        out.append(w)
    return " ".join(out).strip(" -,")


def new_title(p):
    """<category> <up to 3 spec words from name> <model> | RiGeBa Lighting, <=65 chars."""
    cat = TITLE_CAT.get(p["category"], p["category"].replace("-", " ").title())
    model = (p.get("model") or p["id"]).strip()
    spec = tidy(str(p.get("name") or "").replace(model, " "))
    cat_words = {re.sub(r"[^a-z0-9]", "", w.lower()) for w in cat.split()}
    cand = [w for w in spec.split()
            if re.sub(r"[^a-z0-9]", "", w.lower()) not in cat_words]
    suffix = " | " + BRAND
    for n in (3, 2, 1, 0):
        base = " ".join(x for x in (cat, " ".join(cand[:n]), model) if x)
        title = base + suffix
        if len(title) <= MAX_TITLE:
            return title
    return "%s %s%s" % (cat, model, suffix)


def strip_exw(s):
    """shortDesc -> keep the complete first sentence, drop the 'Factory EXW ...' quote clause."""
    s = re.sub(r"\s+", " ", str(s or "")).strip()
    s2 = re.sub(r"\.\s*Factory EXW.*$", ".", s, flags=re.S)
    if "EXW" in s2 or "$" in s2:
        raise ValueError("EXW clause not fully removed from shortDesc: %r" % s[:160])
    return s2.strip()


def load(name):
    with open(os.path.join(ROOT, "data", name), encoding="utf-8") as f:
        return json.load(f)


def jnum(x):
    """JS 风格数字：115.0 -> 115"""
    f = float(x)
    return int(f) if f == int(f) else f


def page_path(p):
    return "products/%s/%s.html" % (p["category"], p["id"])


def page_url(p):
    return "%s/products/%s/%s" % (SITE, p["category"], p["id"])


def build_page(tpl, p):
    cat_label = {
        "moving": "Moving Heads", "pixel": "Pixel & Effects", "theatre": "Theatre Lighting",
        "par": "LED PAR & Uplights", "laser": "Lasers", "controller": "Controllers",
        "profile": "LED Profile Spot", "effect": "Stage Effect Machines",
        "kinetic": "LED Kinetic Winch & Lighting Ball",
        "gobo": "LED Gobo & Logo Projector Light",
        "truss": "Aluminum Truss and Stage", "floor": "LED Dance Floor Light",
        "wireless-battery": "Wireless Battery LED Light", "follow-spot": "Follow Spot Light",
        "dj-booth": "LED DJ Booth & DJ Table", "hook-clamp": "Light Hook & Clamp",
        "truss-lift": "Truss Lift",
    }
    url = page_url(p)
    # 未知分类退化为 /products，绝不生成 404 链接
    range_label, range_slug = CAT_RANGE.get(
        p["category"], (cat_label.get(p["category"], p["category"]), None))
    range_url = "%s/%s" % (SITE, range_slug) if range_slug else SITE + "/products"
    name = p.get("name") or p["id"]
    # title 不拼 tagline：库里 tagline 多为截断文本（如 "Outdoor 360 degree emittin"），
    # name 本身已含型号 + 完整描述，SEO 价值更高
    title = new_title(p)
    desc = "%s: %s OEM / ODM ready." % (name, strip_exw(p.get("shortDesc") or name))
    images = (p.get("images") or ([p["image"]] if p.get("image") else []))
    imgs_abs = [u if u.startswith("http") else SITE + "/" + u.lstrip("/") for u in images]
    price = float(p.get("price") or 0)

    # ---------- 静态 JSON-LD ----------
    product_ld = {
        "@context": "https://schema.org",
        "@type": "Product",
        "@id": url + "#product",
        "name": name,
        # Entity links, not restated literals: /#brand and /#organization are
        # defined once on the homepage. The name stays inline because an answer
        # engine that reads ONE product page never resolves a foreign @id.
        "brand": {"@type": "Brand", "@id": SITE + "/#brand", "name": BRAND},
        "manufacturer": {"@type": "Organization", "@id": SITE + "/#organization", "name": BRAND},
        # The catalogue hierarchy: this model belongs to the range page that
        # lists it. Falls back to /products for ranges with no landing page.
        "isPartOf": {
            "@type": "CollectionPage",
            "@id": range_url + "#collection",
            "name": range_label,
            "url": range_url,
        },
        "url": url,
        "description": re.sub(r"\s+", " ", re.sub(r"<[^>]*>", " ", p.get("longDesc") or p.get("shortDesc") or name)).strip()[:500],
    }
    if p.get("model"):
        product_ld["sku"] = p["model"]
        product_ld["mpn"] = p["model"]
    if p.get("category"):
        product_ld["category"] = cat_label.get(p["category"], p["category"])
    if imgs_abs:
        product_ld["image"] = imgs_abs
    if p.get("video"):
        product_ld["subjectOf"] = {
            "@type": "VideoObject",
            "name": name + " demonstration video",
            "contentUrl": SITE + "/" + p["video"].lstrip("/"),
            "thumbnailUrl": imgs_abs[0] if imgs_abs else None,
        }
        if not product_ld["subjectOf"]["thumbnailUrl"]:
            del product_ld["subjectOf"]["thumbnailUrl"]
    if price > 0:
        product_ld["offers"] = {
            "@type": "Offer",
            "url": url,
            "price": jnum(price),
            "priceCurrency": p.get("currency") or "USD",
            "itemCondition": "https://schema.org/NewCondition",
            "availability": "https://schema.org/InStock",
            "seller": {"@id": SITE + "/#organization", "name": BRAND},
        }
    r, n = float(p.get("rating") or 0), int(p.get("reviews") or 0)
    if r > 0 and n > 0:
        product_ld["aggregateRating"] = {"@type": "AggregateRating", "ratingValue": r, "reviewCount": n}
    specs = [s for s in (p.get("specs") or []) if s.get("label") and s.get("value")][:20]
    if specs:
        product_ld["additionalProperty"] = [
            {"@type": "PropertyValue", "name": s["label"], "value": str(s["value"])} for s in specs
        ]
    crumb_ld = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": [
            {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE + "/"},
            {"@type": "ListItem", "position": 2, "name": "Products", "item": SITE + "/products"},
            {"@type": "ListItem", "position": 3, "name": range_label, "item": range_url},
            {"@type": "ListItem", "position": 4, "name": name, "item": url},
        ],
    }
    def ld_script(obj, kind):
        body = json.dumps(obj, ensure_ascii=False).replace("<", "\\u003c")
        return '<script type="application/ld+json" data-jsonld="%s">%s</script>' % (kind, body)

    # ---------- SSR 预填片段 ----------
    def h(s):
        return escape(str(s or ""), quote=True)

    spec_rows = "\n          ".join(
        '<div class="spec-row"><span class="label">%s</span><span class="value">%s</span></div>'
        % (h(s["label"]), h(s["value"])) for s in (p.get("specs") or [])
    ) or '<div class="loading-placeholder">Specifications on request.</div>'
    full_rows = "\n          ".join(
        '<div class="spec-row"><span class="label">%s</span><span class="value">%s</span></div>'
        % (h(s["label"]), h(s["value"])) for s in (p.get("fullSpecs") or [])
    ) or "<p>No extended specs available.</p>"
    feat_lis = "\n          ".join("<li>%s</li>" % h(f) for f in (p.get("features") or []))
    desc_html = "<h3>%s</h3>\n        <p>%s</p>" % (h(p.get("shortDesc") or name), h(p.get("longDesc") or ""))
    if feat_lis:
        desc_html += '\n        <ul style="margin: 16px 0 0 24px; color: var(--text-2); line-height: 1.9;">\n          %s\n        </ul>' % feat_lis
    price_txt = "$%s" % jnum(price) if price > 0 else "Price on request"
    note_txt = "/ unit (%s, MOQ %s)" % (p.get("incoterm") or "FOB Shenzhen", p.get("moq") or 1)
    lead_txt = "Lead time: %s \u00b7 OEM logo from %s units \u00b7 %s warranty" % (
        p.get("leadTime") or "on request", p.get("oemFrom") or "TBD", p.get("warranty") or "on request")
    # SSR downloads: spec sheet + manual (when available) + any catalog downloads
    dl_cards = (
        '<a href="/assets/specs/%s.pdf" class="download-card" target="_blank" rel="noopener">\n'
        '          <div class="download-icon">\U0001f4c4</div>\n'
        '          <div class="download-info"><strong>Specification Sheet</strong><br/><small>PDF · %s</small></div>\n'
        '        </a>' % (h(p["id"]), h(p.get("model") or p["id"]))
    )
    if p.get("manual"):
        dl_cards += (
            '\n        <a href="/%s" class="download-card" target="_blank" rel="noopener">\n'
            '          <div class="download-icon">\U0001f4d8</div>\n'
            '          <div class="download-info"><strong>%s</strong><br/><small>PDF · %s</small></div>\n'
            '        </a>' % (h(p["manual"].lstrip("/")), h(p.get("manualLabel") or "User Manual"),
                            h(p.get("model") or p["id"]))
        )
    for d in (p.get("downloads") or []):
        lbl = str(d.get("label") or "Document")
        dl_cards += (
            '\n        <a href="assets/downloads/%s" class="download-card" target="_blank" rel="noopener">\n'
            '          <div class="download-icon">\U0001f4c4</div>\n'
            '          <div class="download-info"><strong>%s</strong><br/><small>%s</small></div>\n'
            '        </a>' % (h(d.get("filename") or ""), h(lbl.split(" (")[0]),
                            h(lbl.split("(")[1].replace(")", "") if "(" in lbl else "PDF"))
        )

    src = tpl
    # ---------- 0) <base href="/">：页面在 /products/{cat}/ 深处，
    # 模板里 assets/... 与 *.html 链接全是根相对写法，base 一次修正全部相对引用 ----------
    anchor = '<head>\n'
    assert src.count(anchor) == 1, "head anchor"
    src = src.replace(anchor, '<head>\n  <base href="/" />\n', 1)
    # ---------- 1) head：title / meta / canonical / og ----------
    src = re.sub(r"<title id=\"pageTitle\">.*?</title>",
                 "<title id=\"pageTitle\">%s</title>" % h(title), src, count=1)
    src = re.sub(r"<meta name=\"description\" id=\"pageDescription\" content=\"[^\"]*\" />",
                 "<meta name=\"description\" id=\"pageDescription\" content=\"%s\" />" % h(desc), src, count=1)
    head_extra = (
        '  <link rel="canonical" href="%s" />\n'
        '  <meta property="og:type" content="product" />\n'
        '  <meta property="og:site_name" content="RiGeBa Lighting" />\n'
        '  <meta property="og:title" content="%s" />\n'
        '  <meta property="og:description" content="%s" />\n'
        '  <meta property="og:url" content="%s" />\n'
        '  <meta name="twitter:card" content="summary_large_image" />\n'
        '  <meta name="twitter:title" content="%s" />\n'
        '  <meta name="twitter:description" content="%s" />\n'
        % (h(url), h(title), h(desc), h(url), h(title), h(desc))
    )
    if imgs_abs:
        head_extra += (
            '  <meta property="og:image" content="%s" />\n'
            '  <meta property="og:image:alt" content="%s" />\n'
            '  <meta name="twitter:image" content="%s" />\n' % (h(imgs_abs[0]), h(name), h(imgs_abs[0]))
        )
    head_extra += "  " + ld_script(product_ld, "product-static") + "\n  " + ld_script(crumb_ld, "breadcrumb-static") + "\n"
    anchor = '  <link rel="stylesheet" href="assets/css/style.css'
    assert src.count(anchor) == 1, "stylesheet anchor"
    src = src.replace(anchor, head_extra + anchor, 1)

    # ---------- 1b) 剥掉运行时 SEO 覆盖：静态页的 title / description 以 <head> 为准 ----------
    m_seo = re.search(
        r"\n *// 1\. SEO 元数据[^\n]*\n *document\.title[^\n]*\n"
        r" *document\.getElementById\('pageDescription'\)[^\n]*\n", src)
    assert m_seo, "runtime SEO override block not found"
    src = src[:m_seo.start()] + "\n" + src[m_seo.end():]
    # ---------- 2) 剥掉运行时 JSON-LD try/catch（静态页用静态块） ----------
    m = re.search(r"\n    // 1b\. 结构化数据[\s\S]*?\n    \} catch \(e\) \{[^}]*\}", src)
    if not m:
        m = re.search(r"\n    // 1b\. 结构化数据[\s\S]*?\n    \} catch \(e\)[^\n]*", src)
    assert m, "runtime jsonld block not found"
    src = src[:m.start()] + "\n" + src[m.end():]

    # ---------- 3) body 开头注入全局 ID ----------
    glob = ('<script>window.__PRODUCT_ID__=%s;window.__PRODUCT_URL__="/products/%s/%s";</script>\n'
            % (json.dumps(p["id"]), p["category"], p["id"]))
    anchor = "<body>\n"
    assert src.count(anchor) == 1, "body anchor"
    src = src.replace(anchor, "<body>\n" + glob, 1)

    # ---------- 4) SSR 预填 ----------
    subs = [
        ('<h1 id="productName">Loading…</h1>', '<h1 id="productName">%s</h1>' % h(name)),
        ('<span id="breadcrumbName">Loading…</span>', '<span id="breadcrumbName">%s</span>' % h(name)),
        ('<a href="products.html" id="breadcrumbCat">Loading…</a>',
         '<a href="%s" id="breadcrumbCat">%s</a>' % (h(range_url), h(range_label))),
        # 规格书 PDF 是逐款生成的静态资产，必须烘进 href：无 JS 爬虫也要能拿到链接
        ('<a href="#" class="btn btn-ghost" id="specPdf" data-role="spec-pdf">',
         '<a href="/assets/specs/%s.pdf" class="btn btn-ghost" id="specPdf" data-role="spec-pdf">'
         % h(p["id"])),
        ('<img src="" alt="" id="galleryMainImg" class="gallery-main-img" />',
         '<img src="%s" alt="%s" id="galleryMainImg" class="gallery-main-img" />'
         % (h(imgs_abs[0]) if imgs_abs else "", h(name))),
        ('<button type="button" class="pm-play-badge" id="pmPlayBadge" style="display:none"',
         '<button type="button" class="pm-play-badge" id="pmPlayBadge" style="display:%s"'
         % ("inline-block" if p.get("video") else "none")),
        ('<button type="button" class="btn btn-ghost pm-video-btn" id="productVideoBtn" data-video="" style="display:none;width:100%;margin-top:14px;">',
         '<button type="button" class="btn btn-ghost pm-video-btn" id="productVideoBtn" data-video="%s" style="display:%s;width:100%%;margin-top:14px;">'
         % (h("/" + p["video"].lstrip("/")) if p.get("video") else "",
            "inline-flex" if p.get("video") else "none")),
        ('<div class="download-grid" id="downloadsGrid"></div>',
         '<div class="download-grid" id="downloadsGrid">\n        %s\n      </div>' % dl_cards),
        ('<span id="productPrice">$—</span>', '<span id="productPrice">%s</span>' % h(price_txt)),
        ('<small id="productPriceNote">/ unit (FOB Shenzhen)</small>',
         '<small id="productPriceNote">%s</small>' % h(note_txt)),
        ("Lead time: Loading…", h(lead_txt)),
        ('<div class="spec-list" id="specList">\n          <div class="loading-placeholder">Loading specifications…</div>\n        </div>',
         '<div class="spec-list" id="specList">\n          %s\n        </div>' % spec_rows),
        ('<div class="spec-list" id="fullSpecList">\n          <div class="loading-placeholder">Loading full specs…</div>\n        </div>',
         '<div class="spec-list" id="fullSpecList">\n          %s\n        </div>' % full_rows),
        ('<div class="tab-panel active" data-panel="desc" id="descPanel">\n        <div class="loading-placeholder">Loading description…</div>\n      </div>',
         '<div class="tab-panel active" data-panel="desc" id="descPanel">\n        %s\n      </div>' % desc_html),
    ]
    for old, new in subs:
        assert src.count(old) == 1, "SSR anchor not unique: %s" % old[:60]
        src = src.replace(old, new)
    return src


def main():
    one = None
    prune = False
    for a in sys.argv[1:]:
        if a == "--prune":
            prune = True
        elif a.startswith("--one"):
            one = a.split("=", 1)[1] if "=" in a else None
            if not one and len(sys.argv) > sys.argv.index(a) + 1:
                one = sys.argv[sys.argv.index(a) + 1]

    with open(TEMPLATE, encoding="utf-8") as f:
        tpl = f.read()
    data = load("products.json")
    products = data["products"]
    if one:
        products = [p for p in products if p["id"] == one]
        assert products, "product not found: %s" % one

    written = 0
    for p in products:
        assert p.get("category") and p.get("id"), p
        out = os.path.join(ROOT, page_path(p).replace("/", os.sep))
        os.makedirs(os.path.dirname(out), exist_ok=True)
        html = build_page(tpl, p)
        with open(out, "w", encoding="utf-8", newline="\n") as f:
            f.write(html)
        written += 1

    removed = 0
    if prune and not one:
        valid = {page_path(p).replace("/", os.sep) for p in data["products"]}
        for dirpath, _dirs, files in os.walk(OUTDIR):
            for fn in files:
                full = os.path.join(dirpath, fn)
                rel = os.path.relpath(full, ROOT)
                if rel not in valid:
                    os.remove(full)
                    removed += 1
        for dirpath, dirs, files in os.walk(OUTDIR, topdown=False):
            if not os.listdir(dirpath):
                os.rmdir(dirpath)

    print("written %d pages -> %s" % (written, os.path.relpath(OUTDIR, ROOT)))
    if removed:
        print("pruned %d stale pages" % removed)
    total = len(data["products"])
    print("catalog total = %d" % total)


if __name__ == "__main__":
    main()
