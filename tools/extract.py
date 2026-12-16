#!/usr/bin/env python3
"""Extract Nimble rules content from the source PDFs into content/*.json.

Usage:  python3 -I tools/extract.py            (from the project root)

Reads:
  source/NimbleCoreRules3.3.pdf   core rules (spreads: 2 book pages per PDF page)
  source/NimbleGMG3.0.pdf         GM's guide (GM-only content)
  source/classes/*.pdf            hero class PDFs (optional; text indexed for search)
Writes:
  content/rules.json      searchable book pages  [{id, book, page, title, text, gm}]
  content/spells.json     spells                 [{id, school, name, tier, aoe, actions, text, upcast, highLevels}]
  content/glossary.json   keyword definitions     {term: text}
  content/monsters.json   bestiary               [{id, name, level, size, hp, armor, speed, fly, ..., abilities}]
"""
import json, os, re, sys, glob, subprocess
import pdfplumber

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'source')
OUT = os.path.join(ROOT, 'content')
CORE = os.path.join(SRC, 'NimbleCoreRules3.3.pdf')
GMG = os.path.join(SRC, 'NimbleGMG3.0.pdf')


def font(w):
    f = w['fontname']
    return f.split('+', 1)[1] if '+' in f else f


def clean(s):
    s = s.replace('\t', ' ').replace('­', '').replace('�', '')
    s = re.sub(r'[\x00-\x08\x0b-\x1f\x7f]', '', s)
    s = re.sub(r'[  ]+', ' ', s)
    return s.strip()


def book_pages(pdf_path):
    """Yield (book_page_number, pdfplumber page, x_offset) for every book page."""
    pdf = pdfplumber.open(pdf_path)
    for i, p in enumerate(pdf.pages):
        if p.width < 500:
            # single page: cover (page 1) or back page
            yield (1 if i == 0 else 2 * i, p, 0, i)
        else:
            yield (2 * i, p, 0, i)
            yield (2 * i + 1, p, p.width / 2, i)


def words_in(p, x0, x1, y0=0, y1=10000):
    ws = p.extract_words(extra_attrs=['fontname', 'size'], keep_blank_chars=False, x_tolerance=1.5)
    return [w for w in ws if x0 <= w['x0'] < x1 and y0 <= w['top'] < y1]


def to_lines(ws, tol=3.5):
    ws = sorted(ws, key=lambda w: (w['top'], w['x0']))
    lines = []
    for w in ws:
        if lines and abs(lines[-1]['top'] - w['top']) <= tol:
            lines[-1]['words'].append(w)
        else:
            lines.append({'top': w['top'], 'words': [w]})
    for l in lines:
        l['words'].sort(key=lambda w: w['x0'])
        l['text'] = clean(' '.join(w['text'] for w in l['words']))
        l['font'] = font(l['words'][0])
        l['size'] = round(l['words'][0]['size'], 1)
    return lines


def pdftotext_page(pdf_path, pdf_index, x, w=420):
    r = subprocess.run(['pdftotext', '-f', str(pdf_index + 1), '-l', str(pdf_index + 1),
                        '-x', str(int(x)), '-y', '0', '-W', str(w), '-H', '600', pdf_path, '-'],
                       capture_output=True, text=True)
    return r.stdout


# ----------------------------------------------------------------------------- rules pages

CORE_TOC = [
    (4, 'Start Here'), (5, 'The Golden Rule'), (6, 'Stats'), (7, 'Skills'), (8, 'Skill Checks & Saves'),
    (9, 'Advantage, Disadvantage, Hit Points & Dying'), (10, 'Movement, Size, Grappling & Knockback'),
    (11, 'Conditions'), (12, 'Combat'), (13, 'Starting Combat & Turn Order'), (14, 'Heroic Actions'),
    (15, 'Heroic Reactions & Monsters'), (16, 'Resting & Downtime'), (17, 'Field Rests, Safe Rests & Lodging'),
    (18, 'Character Creation'), (19, 'Making a Hero'), (20, 'The Character Sheet'), (21, 'Leveling Up'),
    (22, 'Ancestry & Background'), (23, 'Common Ancestries'), (24, 'Uncommon Ancestries'),
    (25, 'Uncommon Ancestries (cont.)'), (26, 'Exotic Ancestries'), (27, 'Exotic Ancestries (cont.)'),
    (28, 'Backgrounds'), (29, 'Backgrounds (cont.)'), (30, 'Adventuring Motivation'), (31, 'Adventuring Motivation (cont.)'),
    (32, 'Equipment'), (33, 'Armor & Defense'), (34, 'Armor & Shields'), (35, 'Melee & Ranged Weapons'),
    (36, 'Key Equipment'), (37, 'Misc Adventuring Equipment'), (38, 'Misc Adventuring Equipment (cont.)'),
    (39, 'Magical Items'), (40, 'Magical Items (cont.)'), (41, 'Magical Items (cont.)'),
    (42, 'Spell Scrolls & Wands'), (43, 'Spell Scrolls & Wands (cont.)'), (44, 'Magic'), (45, 'Magic: Schools'),
    (46, 'Fire Spells'), (47, 'Ice Spells'), (48, 'Lightning Spells'), (49, 'Wind Spells'),
    (50, 'Radiant Spells'), (51, 'Necrotic Spells'), (52, 'Utility Spells'), (53, 'Utility Spells (cont.)'),
    (54, 'Optional Variant Rules'), (55, 'FAQ & Measuring AoEs'), (56, 'Glossary'), (57, 'Glossary (cont.)'),
]


def page_title(p, x0):
    ws = words_in(p, x0, x0 + 420, 0, 590)
    big = [w for w in ws if w['size'] >= 14 and 'Beaufort' in font(w)]
    if not big:
        return None
    big.sort(key=lambda w: (-round(w['size']), w['top'], w['x0']))
    top = big[0]
    same = [w for w in big if abs(w['top'] - top['top']) < 4 and abs(w['size'] - top['size']) < 1]
    same.sort(key=lambda w: w['x0'])
    t = clean(' '.join(w['text'] for w in same))
    return t if len(t) > 2 else None


def extract_rules():
    out = []
    toc = dict(CORE_TOC)
    for num, p, x0, idx in book_pages(CORE):
        if num < 4:
            continue
        text = pdftotext_page(CORE, idx, x0)
        text = re.sub(r'ARTIST: [A-Z .]+\n?', '', text)
        text = re.sub(r'\n{3,}', '\n\n', text).strip()
        if len(text) < 40:
            continue
        out.append({'id': f'core-{num}', 'book': 'Core Rules', 'page': num,
                    'title': toc.get(num) or page_title(p, x0) or f'Page {num}', 'text': text, 'gm': False})
    for num, p, x0, idx in book_pages(GMG):
        if num < 4:
            continue
        text = pdftotext_page(GMG, idx, x0)
        text = re.sub(r'ARTIST: [A-Z .]+\n?', '', text)
        text = re.sub(r'\n{3,}', '\n\n', text).strip()
        if len(text) < 40:
            continue
        out.append({'id': f'gmg-{num}', 'book': "GM's Guide", 'page': num,
                    'title': page_title(p, x0) or f'Page {num}', 'text': text, 'gm': True})
    for path in sorted(glob.glob(os.path.join(SRC, 'classes', '*.pdf'))):
        cname = os.path.splitext(os.path.basename(path))[0]
        for num, p, x0, idx in book_pages(path):
            w = 420 if p.width > 500 else int(p.width)
            text = pdftotext_page(path, idx, x0, w)
            text = re.sub(r'\n{3,}', '\n\n', text).strip()
            if len(text) < 40:
                continue
            out.append({'id': f'class-{cname}-{num}', 'book': f'Class: {cname}', 'page': num,
                        'title': page_title(p, x0) or cname, 'text': text, 'gm': False})
    return out


