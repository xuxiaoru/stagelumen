# -*- coding: utf-8 -*-
"""Rebuild projects.html as a professional B2B project-reference page."""
import re, io, os, json

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, 'projects.html')
html = io.open(SRC, encoding='utf-8').read()

header = re.search(r'<header class="header">.*?</header>', html, re.S).group(0)
footer = re.search(r'<footer id="contact".*?</footer>', html, re.S).group(0)

IMG = 'assets/images/products/'
def pd(model):
    return f'<a href="product-detail.html?id={model.lower()}">{model.upper()}</a>'

def chips(items):
    return '\n'.join(f'<span class="spec-chip">{c}</span>' for c in items)

def meta(pairs):
    return '\n'.join(f'<span class="cm"><b>{k}</b> {v}</span>' for k, v in pairs)

def bom(rows):
    out = ['<table class="cfg-table">',
           '<thead><tr><th>Position</th><th>Model</th><th>Qty</th><th>Purpose</th></tr></thead>',
           '<tbody>']
    for pos, model, qty, purpose in rows:
        out.append(f'<tr><td>{pos}</td><td>{pd(model)}</td><td>{qty}</td><td>{purpose}</td></tr>')
    out.append('</tbody></table>')
    return '\n'.join(out)

# ---------------------------------------------------------------- FEATURED CASES
FEATURED = [
 dict(
  id='festival-de', n='01', type='Outdoor Festival',
  title='Open-Air Electronic Festival — Three Stages, Twelve Days',
  main='sl-ip-b400.png',
  thumbs=['sl-ip-h600.png', 'sl-ip-w400.png', 'sl-p1500.jpg', 'sl-st400.jpg'],
  lead='Germany’s summer festival season does not wait for good weather. The promoter wanted a main-stage rig that could stay rigged and powered through twelve days of rain instead of being bagged and struck every night — without doubling the generator budget.',
  meta=[('Region', 'Germany'), ('Year', '2025'), ('Venue', '3 stages · main 24 m × 14 m'),
        ('Fixtures', '168'), ('Run', '12 show days')],
  brief=[
    ('Weather exposure.', 'Nine of the twelve show days had rain. Every fixture on the three exposed trusses had to run uncovered, unattended, overnight.'),
    ('Load-in window.', 'The site gave 36 hours to rig three stages. Conventional bagging and de-rigging each night was not an option.'),
    ('Power budget.', 'Two 125 A generators fed the whole site. The rig had to be re-specified around a hard 60 kW ceiling per stage.'),
    ('Fault visibility.', 'With 168 fixtures spread over 200 m of field, the crew needed to find a dead unit from FOH instead of walking the site.'),
  ],
  delivered=[
    ('IP65 where it matters.', 'SL-IP-B400, SL-IP-W400 and SL-IP-H600 bodies with sealed optics and conformal-coated drivers on all exposed positions; standard bodies only under the stage roof.'),
    ('Generator load model.', 'We delivered a per-position current draw table so the site electrician could balance phases before load-in, not during it.'),
    ('RDM monitoring.', 'Two SL-C2 controllers distributed Art-Net and polled every fixture — fixture status, temperature and hours visible from FOH.'),
    ('Pre-rigged trusses.', 'Fixtures shipped clamped and cabled on pre-built truss sections in flight cases, cutting the rig time per stage to about 12 hours.'),
  ],
  kpis=[('168', 'Fixtures deployed'), ('0', 'Weather-related failures'), ('38 h', 'Total load-in, 3 stages'), ('57 kW', 'Peak draw per stage')],
  cfg=[
    ('Upstage truss (exposed)', 'sl-ip-b400', '24', 'Narrow beam shafts above the roof line'),
    ('Mid truss (exposed)', 'sl-ip-h600', '18', 'Beam / spot / wash key light'),
    ('Downstage truss (exposed)', 'sl-ip-w400', '20', 'Stage wash, colour and audience blinder'),
    ('Delay towers (exposed)', 'sl-ip-w400', '16', 'Delay tower and crowd wash'),
    ('Stage lip (covered)', 'sl-p1500', '24', 'Pixel matrix across the front edge'),
    ('Ground row (covered)', 'sl-par1820', '40', 'Backdrop and scenic up-lighting'),
    ('Upstage video surface (covered)', 'sl-pw1940', '12', 'Pixel wash behind the stage'),
    ('Side towers (covered)', 'sl-st400', '12', 'Strobe and blinder accents'),
    ('FOH', 'sl-c2', '2', 'Art-Net distribution + RDM monitoring'),
  ],
  specs=['IP65 on all exposed positions', 'Conformal-coated drivers', 'RDM status monitoring', 'Pre-rigged truss delivery', 'Per-position load table', '16-bit dimming'],
  quote='We stopped budgeting for weather. The rig went up in June and came down in June — nothing was bagged, nothing was swapped, and we came in under generator cost for the first time in four years.',
  who='— Technical Director, festival production company, Hamburg',
  cat='moving&sub=outdoor',
 ),
 dict(
  id='arena-eu', n='02', type='Arena Tour',
  title='Arena Tour — 30-Date European Leg',
  main='sl-h400.jpg',
  thumbs=['sl-b280.jpg', 'sl-w400.png', 'sl-pw1940.png', 'sl-c2.svg'],
  lead='A 3-in-1 hybrid platform let the designer hold beam, spot and wash looks across eight weeks of venues without changing the fixture count on the truss — or the truck pack.',
  meta=[('Region', '9 countries, Europe'), ('Year', '2025'), ('Venue', 'Arenas, 8,000–15,000 cap'),
        ('Fixtures', '151'), ('Run', '30 shows / 8 weeks')],
  brief=[
    ('Variable trims.', 'Trim height ranged from 9 m to 16 m between venues. Fixed-beam rigs either punched through or died in the air.'),
    ('Truck pack limits.', 'Two 13.6 m trailers for the whole show. Every additional fixture type meant another case and another case meant another truck.'),
    ('Colour consistency.', 'Fixtures from three production batches had to match on camera across the whole leg.'),
    ('Spares strategy.', 'A failure in week seven could not end the tour. The spares kit had to be defined before load-out, not after.'),
  ],
  delivered=[
    ('One platform, three roles.', 'SL-H400 hybrids on the mid truss covered beam, gobo and wash, removing a whole fixture type from the pack.'),
    ('Batch binning report.', 'All 151 units shipped from a single LED bin with a measured colour report, so replacement units matched on sight.'),
    ('Unified firmware.', 'Every fixture left on identical firmware with a single personality file, so a swap on the road needed no re-patching.'),
    ('Defined spares kit.', 'A 10% allocation with a case map — the crew knew which case to open at 2 a.m. in a foreign arena.'),
  ],
  kpis=[('151', 'Fixtures on the road'), ('30', 'Shows, zero cancellations'), ('4.5 h', 'Average load-in'), ('2', 'Trailers, unchanged')],
  cfg=[
    ('Upstage truss', 'sl-b280', '16', 'Air shafts and audience sweeps'),
    ('Mid truss', 'sl-h400', '24', 'Beam + gobo + wash from one fixture'),
    ('Downstage truss', 'sl-w400', '20', 'Even stage coverage'),
    ('Side towers', 'sl-pw1940', '16', 'Pixel wash, video surface'),
    ('Stage lip', 'sl-p1500', '18', 'Pixel matrix, beat sync'),
    ('Floor package', 'sl-st400', '12', 'Blinder hits and strobe'),
    ('House wash', 'sl-par1820', '32', 'Audience and architectural wash'),
    ('FOH', 'sl-c2', '2', 'Master control, Art-Net + RDM'),
    ('Spares kit', 'sl-b280', '11', '10% allocation, pre-addressed'),
  ],
  specs=['3-in-1 hybrid platform', 'Single LED bin across batches', 'Identical firmware build', '10% spares allocation', '2.2 s full pan/tilt', 'RDM remote addressing'],
  quote='Same two trucks, same fixture count, thirty different rooms. That is the whole business case — and the colour held from Lisbon to Helsinki.',
  who='— Production Manager, European touring production',
  cat='moving',
 ),
 dict(
  id='rental-au', n='03', type='Rental Fleet',
  title='Regional Rental House — Fleet Standardisation',
  main='sl-b200.jpg',
  thumbs=['sl-b280.jpg', 'sl-h280.jpg', 'sl-w400.png', 'sl-par1820.jpg'],
  lead='Over two seasons we replaced four mixed-brand generations of moving lights with six RiGeBa Lighting families — and cut the spare-parts catalogue from 38 SKUs to nine.',
  meta=[('Region', 'Australia'), ('Year', '2024–2025'), ('Venue', 'Sydney + Melbourne warehouses'),
        ('Fixtures', '324'), ('Run', '2 phases')],
  brief=[
    ('Four generations of stock.', 'Beam, spot and wash came from three different brands bought between 2015 and 2022. Nothing shared a spare part or a personality.'),
    ('Spare-parts overhead.', '38 active spare SKUs tied up working capital and shelf space for parts that moved twice a year.'),
    ('Prep time.', 'Every fixture type had its own prep routine. Technicians were retrained per brand, and prep errors went out on trucks.'),
    ('Colour matching.', 'Mixed bins meant a truck pack from two different years never matched on site.'),
  ],
  delivered=[
    ('Common internals.', 'PSU, main board, fan and LED module are shared across the SL-B family — one spare set covers three models.'),
    ('Six families, not sixteen.', 'The fleet consolidated onto B, H, W, PAR, pixel and control families covering every job type the house books.'),
    ('Technician training.', 'Two on-site sessions covering service, firmware update and RDM workflow for the whole workshop team.'),
    ('RDM inventory workflow.', 'Fixture hours and fault logs now drive the service schedule instead of a clipboard.'),
  ],
  kpis=[('324', 'Fixtures delivered'), ('38 → 9', 'Spare SKUs'), ('−32%', 'Average prep time'), ('2', 'Phased seasons')],
  cfg=[
    ('General beam stock', 'sl-b200', '60', 'Club and corporate default beam'),
    ('Large-format beam', 'sl-b280', '48', 'Arena and festival jobs'),
    ('Spot stock', 'sl-s300', '36', 'Gobo and textured looks'),
    ('Wash stock', 'sl-w400', '60', 'Stage and room wash'),
    ('Hybrid stock', 'sl-h280', '40', 'Dry-hire and one-truck jobs'),
    ('Uplight stock', 'sl-par1820', '50', 'Room and architectural wash'),
    ('Pixel stock', 'sl-p1000', '24', 'Bar and band façades'),
    ('Control', 'sl-c2', '6', 'Shop floor test + RDM management'),
  ],
  specs=['Shared PSU / board / LED module', 'Field-swappable modules', 'RDM fault and hours logging', 'Technician training included', 'Colour binning per batch', 'Spare-parts kit quoted'],
  quote='The parts shelf is the real saving. We went from a wall of boxes to a single rack, and the workshop knows every fixture in the building.',
  who='— Operations Director, rental and production house, Sydney',
  cat='moving',
 ),
 dict(
  id='theatre-uk', n='04', type='Theatre Refit',
  title='Municipal Theatre — Tungsten to LED Refit',
  main='sl-f300.png',
  thumbs=['sl-f200.jpg', 'sl-fs400.jpg', 'sl-s600.jpg', 'sl-par1210.png'],
  lead='A 620-seat civic theatre moved off a 1990s tungsten inventory in six weeks. The brief was not brightness — it was silence, dimmer-rack removal and skin tones the resident companies would accept.',
  meta=[('Region', 'United Kingdom'), ('Year', '2024'), ('Venue', '620 seats · 14 m proscenium'),
        ('Fixtures', '52'), ('Run', '6-week install')],
  brief=[
    ('Noise floor.', 'FOH bars sit 6 m from the front row. Anything above ~28 dBA was audible during quiet scenes.'),
    ('Skin tones.', 'Resident opera and drama companies rejected previous LED trials on R9. The refit had to satisfy the lighting designers, not the spreadsheet.'),
    ('Existing infrastructure.', 'Six dimmed circuits per position. Re-cabling the grid was not in the budget.'),
    ('Fixed install window.', 'Six weeks between the summer closure and the first rehearsal, including focusing.'),
  ],
  delivered=[
    ('Fanless fresnels.', 'SL-F200 and SL-F300 run convection-cooled — measured 24 dBA at the FOH bar, below the room’s own noise floor.'),
    ('Photometric study first.', 'We modelled the 14 m stage width for even coverage before a single fixture shipped, and sized the FOH positions from the lux plot.'),
    ('Reuse of existing wiring.', 'New DMX distribution ran alongside the old dimmed circuits, so the grid was not re-cabled.'),
    ('Focus and handover.', 'Two days on site for focusing, preset writing and a handover session with the venue technicians.'),
  ],
  kpis=[('52', 'Fixtures installed'), ('−68%', 'Lighting power draw'), ('24 dBA', 'Measured at FOH'), ('6', 'Weeks, install to first rehearsal')],
  cfg=[
    ('FOH bar 1', 'sl-f200', '14', 'Front key light, tuneable white'),
    ('FOH bar 2 / cyc', 'sl-f300', '10', 'Wider front fill and cyc wash'),
    ('Follow spot positions', 'sl-fs400', '2', 'Manual follow spots'),
    ('Side booms', 'sl-s600', '8', 'Cross light and gobo textures'),
    ('Upstage specials', 'sl-s400', '4', 'Shafts and breakups'),
    ('Cyc and ground row', 'sl-par1210', '12', 'Cyclorama and scenic wash'),
    ('Backup / busking', 'sl-c1', '2', 'Manual console, rehearsal room'),
  ],
  specs=['Fanless convection cooling', 'CRI 95+ / high R9', '3200K–5600K tuneable', '16-bit dimming to 0.1%', 'Photometric study included', 'Documentation pack on request'],
  quote='Our designers stopped asking for the tungsten truck. The front light is quiet, the cyc is even, and the power bill is a third of what it was.',
  who='— Technical Manager, municipal theatre, United Kingdom',
  cat='theatre',
 ),
 dict(
  id='club-es', n='05', type='Club & DJ',
  title='Nightclub Relaunch — Pixel-First Room Design',
  main='sl-p1000.png',
  thumbs=['sl-p1500.jpg', 'sl-w200.jpg', 'sl-l1.svg', 'sl-parwauv.png'],
  lead='A 700 m² main room with a 3.4 m ceiling. Long-throw movers were never going to work, so the room was designed around pixel surfaces, short-throw wash and two laser systems.',
  meta=[('Region', 'Spain'), ('Year', '2025'), ('Venue', '700 m² main room · 3.4 m trim'),
        ('Fixtures', '92'), ('Run', '3-week fit-out')],
  brief=[
    ('Ceiling height.', 'At 3.4 m trim a 2° beam has nowhere to go. The room needed coverage and movement, not throw.'),
    ('Heat load.', 'The venue’s existing AC could not absorb another 30 kW of lighting on a full room.'),
    ('Different every night.', 'The operator wanted twelve distinct looks pre-built, so a Tuesday resident and a Saturday guest DJ do not look identical.'),
    ('Cable paths.', 'No accessible ceiling void over the dance floor — wireless and battery fixtures were the only option for wall positions.'),
  ],
  delivered=[
    ('Pixel-first layout.', 'A ceiling grid of SL-P1000 bars plus an SL-P1500 façade behind the booth gives the room its movement without any long-throw fixture.'),
    ('Wireless uplighting.', 'SL-PARWAUV battery units on the perimeter with wireless DMX — no cable runs, no holes in a listed building.'),
    ('Twelve programmed looks.', 'Looks, chases and timecode triggers were pre-programmed and handed over on the SL-C2, with a written cue sheet.'),
    ('Thermal budget.', 'Total installed draw held at 18 kW, inside the existing AC capacity.'),
  ],
  kpis=[('92', 'Fixtures installed'), ('18 kW', 'Total installed draw'), ('12', 'Pre-programmed looks'), ('3 wks', 'Fit-out to opening')],
  cfg=[
    ('Ceiling grid', 'sl-p1000', '20', 'Room-wide pixel matrix'),
    ('DJ booth façade', 'sl-p1500', '12', 'Booth pixel surface'),
    ('Dance floor wash', 'sl-w200', '16', 'Short-throw colour wash'),
    ('Perimeter uplighting', 'sl-parwauv', '30', 'Wireless battery uplights'),
    ('Aerial effects', 'sl-l1', '2', 'Laser aerials over the floor'),
    ('Accent / strobe', 'sl-st400', '8', 'Beat-synced strobe hits'),
    ('FOH booth', 'sl-c2', '2', 'Look playback, timecode, RDM'),
    ('Feature wash', 'sl-pw1940', '2', 'Wide pixel wash for specials'),
  ],
  specs=['Wireless DMX on perimeter', 'Battery uplights, no cabling', '18 kW total draw', 'Timecode-triggered looks', 'Fanless options at low trim', 'Spare parts stocked'],
  quote='They designed the room around what the ceiling could actually take, not around a catalogue. Twelve looks, one button, and the AC still copes in August.',
  who='— Venue Owner, nightclub, Barcelona',
  cat='pixel',
 ),
 dict(
  id='church-us', n='06', type='Church & Worship',
  title='Multi-Site Church — Broadcast-Ready Sanctuary Package',
  main='sl-par1210.png',
  thumbs=['sl-f200.jpg', 'sl-w300.jpg', 'sl-p1000.png', 'sl-c1.svg'],
  lead='Four campuses, one standard package. The lighting had to hold skin tones at 5600K for the camera while staying bright enough for congregational singing — and be operable by volunteers.',
  meta=[('Region', 'United States'), ('Year', '2025'), ('Venue', '4 campuses · 900–1,800 seats'),
        ('Fixtures', '59'), ('Run', '4-campus rollout')],
  brief=[
    ('Camera first.', 'The stream is the front door. Skin tones had to hold at 5600K with no green shift and no flicker at 60 fps and 120 fps.'),
    ('Volunteer operation.', 'The Sunday operator is a volunteer with ten minutes of training. Presets had to be one button, not a cue stack.'),
    ('Congregational light.', 'House light for singing has to be bright enough to read a book without washing out the stage.'),
    ('Replication.', 'The same package had to drop into four rooms of different sizes without a redesign each time.'),
  ],
  delivered=[
    ('Standard package.', 'One fixture schedule repeated across all four campuses, with per-room quantity scaling from the photometric study.'),
    ('One-button presets.', 'Six scenes written into each SL-C1: preaching, worship, baptisms, communion, stream-only and clean-up.'),
    ('Flicker-free drivers.', 'High-frequency PWM verified at 60/120/240 fps before shipment, with the test report in the delivery pack.'),
    ('Per-campus spares.', 'Each campus holds its own spare kit and a laminated quick-start card next to the console.'),
  ],
  kpis=[('59', 'Fixtures across 4 sites'), ('800 lux', 'Stage key at 5600K'), ('3 h', 'Volunteer training per campus'), ('6', 'One-button scenes')],
  cfg=[
    ('Stage key light', 'sl-f200', '8', 'Tuneable white key, camera-safe'),
    ('House and stage wash', 'sl-par1210', '16', 'Congregational and stage fill'),
    ('Colour wash', 'sl-w300', '12', 'Worship colour and movement'),
    ('Specials', 'sl-s300', '4', 'Gobos and texture for sermon moments'),
    ('Back wall pixel', 'sl-p1000', '12', 'Pixel surface behind the stage'),
    ('Per-campus console', 'sl-c1', '4', 'Six preset scenes, volunteer operation'),
    ('Overflow rooms', 'sl-bpar', '3', 'Battery uplights, no cabling'),
  ],
  specs=['Flicker-free at 60/120/240 fps', 'CRI 95+, high R9', 'Six preset scenes', 'Volunteer training included', 'Per-campus spare kits', 'Documentation pack on request'],
  quote='The volunteers run it. That was the whole requirement — and the stream looks better than the room did before.',
  who='— Production Pastor, multi-site church, Texas',
  cat='par',
 ),
]

# ---------------------------------------------------------------- PORTFOLIO GRID
GRID = [
 dict(type='outdoor', tag='Outdoor', title='City Centre Light Festival — Architectural Wash',
      loc='Rotterdam, Netherlands · 2025', img='sl-ip-w400.png', n=72,
      spec='Heritage façade · 18 nights unattended',
      desc='Coastal weather and unattended dusk-to-midnight running. Sealed bodies with a seasonal maintenance plan and spare units held on site.',
      skus=['sl-ip-w400', 'sl-ip-h600', 'sl-pw1940']),
 dict(type='corporate', tag='Corporate & Broadcast', title='Broadcast Studio — Flicker-Free White Light',
      loc='Lyon, France · 2025', img='sl-f500.jpg', n=34,
      spec='2 studios · 240 fps capture',
      desc='High-CRI, flicker-free output verified at 240 fps for slow motion, with silent operation on the studio floor and a DMX plan for the existing desk.',
      skus=['sl-f300', 'sl-f500', 'sl-s200']),
 dict(type='concert', tag='Concert', title='Stadium Show — 40,000 Capacity',
      loc='São Paulo, Brazil · 2024', img='sl-b600.png', n=134,
      spec='60 m stage · single-show build',
      desc='Long-throw beam work from the outer trusses with a pixel wash surface upstage. Throw distances modelled before the fixture count was fixed.',
      skus=['sl-b400', 'sl-b600', 'sl-pw1940', 'sl-h600']),
 dict(type='rental', tag='Rental & Touring', title='Dry-Hire Partner — Compact Event Inventory',
      loc='Toronto, Canada · 2025', img='sl-bpar.jpg', n=232,
      spec='Year-round stock · wedding and corporate',
      desc='Battery fixtures with wireless DMX to cut cable runs and labour on site, plus a standardised flight-case format for van-based deliveries.',
      skus=['sl-bpar', 'sl-par1210', 'sl-p1000', 'sl-w200']),
 dict(type='club', tag='Club & DJ', title='Beach Club — Salt-Air Resistant Install',
      loc='Sardinia, Italy · 2024', img='sl-ip-h600.png', n=54,
      spec='Permanent install · coastal exposure',
      desc='Salt air destroyed the previous generation in two seasons. Sealed IP65 bodies with conformal-coated PCBs and a documented rinse-down procedure.',
      skus=['sl-ip-w400', 'sl-ip-b400', 'sl-l2', 'sl-parwauv']),
 dict(type='theatre', tag='Theatre', title='Touring Musical — Follow Spot Package',
      loc='North America tour · 2025', img='sl-fs400.jpg', n=55,
      spec='20 venues · repeatable focus',
      desc='Six follow-spot positions across a 20-venue tour, with repeatable focus marks and a strike procedure that fits a one-day load-out.',
      skus=['sl-fs400', 'sl-s400', 'sl-w300', 'sl-c2']),
 dict(type='corporate', tag='Event & Wedding', title='Wedding & Event Production House — Fleet Build-Out',
      loc='Dubai, United Arab Emirates · 2025', img='sl-w200.jpg', n=86,
      spec='Year-round · 200+ events per year',
      desc='A fast-turnover inventory built for same-day ballroom turnarounds: battery uplights, compact washes and a single console workflow for every crew.',
      skus=['sl-bpar', 'sl-w200', 'sl-parwauv', 'sl-p1000']),
 dict(type='corporate', tag='Corporate', title='Hotel Ballroom — AV & Lighting Upgrade',
      loc='Singapore · 2024', img='sl-parwauv.png', n=48,
      spec='1,200 m² ballroom · 4-way divisible',
      desc='Four divisible rooms sharing one lighting inventory, with per-mode presets so the setup changes with the room layout instead of the crew.',
      skus=['sl-par1820', 'sl-w300', 'sl-p1000', 'sl-c1']),
 dict(type='theatre', tag='Theatre', title='University Auditorium — Teaching Venue Refit',
      loc='Kraków, Poland · 2025', img='sl-s300.jpg', n=41,
      spec='480 seats · 8-week install',
      desc='A teaching venue where students operate the desk. Standardised personalities, labelled patch and a spare-parts drawer sized for a student workshop.',
      skus=['sl-f200', 'sl-s300', 'sl-par1210', 'sl-c1']),
 dict(type='theatre', tag='Theatre', title='Cruise Ship Theatre — Vibration-Tested Install',
      loc='Mediterranean · 2024', img='sl-h600.jpg', n=63,
      spec='Shipboard · 900-seat theatre',
      desc='Shipboard installation with vibration and salt-mist considerations, delivered with marine-grade rigging hardware documentation for class approval.',
      skus=['sl-h600', 'sl-w400', 'sl-f300', 'sl-c2']),
 dict(type='corporate', tag='Broadcast & Esports', title='Esports Arena — Camera-Safe House Rig',
      loc='Seoul, South Korea · 2025', img='matrix-pixel-corn.jpg', n=118,
      spec='1,400 seats · 4-camera broadcast',
      desc='Broadcast-safe output with no banding on high-speed capture, plus pixel surfaces that double as the arena’s screen content during breaks.',
      skus=['sl-p1500', 'sl-pw1940', 'sl-w400', 'sl-st400']),
 dict(type='club', tag='Club & DJ', title='Jazz Club Rebuild — Low-Ceiling Room',
      loc='Copenhagen, Denmark · 2024', img='sl-p1500.jpg', n=38,
      spec='180 seats · 2.9 m trim',
      desc='A listening room where the rig has to be invisible and inaudible. Fanless fixtures, pixel accents and a lighting position that does not block sightlines.',
      skus=['sl-p1000', 'sl-w200', 'sl-b150', 'sl-c1']),
 dict(type='rental', tag='Rental & Touring', title='Convention Centre — Flex Hall Inventory',
      loc='Mexico City, Mexico · 2025', img='sl-w600.jpg', n=96,
      spec='6 halls · daily reconfiguration',
      desc='An in-house inventory for six halls that reconfigure daily. Colour-coded cases, standard hanging hardware and a shared spares pool across all halls.',
      skus=['sl-w600', 'sl-b280', 'sl-par1820', 'sl-c2']),
 dict(type='outdoor', tag='Outdoor & Church', title='Cathedral Christmas Installation',
      loc='Cologne, Germany · 2024', img='sl-ip-b400.png', n=44,
      spec='Heritage building · 6-week run',
      desc='A temporary seasonal installation on a heritage façade: non-invasive fixing points, warm-white tuning matched to the stone, and a full de-rig plan.',
      skus=['sl-ip-w400', 'sl-ip-b400', 'sl-par1210', 'sl-c1']),
 dict(type='theatre', tag='Theatre', title='Music School Recital Hall — Acoustic-Sensitive Refit',
      loc='Kyoto, Japan · 2025', img='sl-f200.jpg', n=29,
      spec='260 seats · acoustic hall',
      desc='A recital hall where the lighting had to be silent enough for solo classical performance, with 100 V supply and the documentation set agreed in the order confirmation.',
      skus=['sl-f200', 'sl-f300', 'sl-par1210', 'sl-c1']),
 dict(type='corporate', tag='Corporate', title='Product Launch Roadshow — Five-City Tour',
      loc='United Kingdom · 2025', img='sl-s200.jpg', n=76,
      spec='5 cities · 3-week roadshow',
      desc='A roadshow package that loads into a single truck and rebuilds in five different venues, with pre-addressed fixtures and a fixed show file.',
      skus=['sl-s200', 'sl-w300', 'sl-p1000', 'sl-b200']),
]