# ----------------------------------------------------------------------------- spells

SCHOOL_PAGES = range(46, 54)


def extract_spells():
    spells, notes = [], {}
    for num, p, x0, idx in book_pages(CORE):
        if num not in SCHOOL_PAGES:
            continue
        title = page_title(p, x0) or ''
        school = title.replace(' Spells', '').strip() or 'Utility'
        if 'Utility' in title or num == 53:
            school = 'Utility'
        mid = x0 + 210
        for cx0, cx1 in ((x0, mid - 6), (mid - 6, x0 + 420)):
            lines = to_lines(words_in(p, cx0, cx1, 60, 575))
            pending = None
            cur = None
            note = None
            for l in lines:
                t, f, s = l['text'], l['font'], l['size']
                if re.match(r'^(CANTRIP|TIER \d)', t) and s <= 8:
                    pending = t
                    note = None
                    continue
                if 'BeaufortProHeavy-Italic' in f and s >= 11 and s < 14:
                    name_ws = [w for w in l['words'] if 'BeaufortProHeavy-Italic' in font(w)]
                    act_ws = [w for w in l['words'] if 'BeaufortProHeavy-Italic' not in font(w)]
                    name = clean(' '.join(w['text'] for w in name_ws))
                    acts = clean(' '.join(w['text'] for w in act_ws))
                    tier, aoe = 0, False
                    if pending:
                        m = re.match(r'TIER (\d)', pending)
                        tier = int(m.group(1)) if m else 0
                        aoe = 'AOE' in pending
                    cur = {'school': school, 'name': name, 'tier': tier, 'aoe': aoe,
                           'actions': acts, 'text': '', 'upcast': '', 'highLevels': '', 'page': num}
                    spells.append(cur)
                    pending = None
                    note = None
                    continue
                if cur is None:
                    continue
                if s <= 8.6 and 'Italic' in f and re.match(r'^[A-Z][\w’\' &/-]+\.', t) and not t.startswith('Castable'):
                    # sidebar note (e.g. "Smoldering. This condition...")
                    m = re.match(r'^([A-Z][\w’\' &/-]+)\.\s*(.*)$', t)
                    note = m.group(1)
                    notes[note] = m.group(2)
                    continue
                if note and s <= 8.6:
                    notes[note] = (notes[note] + ' ' + t).strip()
                    continue
                note = None
                if t.startswith('Upcast:'):
                    cur['upcast'] = t[len('Upcast:'):].strip()
                    cur['_last'] = 'upcast'
                elif t.startswith('High Levels:'):
                    cur['highLevels'] = t[len('High Levels:'):].strip()
                    cur['_last'] = 'highLevels'
                else:
                    key = cur.get('_last', 'text')
                    if key != 'text' and s >= 9.4:
                        key = 'text'
                    sep = '\n' if t.startswith('•') else ' '
                    cur[key] = (cur[key] + sep + t).strip()
    util_order = ['Fire'] * 3 + ['Ice'] * 3 + ['Lightning'] * 3 + ['Wind'] * 3 + ['Radiant'] * 3 + ['Necrotic'] * 3
    ui = 0
    for s in spells:
        s.pop('_last', None)
        s['id'] = re.sub(r'[^a-z0-9]+', '-', s['name'].lower()).strip('-')
        for k in ('text', 'upcast', 'highLevels', 'actions'):
            v = s[k].replace(' \n', '\n')
            v = re.sub(r'([a-z])- ([a-z])', r'\1\2', v)                       # de-hyphenate line breaks
            v = re.sub(r'\s+\b(FIRE|ICE|LIGHTNING|WIND|RADIANT|NECROTIC) UTILITY CANTRIP\b', '', v)
            v = re.sub(r'\s+(Ice|Fire|Wind|Lightning|Radiant|Necrotic)$', '', v)
            v = re.sub(r'\s+\d{2}$', '', v)                                   # trailing page numbers
            v = v.replace(' :', ':').replace('( ', '(').replace(' )', ')')
            s[k] = clean(v)
        if s['school'] == 'Utility':
            s['school'] = 'Utility'
            s['element'] = util_order[ui] if ui < len(util_order) else ''
            ui += 1
        fix = SPELL_FIXES.get(s['name'])
        if fix:
            s.update(fix)
        s['shape'] = SHAPE_FIXES.get(s['name']) or parse_shape(s['text'])
    return spells, notes


SPELL_FIXES = {
    'Celestial Legion': {
        'text': '(1/turn) Any friendly creature may use 1 of 3 charges to call upon higher powers for aid this encounter:\n'
                '• Reckoning. When you attack, gain advantage (ignoring all disadvantage) and add 1d20 damage to the attack; with advantage too, if Bloodied.\n'
                '• Trembling. When attacked, the enemy becomes Frightened of you until the end of their next turn. Reduce the incoming damage by 1d20 if Bloodied.',
        'upcast': '+1 charge.'},
    'Redeem': {
        'actions': '1 Day',
        'text': 'Requires (and consumes) a diamond worth 10,000 gp. Reach: 1 mile. Revive any number of creatures that have died in the past year, '
                'provided they have not died of old age or been revived with this spell before.'},
    'Seething Storm': {
        'text': 'Concentration: 1 min. Become a cloud of tempestuous storm. You can fly, move for free 1/round, and attacks against you are '
                'disadvantaged. At the end of each of your turns, strike up to 4 creatures within Reach 4 with a bolt of lightning for d88 '
                'damage (a creature can only be struck 1/round). Costs 3 actions each round to maintain.',
        'upcast': '+2 Reach and +2 lightning bolts each round.'},
    'Gravecraft': {'actions': '1 Action'},
}

SHAPE_FIXES = {
    'Dragonform': {'type': 'self'},
    'Stormlash': {'type': 'line', 'size': 12},
    'Updraft': {'type': 'square', 'size': 5, 'range': 12},
    'Gangrenous Burst': {'type': 'burst', 'size': 8},
    'Seething Storm': {'type': 'burst', 'size': 4},
    'Shadow Trap': {'type': 'range', 'range': 8},
    'Rimeblades': {'type': 'range', 'range': 12},
    'Ride the Lightning': {'type': 'range', 'range': 12},
    'Redeem': {'type': 'self'},
    'Thousand Cuts': {'type': 'range', 'range': 12},
}


def parse_shape(text):
    """Derive a map template from spell text: Cone N, Line N, NxN, Reach N (AoE), Range N."""
    m = re.search(r'Cone (\d+)', text)
    if m:
        return {'type': 'cone', 'size': int(m.group(1))}
    m = re.search(r'Line (\d+)', text)
    if m:
        return {'type': 'line', 'size': int(m.group(1))}
    rng = re.search(r'Range: (\d+)', text)
    sq = re.search(r'(\d+)×(\d+)', text)
    if sq and rng:
        return {'type': 'square', 'size': int(sq.group(1)), 'range': int(rng.group(1))}
    m = re.search(r'Reach: (\d+), AoE', text)
    if m:
        return {'type': 'burst', 'size': int(m.group(1))}
    if rng:
        return {'type': 'range', 'range': int(rng.group(1))}
    m = re.search(r'Reach: (\d+)', text)
    if m:
        return {'type': 'reach', 'range': int(m.group(1))}
    return {'type': 'self'}


# ----------------------------------------------------------------------------- glossary

def extract_glossary():
    """Glossary = pdftotext reading order split at the bold terms pdfplumber finds."""
    text, terms = '', set()
    for num, p, x0, idx in book_pages(CORE):
        if num not in (55, 56, 57):
            continue
        t = pdftotext_page(CORE, idx, x0)
        if num == 55:
            if 'Advantage X.' not in t:
                continue
            t = t[t.index('Advantage X.'):]
        text += '\n' + t
        for l in to_lines(words_in(p, x0, x0 + 420, 40, 575), 2.5):
            pass
        ws = words_in(p, x0, x0 + 420, 40, 575)
        run = []
        for w in sorted(ws, key=lambda w: (round(w['top']), w['x0'])):
            if 'Bold' in font(w) and 'Italic' not in font(w):
                run.append(w['text'])
                if w['text'].endswith('.'):
                    terms.add(clean(' '.join(run)).rstrip('.'))
                    run = []
            else:
                run = []
    text = re.sub(r'\n\d+\n', '\n', text)
    text = text.replace('Glossary\n', '')
    terms = sorted((t for t in terms if 1 < len(t) < 40), key=len, reverse=True)
    pat = re.compile(r'(?:^|\n)(' + '|'.join(re.escape(t) for t in terms) + r')\.\s', re.M)
    gl = {}
    parts = pat.split(text)
    for i in range(1, len(parts) - 1, 2):
        body = clean(re.sub(r'([a-z])-\n([a-z])', r'\1\2', parts[i + 1]).replace('\n', ' '))
        gl[parts[i]] = body
    return gl


# ----------------------------------------------------------------------------- bestiary

STAT_TAGS = {'[hp]': 'hp', '[ar]': 'armor', '[mv]': 'speed', '[fly]': 'fly', '[sv]': 'saves',
             '[swim]': 'swim', '[climb]': 'climb', '[burrow]': 'burrow', '[sp]': 'speed'}


def smallcaps_name(chars):
    chars = sorted(chars, key=lambda c: c['x0'])
    out, prev = '', None
    for c in chars:
        if prev is not None and c['x0'] - prev['x1'] > 1.6:
            out += ' '
        out += c['text']
        prev = c
    words = [w[:1].upper() + w[1:].lower() for w in clean(out).split(' ')]
    return ' '.join(words).replace('’S', '’s')


def extract_monsters():
    pdf = pdfplumber.open(GMG)
    monsters = []
    for num, p, x0, idx in book_pages(GMG):
        if not (29 <= num <= 37 or num == 41):
            continue
        x1 = x0 + 420
        ws = words_in(p, x0, x1, 40, 570)
        chars = [c for c in p.chars if x0 <= c['x0'] < x1]
        anchors = [w for w in ws if font(w).startswith('AvenirNextCondensed-BoldItalic') and w['size'] < 7.8
                   and re.match(r'^(lvl|Lvl|LVL|minion)', w['text'])]
        heads = [w for w in ws if 'BeaufortProHeavy' in font(w) and w['size'] >= 12]
        for a in anchors:
            ax, ay = a['x0'] - 8, a['top']
            right = x1
            for b in anchors:
                if b is not a and b['x0'] - 8 > ax + 20 and abs(b['top'] - ay) < 60:
                    right = min(right, b['x0'] - 8)
            # restrict to the page column
            if ax < x0 + 200 and right > x0 + 212 and not any(
                    b for b in anchors if b is not a and abs(b['top'] - ay) < 60 and b['x0'] > ax + 20):
                right = x0 + 420
            bottom = 570
            for b in anchors + heads:
                if b is not a and b['top'] > ay + 8 and (ax - 30) <= b['x0'] < right - 10:
                    bottom = min(bottom, b['top'] - 2)
            # name line: small caps chars just below anchor
            name_chars = [c for c in chars if 'SC700' in c['fontname'] and ax <= c['x0'] < right
                          and ay + 5 < c['top'] < ay + 22]
            stat_ws = [w for w in ws if ax <= w['x0'] < right and ay + 5 < w['top'] < ay + 22
                       and 'NimbleBeaufort' in font(w)]
            # separate the name from stat numbers: name chars are left of first stat tag
            tags = [w for w in stat_ws if w['text'].startswith('[')]
            first_tag_x = min([t['x0'] for t in tags], default=right)
            nchars = [c for c in name_chars if c['x0'] < first_tag_x - 1]
            name = smallcaps_name(nchars)
            if not name:
                continue
            stats = {}
            # rebuild stat string from chars right of first tag
            sline = ''.join(c['text'] for c in sorted(
                [c for c in chars if ax <= c['x0'] < right and ay + 5 < c['top'] < ay + 22 and c['x0'] >= first_tag_x - 1],
                key=lambda c: c['x0']))
            for m in re.finditer(r'\[(\w+)\]([^\[]*)', sline):
                key = STAT_TAGS.get('[' + m.group(1) + ']', m.group(1))
                v = clean(m.group(2))
                if key in ('hp', 'speed', 'fly', 'swim', 'climb', 'burrow'):
                    mm = re.match(r'[\d/]+(?:/hero)?', v.replace(' ', ''))
                    v = mm.group(0) if mm else v[:12]
                stats[key] = v
            meta = clean(' '.join(w['text'] for w in ws if abs(w['top'] - ay) < 3 and ax <= w['x0'] < right
                                  and font(w).startswith('AvenirNextCondensed-BoldItalic')))
            meta = meta.replace(' / ', '/').replace(' ,', ',')
            lvl = re.search(r'(?:lvl|LVL)\s*([\d/ ]+)', meta, re.I)
            level = lvl.group(1).replace(' ', '') if lvl else ('minion' if 'minion' in meta else '?')
            size = 'medium'
            for sz in ('tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'):
                if sz in meta.lower():
                    size = sz
            body = [w for w in ws if ax <= w['x0'] < right and ay + 14 < w['top'] < bottom
                    and 'NimbleBeaufort' not in font(w) and w['size'] >= 7.9 and 'PTSerif' not in font(w)
                    and not font(w).startswith('AvenirNext-')]
            abilities = []
            for l in to_lines(body, 2.5):
                bold = [w for w in l['words'] if 'Bold' in font(w)]
                t = l['text']
                if t.startswith('*follows'):
                    continue
                if bold and l['words'][0] is bold[0]:
                    nm = []
                    for w in l['words']:
                        if 'Bold' not in font(w):
                            break
                        nm.append(w['text'])
                        if w['text'].endswith('.') or w['text'].endswith(':'):
                            break
                    nm_s = clean(' '.join(nm))
                    if nm_s.endswith('.') and len(nm_s) < 50:
                        abilities.append({'name': nm_s.rstrip('.'), 'text': clean(t[len(nm_s):])})
                        continue
                if abilities:
                    abilities[-1]['text'] = clean(abilities[-1]['text'] + ' ' + t)
                else:
                    abilities.append({'name': '', 'text': t})
            hp = stats.get('hp', '')
            mon = {'name': name, 'level': level, 'size': size, 'minion': 'minion' in meta.lower(),
                   'hp': hp, 'armor': stats.get('armor', ''), 'speed': stats.get('speed', ''),
                   'fly': stats.get('fly', ''), 'swim': stats.get('swim', ''), 'climb': stats.get('climb', ''),
                   'burrow': stats.get('burrow', ''), 'saves': stats.get('saves', ''),
                   'abilities': abilities, 'page': num, 'source': "GM's Guide"}
            monsters.append(mon)
    seen = set()
    out = []
    for m in monsters:
        for a in m['abilities']:
            a['text'] = re.sub(r'([a-z])- ([a-z])', r'\1\2', a['text'])
            if not a['name']:
                mm = re.match(r'^([A-Z][^.!:]{1,40}[!.:])\s+(.*)$', a['text'])
                if mm:
                    a['name'], a['text'] = mm.group(1).rstrip('.:'), mm.group(2)
        mid = re.sub(r'[^a-z0-9]+', '-', m['name'].lower()).strip('-')
        base = mid
        n = 2
        while mid in seen:
            mid = f'{base}-{n}'
            n += 1
        seen.add(mid)
        m['id'] = mid
        out.append(m)
    return out