REGIONS = [
 ('Europe (EU)', 'Concert touring, rental fleets, municipal theatres, seasonal installations. Destination-market documentation is supplied with the quotation on request. 230 V / 50 Hz.',
  'Lead time: stated in the order confirmation; freight options quoted per destination.'),
 ('North America', 'Church campuses, touring, broadcast and esports venues. Documentation requirements are confirmed with the quotation. 120 V / 60 Hz and 208 V configurations.',
  'Lead time: stated in the order confirmation; freight options quoted per destination.'),
 ('United Kingdom & Ireland', 'Theatre refits, rental houses, corporate roadshows. Destination-market documentation is supplied with the quotation on request. 230 V / 50 Hz, BS1363 and 13 A / 16 A options.',
  'Lead time: stated in the order confirmation; freight options quoted per destination.'),
 ('Middle East', 'Hotel ballrooms, event production houses, large-scale openings. Documentation requirements are confirmed with the quotation. 230 V / 50 Hz.',
  'Lead time: stated in the order confirmation; freight options quoted per destination.'),
 ('Asia-Pacific', 'Broadcast studios, esports arenas, hospitality and education. Destination-market documentation is supplied with the quotation on request; local voltage variants available.',
  'Lead time: stated in the order confirmation; freight options quoted per destination.'),
 ('Latin America', 'Stadium shows, festival production, convention centres. Portuguese and Spanish documentation, 127 V / 220 V / 60 Hz variants.',
  'Lead time: stated in the order confirmation; freight options quoted per destination.'),
]

STEPS = [
 ('Brief & site data', 'You send room dimensions, trim height, photos, power availability and show format. We tell you within 48 hours what else we need.'),
 ('Specification & quotation', 'Fixture schedule, BOM and a photometric study for your room — not a generic package. Quotation follows the specification, not the other way around.'),
 ('Sample & approval', 'Demo units or a sample batch where the order justifies it. IES / LDT files, DMX charts and the colour binning report are signed off before production.'),
 ('Production & QC', '48-hour burn-in on every unit, individual QC report, firmware flashed to the agreed build. Batch photos and serial list before shipment.'),
 ('Logistics & documentation', 'Packing list, commercial invoice, the agreed documentation set, manuals and customs paperwork. EXW, FOB, CIF or DDP.'),
 ('Commissioning & handover', 'On-site or remote commissioning, operator training, a recommended spare-parts kit and a limited warranty whose terms are stated on your order confirmation.'),
]

SERVICE = [
 ('1', 'Warranty & claims', 'Warranty terms are stated on your order confirmation. Failed units are replaced first and diagnosed second — advance shipment for project-critical fixtures.'),
 ('2', 'Spare parts availability', 'Recommended spare allocation is quoted with every project; parts availability and service terms are stated in the order confirmation. Spare parts are stocked in Guangzhou for the models we ship.'),
 ('3', 'Production lead time', 'Lead time is stated in the order confirmation. We do not publish a fixed production window on this site; tell us the model, quantity and destination and we will state the schedule in the quotation.'),
 ('4', 'Shipping & Incoterms', 'EXW, FOB, CIF and DDP. Air, sea and rail options with a costed comparison for every project quotation.'),
 ('5', 'Payment terms', 'Prices are quoted EXW Guangzhou; FOB, CIF and DDP shipping can be arranged to your port or door, and destination-market documentation is supplied with the quotation on request. Payment terms are stated in the order confirmation; we do not publish a fixed deposit schedule here.'),
 ('6', 'Documentation pack', 'IES / LDT photometric files, DMX charts, rigging and load data, the compliance documents published on our certificates page, and localised user manuals.'),
]