# ----------------------------------------------------------------------------- character options

def extract_options():
    pdf_pages = {num: (p, x0, idx) for num, p, x0, idx in book_pages(CORE)}
    ancestries = []
    for num, cx in [(23, 0)] + [(n, c) for n in (24, 25, 26, 27) for c in (0, 210)]:
        p, x0, idx = pdf_pages[num]
        t = pdftotext_page(CORE, idx, x0 + cx, 420 if num == 23 else 210)
        t = re.sub(r'ARTIST: [A-Z .]+\n?', '', t)
        blocks = re.split(r'\n(?=[A-Z][\w’/ -]{2,40} \((?:Small|Med|Large|Tiny)[^)]*\)\n)', '\n' + t)
        for b in blocks:
            m = re.match(r'\s*([A-Z][\w’/ -]{2,40}) \(((?:Small|Med|Large|Tiny)[^)]*)\)\n(.*)', b, re.S)
            if not m:
                continue
            body = m.group(3)
            paras = [x for x in re.split(r'\n\s*\n', body.strip()) if x.strip()]
            body = '\n'.join(paras[:2]) if paras else ''
            body = clean(re.sub(r'([a-z])-\n([a-z])', r'\1\2', body).replace('\n', ' '))
            body = re.sub(r'\s\d{2}$', '', body)
            body = re.split(r'\s(?:What About|Flavor Is Free|ARTIST|[A-Z]{3} [A-Z]{4,}$)', body)[0]
            # bonus = last sentence group starting with "Xxx." bold label; approximate by last label
            mm = re.search(r'((?:[A-Z][\w’!/-]*\s?){1,5}\.\s(?:(?!\.\s[A-Z][a-z]+ [a-z]+ [a-z]+).)*)$', body)
            ancestries.append({'name': m.group(1).strip(), 'size': m.group(2), 'text': body,
                               'category': 'Common' if num == 23 else ('Uncommon' if num in (24, 25) else 'Exotic')})
    # backgrounds: bold "Name." at start of paragraph on pages 28-29
    backgrounds = []
    for num in (28, 29):
        p, x0, idx = pdf_pages[num]
        ws = words_in(p, x0, x0 + 420, 60, 575)
        terms = set()
        for cx0, cx1 in ((x0, x0 + 212), (x0 + 212, x0 + 420)):
            for l in to_lines([w for w in ws if cx0 <= w['x0'] < cx1], 2.5):
                run = []
                for w in l['words']:
                    if 'Bold' in font(w) and 'Italic' not in font(w):
                        run.append(w['text'])
                        if w['text'].endswith('.'):
                            break
                    else:
                        break
                if run and run[-1].endswith('.') and l['words'][0]['text'] == run[0]:
                    terms.add(clean(' '.join(run)).rstrip('.'))
        t = pdftotext_page(CORE, idx, x0)
        t = t.split('Make It Your Own!')[0] + ('\n' + t.split('backgrounds together.')[-1].split('Work with your GM')[-1] if 'Make It Your Own!' in t else '')
        t = re.sub(r'ARTIST: [A-Z .]+\n?', '', t)
        terms = sorted(terms, key=len, reverse=True)
        if not terms:
            continue
        pat = re.compile(r'(?:^|\n)(' + '|'.join(re.escape(x) for x in terms) + r')\.\s')
        parts = pat.split(t)
        for i in range(1, len(parts) - 1, 2):
            body = re.sub(r'([a-z])-\n([a-z])', r'\1\2', parts[i + 1])
            body = re.split(r'\n\s*\n(?:\d+\n|Make It|Work with|ARTIST)', body)[0]
            body = clean(body.replace('\n', ' '))
            body = re.sub(r'\s\d{2}$', '', body)
            if parts[i] not in ('Backgrounds',):
                backgrounds.append({'name': parts[i], 'text': body})
    # weapons from layout text
    weapons = []
    p, x0, idx = pdf_pages[35]
    r = subprocess.run(['pdftotext', '-layout', '-f', str(idx + 1), '-l', str(idx + 1), '-x', str(int(x0)), '-y', '0',
                        '-W', '420', '-H', '600', CORE, '-'], capture_output=True, text=True).stdout
    kind = 'melee'
    for line in r.splitlines():
        if 'Ranged Weapons' in line:
            kind = 'ranged'
        m = re.match(r'^\s*([A-Z][\w/ ]+?)\s+(\d+d\d+\+[A-Z/]+)\s+([a-z/]+)\s{2,}(.+?)\s{2,}([\d,]+ gp)\s*$', line)
        if m:
            weapons.append({'name': m.group(1).strip(), 'damage': m.group(2), 'type': m.group(3),
                            'properties': m.group(4).strip(), 'cost': m.group(5), 'kind': kind})
    return {'ancestries': ancestries, 'backgrounds': backgrounds, 'weapons': weapons}


# ----------------------------------------------------------------------------- hero classes

CLASS_NAMES = {'TheCheat': 'The Cheat'}


def extract_classes():
    out = {}
    for path in sorted(glob.glob(os.path.join(SRC, 'classes', '*.pdf'))):
        stem = os.path.splitext(os.path.basename(path))[0]
        name = CLASS_NAMES.get(stem, stem)
        halves = []
        for num, p, x0, idx in book_pages(path):
            w = 420 if p.width > 500 else int(p.width)
            halves.append(pdftotext_page(path, idx, x0, w))
        start = next((i for i, t in enumerate(halves) if 'Key Stats:' in t), None)
        if start is None:
            continue
        text = '\n'.join(halves[start:start + 2])
        text = re.sub(r'ARTIST: [A-Z .]+\n?', '', text)
        def field(label, nxt):
            m = re.search(label + r':\s*(.*?)\s*(?:' + nxt + r'|\n)', text)
            return clean(m.group(1)) if m else ''
        keys = re.findall(r'\b(STR|DEX|INT|WIL)\b', field('Key Stats', 'Hit Die:'))
        saves = field('Saves', 'Armor:')
        adv = re.search(r'(STR|DEX|INT|WIL)\+', saves)
        dis = re.search(r'(STR|DEX|INT|WIL)[–-]', saves)
        hd = re.search(r'Hit Die:\s*1?(d\d+)', text)
        hp = re.search(r'Starting HP:\s*(\d+)', text)
        mana = re.search(r'mana pool[’\'s ]*(?:max )?is (?:always )?equal to (.*?)(?: and| \(|\.)', text.replace('\n', ' '))
        levels = {}
        body = text[text.find('LEVEL 1'):] if 'LEVEL 1' in text else ''
        for m in re.finditer(r'LEVEL (\d+)\s*\n(.*?)(?=\nLEVEL \d+\s*\n|\Z)', body, re.S):
            lv = int(m.group(1))
            chunk = re.sub(r'\n\d{1,2}\n', '\n', m.group(2))
            chunk = re.sub(r'([a-z])-\n([a-z])', r'\1\2', chunk)
            feats = []
            for para in re.split(r'\n(?=[A-Z][\w’\'!?&()/ -]{1,40}[.!] )', '\n' + chunk.strip()):
                para = clean(para.replace('\n', ' '))
                if not para:
                    continue
                mm = re.match(r'^([A-Z][\w’\'?&()/ -]{1,40}[!]?)\.?\s+(\(.*|[A-Z+].*)$', para) if re.match(r'^[A-Z][\w’\'?&()/ -]{1,40}(?:\.|!) ', para) else None
                # a paragraph that merely continues a sentence cut by a column/page break is not a new feature
                cont = feats and not re.search(r'[.!?:)”"\]]\s*$', feats[-1]['text'].strip())
                if mm and not cont:
                    feats.append({'name': mm.group(1), 'text': mm.group(2)})
                elif feats:
                    feats[-1]['text'] += ' ' + para
            levels.setdefault(lv, []).extend(feats)
        fixed = {}
        for lv in sorted(levels):
            cur = lv
            for f in levels[lv]:
                m = re.match(r'^LEVEL (\d+) (.*)$', f['name'])
                if m:
                    cur = int(m.group(1))
                    f = {'name': m.group(2).title() if m.group(2).isupper() else m.group(2), 'text': f['text']}
                fixed.setdefault(cur, []).append(f)
        levels = fixed
        out[name] = {
            'name': name, 'key': keys, 'hitDie': hd.group(1) if hd else '', 'startHp': int(hp.group(1)) if hp else 0,
            'adv': adv.group(1) if adv else '', 'dis': dis.group(1) if dis else '',
            'armor': field('Armor', 'Weapons:'), 'weapons': field('Weapons', 'Starting Gear:'),
            'gear': field('Starting Gear', 'LEVEL'), 'mana': clean(mana.group(1)) if mana else '',
            'levels': levels,
        }
    return out


# ----------------------------------------------------------------------------- subclasses and option lists

SUB_STOP = re.compile(r'QUICK BUILDS|NAMES$|^FAQ$|WORK IN PROGRESS')
LEVEL = re.compile(r'^LEVEL (\d+)\s*(.*)$')

def page_lines(path):
    for num, p, x0, idx in book_pages(path):
        x1 = x0 + (p.width / 2 if p.width > 500 else p.width)
        lines = to_lines(words_in(p, x0, x1))
        yield num, [l for l in lines if not (re.fullmatch(r'\d{1,3}', l['text']) and l['size'] <= 8.5)]

SMALL = {'of', 'the', 'and', 'a', 'an', 'to', 'in', 'on', 'for', 'or', 'with', 'at', 'by'}
def sc_fix(text):
    """'A ddling A rrow' / 'g reASe t rAp' (small caps split into pieces) -> 'Addling Arrow' / 'Grease Trap'."""
    toks = text.split()
    out, i = [], 0
    while i < len(toks):
        t = toks[i]
        nxt = toks[i + 1] if i + 1 < len(toks) else ''
        if len(t) == 1 and t.isalpha() and nxt[:1].isalpha() and not (len(nxt) == 1 or (t in 'Ii' and nxt[:1].isupper() and len(toks) > i + 2 and toks[i + 2][:1].islower())):
            t = t + toks[i + 1]; i += 1
        if out and re.fullmatch(r'[!?.,…]+', t):
            out[-1] += t
        else:
            out.append(t)
        i += 1
    words = [w.lower() for w in out]
    return ' '.join(w if (j and w in SMALL) else w[:1].upper() + w[1:] for j, w in enumerate(words))

def split_heading(l):
    ws = l['words']
    best, at = 0, None
    for i in range(1, len(ws)):
        gap = ws[i]['x0'] - ws[i - 1]['x1']
        if gap > best:
            best, at = gap, i
    sc = 'SC700' in l['font']
    fix = sc_fix if sc else (lambda x: x)
    if best > 12:
        return fix(clean(' '.join(w['text'] for w in ws[:at]))), fix(clean(' '.join(w['text'] for w in ws[at:])))
    if sc:
        t = sc_fix(l['text'])
        m = re.match(r'^(.*?)\s+((?:\d+\+?\s+)?(?:Actions?|Mana|Passive|Reaction))$', t)
        return (m.group(1), m.group(2)) if m else (t, '')
    # names glued to their cost (e.g. "DismantlePassive")
    t = l['text']
    m = re.match(r'^(.*?)\s*((?:\d+\+?|–\d+|\d+×Mana.*)\s*(?:Actions?|Mana)|Passive|Reaction|Free)$', t)
    if m and m.group(1):
        return m.group(1).strip(), m.group(2).strip()
    return t, ''

def nice(s):
    small = {'of', 'the', 'and', 'a', 'an', 'to', 'in'}
    words = s.replace('&', ' & ').split()
    return ' '.join(w.lower() if i and w.lower() in small else w.capitalize() for i, w in enumerate(words)).replace(' & ', ' & ')