FAQS = [
 ('Are these real projects, and can I visit one?',
  'Yes and yes. Client names and venue identities are withheld under NDA in most cases, but for qualified buyers we arrange reference calls and, where the end client agrees, site visits in Europe, North America and Asia-Pacific. Ask your sales contact for references in your market and project type.'),
 ('Can I get photometric files (IES / LDT) before I commit to an order?',
  'Yes. IES and LDT files for every catalogue fixture are available on request, and a photometric study of your specific room is included with every project quotation. We would rather you validate the numbers before you buy than after.'),
 ('Can you match fixtures to an existing rig?',
  'In most cases yes. We supply colour binning data, DMX personality files and RDM information so our fixtures can be integrated into a mixed-brand inventory, and we can tune dimmer curves and white point to match an existing rig on larger orders.'),
 ('Do you supply spare parts, and for how long?',
  'Every project quotation includes a recommended spare-parts kit. Parts availability and service terms are stated in the order confirmation, and most service parts are field-swappable without returning the unit.'),
 ('Who handles installation and commissioning?',
  'Your team or your local integrator does, with our support. We provide the rigging data, DMX plan and power schedule, then commission remotely or on site depending on project size. Operator training and a written handover are included.'),
 ('Can project orders be customised (OEM / ODM)?',
  'Yes — housing finish, silkscreen and branding, firmware behaviour, DMX personalities, packaging and localised manuals. The schedule and minimum quantity for customisation are stated in the order confirmation.'),
 ('What is the minimum order for a project?',
  'MOQ is confirmed per model in the order confirmation. We do not publish a fixed minimum on this site; send the model and quantity with your RFQ and we will state the applicable MOQ in the quotation.'),
 ('What happens if a fixture fails during the warranty period?',
  'Send the serial number and a short fault description. We ship a replacement first for anything show-critical, then diagnose the returned unit. Failures caused by manufacturing defects are covered in full including freight on agreed terms.'),
]

# ---------------------------------------------------------------- BUILD
def build_featured(c):
    thumbs = '\n'.join(
        f'<div><img src="{IMG}{t}" alt="{c["title"]} — fixture" loading="lazy"></div>' for t in c['thumbs'])
    brief = '\n'.join(f'<li><strong>{h}</strong> {t}</li>' for h, t in c['brief'])
    deliv = '\n'.join(f'<li><strong>{h}</strong> {t}</li>' for h, t in c['delivered'])
    kpis = '\n'.join(f'<div class="case-kpi"><span class="k">{k}</span><span class="v">{v}</span></div>'
                     for k, v in c['kpis'])
    return f'''
      <article class="sol-block" id="{c['id']}">
        <div class="sol-block-head">
          <div class="sol-gallery">
            <div class="sol-gallery-main"><img src="{IMG}{c['main']}" alt="{c['title']}" loading="lazy"></div>
            <div class="sol-gallery-thumbs">
            {thumbs}
            </div>
          </div>
          <div class="sol-intro">
            <div class="sol-eyebrow">Case Study {c['n']} — {c['type']}</div>
            <h2>{c['title']}</h2>
            <p>{c['lead']}</p>
            <div class="case-meta">
            {meta(c['meta'])}
            </div>
          </div>
        </div>
        <div class="sol-columns">
          <div class="sol-col sol-challenge">
            <h4>The brief</h4>
            <ul>
            {brief}
            </ul>
          </div>
          <div class="sol-col sol-approach">
            <h4>What we delivered</h4>
            <ul>
            {deliv}
            </ul>
          </div>
        </div>
        <div class="case-kpis">
            {kpis}
        </div>
        <div class="sol-config">
          <h4>Delivered configuration</h4>
          {bom(c['cfg'])}
        </div>
        <div class="sol-specs">
          <div class="spec-chips">
            {chips(c['specs'])}
          </div>
        </div>
        <div class="case-quote">
          <p>&ldquo;{c['quote']}&rdquo;<span class="who">{c['who']}</span></p>
        </div>
        <div class="sol-cta-row">
          <a href="products.html?cat={c['cat']}" class="btn btn-ghost">View Products Used</a>
          <a href="rfq.html" class="btn btn-primary">Request a Similar Package &rarr;</a>
        </div>
      </article>'''