def _class_extras_raw(path, cls_name):
    big = lambda l: l['font'].startswith('BeaufortProHeavy') and not l['font'].endswith('Italic') and l['size'] >= 20
    lists, subs = {}, []
    mode, cur_list, cur_sub, cur_item, cur_feat, lvl = None, None, None, None, None, None
    title_buf, prefix, story = [], '', False
    started = False
    def flush_title():
        nonlocal title_buf, prefix, mode, cur_list, cur_sub, cur_item, cur_feat, lvl, story
        if not title_buf:
            return
        title = ' '.join(title_buf).strip()
        title_buf = []
        if mode == 'stop':
            return
        if SUB_STOP.search(title):
            mode = 'stop'
            return
        if prefix or mode == 'subhead' or story:
            name = nice((prefix + ' ' + title).strip())
            cur_sub = {'name': name, 'text': '', 'levels': {}, 'notes': ''}
            if story: cur_sub['story'] = True
            subs.append(cur_sub)
            mode, prefix, story, cur_feat, lvl = 'sub', '', False, None, None
            return
        if mode == 'sub' and cur_sub and lvl:  # a table inside a subclass (e.g. CONTROL TABLE)
            cur_sub['notes'] += f'\n{nice(title)}: '
            mode = 'subnote'
            return
        cur_list = nice(title)
        lists[cur_list] = {'intro': '', 'items': []}
        mode, cur_item = 'list', None
    for num, lines in page_lines(path):
        for l in lines:
            t = l['text']
            if not started:
                if t.startswith('LEVEL 20') or 'LEVEL 20' in t:
                    started = 'after20'
                continue
            if started == 'after20':
                started = True
            if big(l):
                if t.upper() == cls_name.upper() and not title_buf:
                    continue
                title_buf.append(t)
                continue
            flush_title()
            if mode == 'stop':
                continue
            if l['font'].startswith('BeaufortProHeavy') and l['size'] >= 10.5 and not l['font'].endswith('Italic'):
                if t == 'SUBCLASSES':
                    mode = 'subhead'; continue
                if t.startswith('STORY-BASED'):
                    story = True; mode = 'subhead'; continue
                if re.match(r'^[—–] .* [—–]$', t):
                    prefix = t.strip('—– ').strip(); continue
                if mode == 'list':
                    if not lists[cur_list]['items']: lists.pop(cur_list)
                    cur_list = nice(t); lists[cur_list] = {'intro': '', 'items': []}; cur_item = None; continue
                if mode in ('sub', 'subnote') and cur_sub:   # small table title inside a subclass
                    cur_sub['notes'] += f'\n{nice(t)}: '; mode = 'subnote'; continue
            if mode == 'list':
                if (l['font'].endswith('Heavy-Italic') or 'SC700' in l['font']) and l['size'] >= 10.5:
                    name, cost = split_heading(l)
                    cur_item = {'name': name, 'cost': cost, 'text': ''}
                    lists[cur_list]['items'].append(cur_item)
                elif l['words'][0]['fontname'].endswith('Condensed-Bold') and re.match(r'^[^.]{2,40}\. ', t):
                    nm = re.match(r'^([^.]{2,40})\.\s+(.*)$', t)
                    cur_item = {'name': nm.group(1), 'cost': '', 'text': nm.group(2)}
                    lists[cur_list]['items'].append(cur_item)
                elif cur_item:
                    cur_item['text'] = (cur_item['text'] + ' ' + t).strip()
                else:
                    lists[cur_list]['intro'] = (lists[cur_list]['intro'] + ' ' + t).strip()
            elif mode in ('sub', 'subnote') and cur_sub:
                m = LEVEL.match(t)
                if m and 'BoldItalic' in l['font']:
                    lvl = m.group(1); rest = m.group(2); mode = 'sub'
                    cur_sub['levels'].setdefault(lvl, [])
                    if rest:
                        ws = [w for w in l['words'] if not ('BoldItalic' in w['fontname'] and re.fullmatch(r'LEVEL|\d+', w['text']))]
                        bw = []
                        for w in ws:
                            if 'Bold' in w['fontname'] and 'Italic' not in w['fontname']: bw.append(w['text'])
                            else: break
                        if bw:
                            cur_feat = {'name': clean(' '.join(bw)).rstrip('.').strip(), 'text': clean(' '.join(w['text'] for w in ws[len(bw):]))}
                        else:
                            nm = re.match(r'^([^.!]{2,50}?[!]?)\.?\s+(.*)$', rest)
                            cur_feat = {'name': nm.group(1), 'text': nm.group(2)} if nm else {'name': rest, 'text': ''}
                        cur_sub['levels'][lvl].append(cur_feat)
                    continue
                if mode == 'subnote':
                    cur_sub['notes'] += ' ' + t; continue
                if not lvl:
                    if 'Subclass Complexity' in t or re.fullmatch(r'[\[\]a-z ]+', t): continue
                    cur_sub['text'] = (cur_sub['text'] + ' ' + t).strip(); continue
                bw = []
                for w in l['words']:
                    if 'Bold' in w['fontname'] and 'Italic' not in w['fontname']: bw.append(w['text'])
                    else: break
                if bw:
                    name = clean(' '.join(bw)).rstrip('.').strip()
                    rest = clean(' '.join(w['text'] for w in l['words'][len(bw):]))
                    if name.isupper() and len(name) > 1:          # rows of a table (e.g. the Control Table)
                        cur_sub['notes'] += f' {name}: {rest}'; mode = 'subnote'; continue
                    cur_feat = {'name': name, 'text': rest}
                    cur_sub['levels'][lvl].append(cur_feat)
                elif cur_feat:
                    cur_feat['text'] = (cur_feat['text'] + ' ' + t).strip()
    flush_title()
    for s in subs:
        s['notes'] = clean(s['notes'])
        for fs in s['levels'].values():
            for f in fs: f['text'] = clean(re.sub(r'(\w)- (\w)', r'\1\2', f['text']))
    return {'subclasses': subs, 'lists': lists}



VARIANTS = {'Spellblade', 'Reaver'}   # class variants printed on their own pages (no LEVEL lines)
NOT_PICKS = {'Cantrips', 'Direbeast Forms', 'A “people” Person'}   # reference lists, nothing to choose
EXTRA_FIXES = {
    ('Commander', 'Weapon Mastery'): [
        {'name': 'Slashing', 'cost': '', 'text': '(1/turn) Your attacks with slashing weapons can strike 1 additional creature adjacent to you and your target.'},
        {'name': 'Bludgeoning', 'cost': '', 'text': '(1/turn) Your attacks with bludgeoning weapons deal +10 damage vs armored foes.'},
        {'name': 'Piercing', 'cost': '', 'text': '(1/turn) Your attacks with piercing weapons can strike another creature behind your target within Reach.'},
    ],
}
# GM's Guide p.75 (two interleaved columns; typed out here)
EPIC_BOONS = [
    {'name': 'Epic Agility', 'text': '(1/encounter) Gain 1 action.'},
    {'name': 'Epic Criticals', 'text': 'Whenever you roll for critical hit damage, you may replace one die with a d20.'},
    {'name': 'Epic Defense', 'text': 'Your shields gain +3 Defense.'},
    {'name': 'Epic Foresight', 'text': 'Gain +5 to Initiative rolls and advantage on your first attack each encounter.'},
    {'name': 'Epic Knowledge', 'text': '(1/Safe Rest) You can call upon a moment of profound insight to gain hidden knowledge about a legendary being or object.'},
    {'name': 'Epic Mana', 'text': 'Whenever you are healed, you may instead recover 1 mana for every 5 HP of healing.'},
    {'name': 'Epic Mind', 'text': '+8 max mana.'},
    {'name': 'Epic Resistance', 'text': '(1/encounter) Whenever you would take damage or fail a save, you don’t.'},
    {'name': 'Epic Senses', 'text': 'Gain Blindsight 6.'},
    {'name': 'Epic Speed', 'text': '+4 Speed, +4 Initiative.'},
    {'name': 'Epic Stamina', 'text': 'Rolling 4 or higher on a Hit Die during a Field Rest heals 1 Wound.'},
    {'name': 'Epic Stats', 'text': 'Increase 3 different stats by 1.'},
]


def _caps_fix(s):
    """'Face M E!' -> 'Face Me!', '1 A ction' -> '1 Action'."""
    s = re.sub(r'\b([A-Z]) ([A-Z]{1,3})\b', lambda m: m.group(1) + m.group(2).lower(), s)
    return re.sub(r'\b([A-Z]) ([a-z]{3,})', r'\1\2', s)


def _junk(name):
    return len(re.findall(r'\b\w\b', name)) >= 5