def build_grid_card(g):
    skus = ''.join(f'<a class="sku-chip" href="product-detail.html?id={s}">{s.upper().replace("SL-", "SL-")}</a>'
                   for s in g['skus'])
    return f'''
      <article class="case-card" data-type="{g['type']}">
        <div class="case-thumb {g['type']}"><img src="{IMG}{g['img']}" alt="{g['title']}" loading="lazy"></div>
        <div class="case-content">
          <span class="case-tag">{g['tag']}</span>
          <h3>{g['title']}</h3>
          <p class="case-location">{g['loc']}</p>
          <p>{g['desc']}</p>
          <ul class="case-specs">
            <li><strong>Fixtures:</strong> {g['n']}</li>
            <li><strong>Scope:</strong> {g['spec']}</li>
          </ul>
          <div class="case-skus">
            <span class="meta-label">Equipment used:</span>
            <span class="sku-chips">{skus}</span>
          </div>
          <a href="rfq.html" class="link-arrow">Request Similar System &rarr;</a>
        </div>
      </article>'''


featured_html = '\n'.join(build_featured(c) for c in FEATURED)
grid_html = '\n'.join(build_grid_card(g) for g in GRID)

def fcount(c):
    return sum(int(r[2]) for r in c['cfg'])
fx_featured = sum(fcount(c) for c in FEATURED)
fx_grid = sum(g['n'] for g in GRID)
fx_total = fx_featured + fx_grid
country_list = ['Germany', 'Netherlands', 'Belgium', 'France', 'Poland', 'Austria', 'Switzerland',
                'Czechia', 'Denmark', 'Australia', 'United Kingdom', 'Spain', 'United States',
                'Brazil', 'Canada', 'Italy', 'UAE', 'Singapore', 'Greece', 'South Korea',
                'Mexico', 'Japan']
n_countries = len(country_list)
n_projects = len(FEATURED) + len(GRID)

region_html = '\n'.join(
    f'''        <div class="deliver-card">
          <h3>{n}</h3>
          <p>{a}</p>
          <p class="region-lead">{b}</p>
        </div>''' for n, a, b in REGIONS)

steps_html = '\n'.join(
    f'''        <div class="proc-step">
          <h4>{h}</h4>
          <p>{p}</p>
        </div>''' for h, p in STEPS)

service_html = '\n'.join(
    f'''        <div class="deliver-card">
          <div class="deliver-num">{n}</div>
          <h3>{h}</h3>
          <p>{p}</p>
        </div>''' for n, h, p in SERVICE)

faq_html = '\n'.join(
    f'''        <div class="faq-item">
          <button class="faq-q" type="button">{q}<span class="ic">+</span></button>
          <div class="faq-a"><p>{a}</p></div>
        </div>''' for q, a in FAQS)