# Which option list each "Choose …" feature draws from (keyword in the feature -> list name)
PICK_LISTS = [
    ('Savage Arsenal', 'Savage Arsenal'), ('Commander’s Orders', 'Commander’s Orders'),
    ('Combat Tactic', 'Combat Tactics'), ('Combat Ability', 'Combat Tactics'), ('Weapon Mastery', 'Weapon Mastery'),
    ('Thrill of the Hunt', 'Thrill of the Hunt'), ('Spellshaper', 'Spellshaper Abilities'),
    ('Sacred Decree', 'Sacred Decrees'), ('Lesser Shadow Invocation', 'Lesser Invocations'),
    ('Greater Shadow Invocation', 'Greater Invocations'), ('Sacred Grace', 'Sacred Graces'),
    ('Lyrical Weaponry', 'Lyrical Weaponry'), ('Chimeric Boon', 'Chimeric Boons'),
    ('Underhanded Abilit', 'Underhanded Abilities'), ('Martial Arts Abilit', 'Martial Arts Abilities'),
    ('Epic Boon', 'Epic Boons'),
]
STATS4 = ('STR', 'DEX', 'INT', 'WIL')


def feature_hints(f):
    """Machine-readable hints for the level-up helper."""
    s = f['name'] + '. ' + f['text']
    h = {}
    if f['name'] == 'Subclass' or re.search(r'Choose a [\w ]*subclass|Commit yourself to an Oath', s):
        h['subclass'] = True
    m = re.search(r'\+1 (STR|DEX|INT|WIL) or (STR|DEX|INT|WIL)', s)
    if m and 'Stat Increase' in f['name']:
        h['statUp'] = {'from': [m.group(1), m.group(2)], 'n': 1}
    if re.search(r'\+1 to any 2 of your stats', s):
        h['statUp'] = {'from': list(STATS4), 'n': 2}
    m = re.search(r'[Tt]ier (\d) (?:Necrotic |Radiant & Necrotic )?[Ss]pells', s)
    if m:
        h['tier'] = int(m.group(1))
    if re.search(r'(?:Choose|Learn)\b', s):
        for kw, lst in PICK_LISTS:
            if kw in s:
                m = re.search(r'(?:Choose|Learn) (\d)\b', s)
                h['pick'] = {'list': lst, 'count': int(m.group(1)) if m else 1}
                if 'or gain +1 max' in s:
                    h['pick']['optional'] = True
                break
        else:
            if re.search(r'Learn the Utility Spells from', s):
                h['utility'] = {'count': 1, 'schools': [], 'each': False, 'wholeSchool': True}
                return h
            m = re.search(r'(?:Choose|Learn) (?:(\d|a|an) )?(?:2nd |3rd |additional )?(Necrotic|Radiant)? ?(?:and (?:1|a 2nd) (Radiant) )?Utility Spells?( from each spell school you know| from (?:1|a \w+) spell school you know)?', s)
            if m:
                h['utility'] = {'count': int(m.group(1)) if (m.group(1) or '').isdigit() else 1,
                                'schools': [x for x in (m.group(2), m.group(3)) if x],
                                'each': bool(m.group(4) and 'each' in m.group(4)),
                                'wholeSchool': bool(m.group(4) and 'each' not in m.group(4) and 'Learn the' in s)}
    return h


def class_extras(path, cls_name):
    raw = _class_extras_raw(path, cls_name)
    choices, variants = {}, []
    for lname, lst in raw['lists'].items():
        items = []
        for it in lst['items']:
            if _junk(it['name']):
                break                         # a sidebar box (e.g. the Lifebinding Spirit cantrip) starts here
            it = {'name': _caps_fix(it['name']).strip(), 'cost': _caps_fix(it['cost']).strip(),
                  'text': clean(re.sub(r'(\w)- (\w)', r'\1\2', re.sub(r'ARTIST: [A-Z .]+', '', it['text'])))}
            items.append(it)
        if (cls_name, lname) in EXTRA_FIXES:
            items = EXTRA_FIXES[(cls_name, lname)]
        if lname in VARIANTS:
            variants.append({'name': lname, 'text': clean(lst['intro'] + ' ' + ' '.join(
                (i['name'] + (' (' + i['cost'] + ')' if i['cost'] else '') + '. ' + i['text']) for i in items))})
            continue
        entry = {'intro': clean(lst['intro']), 'items': items}
        if lname in NOT_PICKS:
            entry['reference'] = True
        choices[lname] = entry
    subs = []
    for s in raw['subclasses']:
        levels = {}
        for lv, feats in s['levels'].items():
            out = []
            for f in feats:
                if re.fullmatch(r'\d+', f['name']) and out:      # a numbered list inside the previous feature
                    out[-1]['text'] += f' {f["name"]}. {f["text"]}'
                    continue
                out.append({'name': _caps_fix(f['name']), 'text': f['text']})
            levels[lv] = out
        notes = re.sub(r'\s*\b(Commander|Shadowmancer|The Cheat):\s*$', '', s['notes']).strip()
        subs.append({'name': s['name'], 'text': clean(s['text']), 'levels': levels, 'notes': notes,
                     **({'story': True} if s.get('story') else {})})
    return {'subclasses': subs, 'choices': choices, 'variants': variants}


LEGEND_HEAD = re.compile(r'^LVL (\d+) Legendary\s+(.*)$')
SIZES_WORDS = ('Tiny', 'Small', 'Large', 'Huge', 'Gargantuan')


def _legend_text(t):
    t = re.sub(r'\[hp\]\s*([\d/a-z]+)', r'\1 HP', t)
    t = re.sub(r'\[ar\]\s*H\b', 'Heavy armor', t)
    t = re.sub(r'\[ar\]\s*M\b', 'Medium armor', t)
    return clean(t)


def extract_legendary():
    """Legendary monsters, one per book page (GM's Guide pp. 42-57). Their text reads cleanly in pdftotext order."""
    out = []
    for num, p, x0, idx in book_pages(GMG):
        if not 42 <= num <= 57:
            continue
        lines = [l.strip() for l in pdftotext_page(GMG, idx, x0).split('\n')]
        lines = [l for l in lines if l and not re.fullmatch(r'\d{1,3}', l) and not l.startswith('ARTIST')]
        start = next((i for i, l in enumerate(lines) if LEGEND_HEAD.match(l)), None)
        if start is None:
            continue
        lvl, kind = LEGEND_HEAD.match(lines[start]).groups()
        size = 'medium'
        for w in SIZES_WORDS:
            if kind.startswith(w + ' '):
                size, kind = w.lower(), kind[len(w) + 1:]
        names, stats, i = [], '', start + 1
        while i < len(lines):
            l = lines[i]
            i += 1
            if '[hp]' in l:
                pre, stats = l.split('[hp]', 1)
                stats = '[hp]' + stats
                pre = pre.strip()
                m = re.search(r'\[ar\]\s*([MH])\s*$', pre)
                if m:
                    stats = '[ar]' + m.group(1) + ' ' + stats
                    pre = pre[:m.start()].strip()
                if pre:
                    names.append(pre)
                break
            names.append(l)
        names = [n.title().replace('’S', '’s').replace(' The ', ' the ') if n.isupper() else n for n in names]
        hp = re.search(r'\[hp\]\s*(\d+/hero)', stats)
        sv = re.search(r'\[sv\]\s*(.+)$', stats)
        ar = re.search(r'\[ar\]\s*([MH])', stats)
        abilities = []
        for l in lines[i:]:
            l = re.sub(r'\s+', ' ', l)
            prev_open = abilities and not re.search(r'[.!?:)”"*]\s*$', abilities[-1]['text'].strip())
            if l == 'minion':
                continue
            m = re.match(r'^(.+?) \*follows minion rules$', l)
            if m:
                abilities.append({'name': m.group(1) + ' (minion)', 'text': 'Follows minion rules.'})
                continue
            m = re.match(r'^(LEGENDARY|ACTIONS): (.*)$', l)
            if m:
                abilities.append({'name': m.group(1), 'text': m.group(2)})
                continue
            m = re.match(r'^(BLOODIED|LAST STAND)(?::\s*([^.!]+[.!]))?\.?\s*(.*)$', l)
            if m:
                nm = m.group(1) + (': ' + m.group(2).rstrip('.') if m.group(2) else '')
                abilities.append({'name': nm, 'text': m.group(3)})
                continue
            m = re.match(r'^(•\s*|\d\.\s*)?([A-Z][\w’\'&()-]*(?:[ ,]+[\w’\'&()-]+){0,6}?)([.!:])\s+(.+)$', l)
            if m and (m.group(1) or not prev_open) and m.group(2) != 'Gain':
                nm = (m.group(1).strip() + ' ' if m.group(1) and m.group(1)[0].isdigit() else '') + m.group(2) + ('!' if m.group(3) == '!' else '')
                abilities.append({'name': nm, 'text': m.group(4)})
                continue
            if abilities:
                abilities[-1]['text'] = re.sub(r'(\w)- (\w)', r'\1\2', abilities[-1]['text'] + ' ' + l)
            else:
                abilities.append({'name': '', 'text': l})
        for a in abilities:
            a['text'] = _legend_text(a['text'])
        names = [clean(n) for n in names]
        for a in abilities:
            a['name'] = clean(a['name'])
        name = ' · '.join(names)
        out.append({'name': name, 'level': lvl, 'size': size, 'minion': False, 'legendary': True,
                    'hp': hp.group(1) if hp else '', 'armor': ar.group(1) if ar else '', 'speed': '',
                    'fly': '', 'swim': '', 'climb': '', 'burrow': '', 'saves': clean(sv.group(1)) if sv else '',
                    'abilities': abilities, 'notes': f'Legendary {kind}. HP is per hero in the party.',
                    'page': num, 'source': "GM's Guide",
                    'id': re.sub(r'[^a-z0-9]+', '-', names[-1].lower()).strip('-')})
    return out


# Hand fixes for the few stat blocks and ancestries whose layout defeats the parser
# (text checked against the books). Each fix is a function of the parsed entry.
def _pudge(m):
    m['name'] = 'Pudge the Blunderer'
    m['hp'], m['saves'] = '28/hero', 'STR+, INT–'
    m['abilities'][0] = {'name': 'LEGENDARY', 'text': 'After each hero’s turn, choose one (recommended to alternate):'}
    ab = []
    for a in m['abilities']:
        if a['name'] == 'LAST STAND':
            a['text'] = 'Pudge regains 7/hero HP, and rolls d12s for each attack.'
        if ' BLOODIED: ' in a['text']:
            a['text'], bl = a['text'].split(' BLOODIED: ', 1)
            ab.append(a)
            ab.append({'name': 'BLOODIED: Quaking Stomp!', 'text': bl.split('! ', 1)[-1]})
            continue
        ab.append(a)
    m['abilities'] = ab
    return m


def _kelebek(m):
    m['hp'] = '44/hero'
    m['saves'] = 'Kelebek INT+ WIL+; Poppy STR+'
    ab = []
    for a in m['abilities']:
        a['text'] = a['text'].replace(' /hero', '')
        if a['name'] == 'Vinelash':
            a['name'] = 'Kelebek, Entomancer (20/hero HP) · Vinelash'
        if a['name'] == 'Stink Cloud':
            a['name'] = 'Poppy, Giant Stinkbug (24/hero HP) · Stink Cloud'
        if a['name'] == 'BLOODIED' and 'LAST STAND' in a['text']:
            t, last = a['text'].split(' LAST STAND: ', 1)
            ab.append({'name': 'BLOODIED', 'text': t})
            n, rest = last.split('. ', 1)
            ab.append({'name': 'LAST STAND: ' + n, 'text': rest})
            continue
        ab.append(a)
    m['abilities'] = ab
    return m


MONSTER_FIXES = {
    # the first line belongs to the Great Worm's "Swallowed" rule in the next column
    'umber-hulk': lambda m: {**m, 'abilities': [a for a in m['abilities'] if not a['text'].startswith('turn. Your attacks')]},
    'pudge-the-blunderer': _pudge,
    'kelebek-poppy': _kelebek,
}

# ancestries continued in the next column, or followed by a sidebar
ANCESTRY_FIXES = {
    'Bunbun': lambda t: t.split(' Bunbun? ')[0],
    'Oozeling/Construct': lambda t: t if t.endswith('minimum amount.') else t + ' heal you for the maximum amount. Magical healing always heals you for the minimum amount.',
    'Stoatling': lambda t: t if 'Small But Ferocious' in t else t + ' Their agility and tenacity let them exploit larger enemies’ weaknesses, turning their size into a lethal advantage. Small But Ferocious. Whenever you make a single-target attack against a creature larger than you, roll 1 additional d6 for each size category it is larger. They do the same.',
}


def main():
    os.makedirs(OUT, exist_ok=True)
    spells, notes = extract_spells()
    gl = extract_glossary()
    for k, v in notes.items():
        gl.setdefault(k, v)
    monsters = [MONSTER_FIXES.get(m['id'], lambda x: x)(m) for m in extract_monsters()]
    for m in monsters:
        if m['id'] in ('pudge-the-blunderer', 'kelebek-poppy'):
            m['legendary'] = True
    monsters += extract_legendary()
    rules = extract_rules()
    options = extract_options()
    options['classes'] = extract_classes()
    for path in sorted(glob.glob(os.path.join(SRC, 'classes', '*.pdf'))):
        stem = os.path.splitext(os.path.basename(path))[0]
        name = CLASS_NAMES.get(stem, stem)
        if name in options['classes']:
            c = options['classes'][name]
            c.update(class_extras(path, name))
            for feats in c['levels'].values():
                for f in feats:
                    h = feature_hints(f)
                    if h:
                        f.update(h)
    options['epicBoons'] = EPIC_BOONS
    for an in options['ancestries']:
        if an['name'] in ANCESTRY_FIXES:
            an['text'] = ANCESTRY_FIXES[an['name']](an['text'])
    def scrub(v):
        if isinstance(v, str):
            return re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]', '', v)
        if isinstance(v, list):
            return [scrub(x) for x in v]
        if isinstance(v, dict):
            return {k: scrub(x) for k, x in v.items()}
        return v
    spells, gl, monsters, rules, options = map(scrub, (spells, gl, monsters, rules, options))
    for name, data in (('spells', spells), ('glossary', gl), ('monsters', monsters), ('rules', rules), ('options', options)):
        with open(os.path.join(OUT, name + '.json'), 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
    print(f'spells={len(spells)} glossary={len(gl)} monsters={len(monsters)} rules pages={len(rules)} ancestries={len(options["ancestries"])} backgrounds={len(options["backgrounds"])} weapons={len(options["weapons"])}')


if __name__ == '__main__':
    main()