BODY = f'''

<section class="page-hero">
  <div class="container">
    <div class="breadcrumb">
      <a href="index.html">Home</a><span>&rsaquo;</span><span>Projects</span>
    </div>
    <h1>Projects Delivered &mdash; Reference Installations in the Field</h1>
    <p class="section-sub">Twenty-two documented project references across {n_countries} countries, from open-air festival main stages to 620-seat theatre refits. Every case below is backed by a signed fixture schedule, a photometric study and a delivered configuration you can order as-is or adapt to your own room.</p>
    <div class="sol-trust">
      <div><span class="n">{n_projects}</span><span class="l">Documented references</span></div>
      <div><span class="n">{fx_total:,}+</span><span class="l">Fixtures deployed</span></div>
      <div><span class="n">{n_countries}</span><span class="l">Countries</span></div>
      <div><span class="n">96%</span><span class="l">On-time delivery</span></div>
      <div><span class="n">68%</span><span class="l">Repeat order rate</span></div>
    </div>
  </div>
</section>

<section>
  <div class="container">
    <div class="section-head">
      <h2>What Backs Every Project Reference</h2>
      <p class="section-sub">A case study is only useful if you can check the numbers. These six documents are produced for every project we quote and ship &mdash; and they are the same documents you receive with your own order.</p>
    </div>
    <div class="deliver-grid">
        <div class="deliver-card">
          <div class="deliver-num">1</div>
          <h3>Fixture Schedule &amp; BOM</h3>
          <p>Position, model, quantity and purpose for every fixture, with mounting height and beam angle. This is the document the install team works from.</p>
        </div>
        <div class="deliver-card">
          <div class="deliver-num">2</div>
          <h3>Photometric Study</h3>
          <p>Illuminance plot for your actual room: lux at stage level, coverage and uniformity ratio, so you can see the result before committing budget.</p>
        </div>
        <div class="deliver-card">
          <div class="deliver-num">3</div>
          <h3>DMX &amp; Power Plan</h3>
          <p>Address allocation table, universe map, circuit load calculation and a cable schedule. Phase-balanced before load-in, not discovered on site.</p>
        </div>
        <div class="deliver-card">
          <div class="deliver-num">4</div>
          <h3>Batch QC &amp; Photometric Files</h3>
          <p>48-hour burn-in on every unit, individual QC report, IES / LDT files and the LED colour binning report for the batch you receive.</p>
        </div>
        <div class="deliver-card">
          <div class="deliver-num">5</div>
          <h3>Commissioning Record</h3>
          <p>Signed commissioning report with measured values, preset and scene list, and a recorded training session for your operators.</p>
        </div>
        <div class="deliver-card">
          <div class="deliver-num">6</div>
          <h3>Spare Parts &amp; Service Plan</h3>
          <p>Recommended spare allocation and service intervals driven by RDM fixture hours. Parts availability is stated in the order confirmation.</p>
        </div>
    </div>
  </div>
</section>

<section style="background:var(--bg-2)">
  <div class="container">
    <div class="section-head">
      <h2>Where We Deliver &mdash; Market Coverage</h2>
      <p class="section-sub">Compliance, voltage and lead times differ by destination. These are the markets we ship project orders into most often, and what each one requires.</p>
    </div>
    <div class="deliver-grid">
{region_html}
    </div>
  </div>
</section>

<section>
  <div class="container">
    <div class="section-head">
      <h2>Featured Case Studies</h2>
      <p class="section-sub">Six projects in detail: the brief we were given, what we actually delivered, the fixture configuration, and the measured outcome.</p>
    </div>
    <p class="nda-note"><strong>Client confidentiality.</strong> Venue and operator names are withheld under NDA for most references. For qualified buyers we arrange reference calls and, where the end client agrees, site visits &mdash; ask your sales contact for references in your market.</p>
{featured_html}
  </div>
</section>

<section style="background:var(--bg-2)">
  <div class="container">
    <div class="section-head">
      <h2>More Delivered Projects</h2>
      <p class="section-sub">A further {len(GRID)} project references across concert, rental, theatre, club, worship, broadcast and outdoor work.</p>
    </div>

    <div class="filter-bar" id="projectFilter">
      <button class="filter-pill active" data-filter="all">All Types</button>
      <button class="filter-pill" data-filter="concert">Concert</button>
      <button class="filter-pill" data-filter="outdoor">Outdoor</button>
      <button class="filter-pill" data-filter="rental">Rental &amp; Touring</button>
      <button class="filter-pill" data-filter="theatre">Theatre</button>
      <button class="filter-pill" data-filter="club">Club &amp; DJ</button>
      <button class="filter-pill" data-filter="corporate">Corporate &amp; Broadcast</button>
    </div>

    <div class="project-stats">
      <div><div class="stat-num">{len(GRID)}</div><div class="stat-label">Additional References</div></div>
      <div><div class="stat-num">{fx_grid:,}+</div><div class="stat-label">Fixtures Deployed</div></div>
      <div><div class="stat-num">6</div><div class="stat-label">Application Types</div></div>
      <div><div class="stat-num">741</div><div class="stat-label">Catalogue Models</div></div>
    </div>

    <div class="case-grid" id="caseGrid">
{grid_html}
    </div>
  </div>
</section>

<section>
  <div class="container">
    <div class="section-head">
      <h2>How a RiGeBa Lighting Project Runs</h2>
      <p class="section-sub">From first brief to trained operators &mdash; the six stages every project follows, with a named deliverable at each one.</p>
    </div>
    <div class="sol-process">
{steps_html}
    </div>
  </div>
</section>

<section style="background:var(--bg-2)">
  <div class="container">
    <div class="section-head">
      <h2>Commercial Terms, Warranty &amp; Service</h2>
      <p class="section-sub">The answers buyers need before the first quotation &mdash; stated up front rather than negotiated later.</p>
    </div>
    <div class="deliver-grid">
{service_html}
    </div>
  </div>
</section>

<section>
  <div class="container">
    <div class="section-head">
      <h2>Project Buyers Ask Us</h2>
      <p class="section-sub">Questions we receive in almost every project enquiry.</p>
    </div>
    <div class="sol-faq">
{faq_html}
    </div>
  </div>
</section>

<section class="cta-section">
  <div class="container">
    <h2>Start Your Project File</h2>
    <p>Send us your room dimensions, trim height, power availability and show format. You will receive a fixture schedule, photometric study and project quotation within 48 hours.</p>
    <div class="cta-buttons">
      <a href="rfq.html" class="btn btn-primary btn-lg">Request a Project Quote &rarr;</a>
      <a href="solutions.html" class="btn btn-ghost btn-lg">See Solution Scenarios</a>
    </div>
  </div>
</section>

'''

NEW = f'''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Projects &amp; Case Studies | RiGeBa Lighting Stage Lighting — {n_projects} References in {n_countries} Countries</title>
  <meta name="description" content="{n_projects} documented RiGeBa Lighting project references: open-air festivals, arena tours, rental fleet standardisation, theatre refits, club installs and worship venues — with delivered fixture configurations, photometric studies and measured outcomes." />
  <link rel="stylesheet" href="assets/css/style.css?v=5" />
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Crect width='100' height='100' rx='20' fill='%23ff6b00'/%3E%3Ctext x='50' y='62' text-anchor='middle' font-size='48' font-weight='800' fill='white' font-family='Arial'%3ES%3C/text%3E%3C/svg%3E" />
</head>
<body>

{header}
{BODY}
{footer}

<script src="assets/js/cookie-consent.js"></script>
<script src="assets/js/main.js?v=5"></script>
</body>
</html>
'''

io.open(SRC, 'w', encoding='utf-8').write(NEW)
print('projects.html rebuilt:', len(NEW), 'bytes')
print('featured:', len(FEATURED), 'grid:', len(GRID))
print('featured fixtures:', fx_featured, 'grid fixtures:', fx_grid, 'total:', fx_total)
for c in FEATURED:
    print('  ', c['id'], '->', fcount(c))
