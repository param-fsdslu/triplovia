"""
Turns docs/TRIPLOVIA MASTER VENDOR AGREEMENT.docx into lib/data/vendor-agreement.json, which the
"List your property" form shows. Wording is copied as it is; only the page-numbered contents list is
left out. After changing the document, run: python scripts/build-vendor-agreement.py
and raise VENDOR_AGREEMENT_VERSION in lib/utils/property-listing.ts.
"""
import json
import zipfile
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parent.parent
W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'


def runs(p):
    """[text, bold] pieces, neighbours of the same weight joined"""
    out = []
    for r in p.iter(W + 'r'):
        text = ''.join(
            (t.text or '') if t.tag == W + 't' else '\t' if t.tag == W + 'tab' else '\n' if t.tag == W + 'br' else ''
            for t in r
        )
        b = r.find(f'{W}rPr/{W}b')
        bold = int(b is not None and b.get(W + 'val') not in ('0', 'false'))
        if not text:
            continue
        if out and out[-1][1] == bold:
            out[-1][0] += text
        else:
            out.append([text, bold])
    return out


def plain(rs):
    return ''.join(t for t, _ in rs).strip()


with zipfile.ZipFile(ROOT / 'docs' / 'TRIPLOVIA MASTER VENDOR AGREEMENT.docx') as z:
    body = ElementTree.fromstring(z.read('word/document.xml')).find(W + 'body')

blocks = []
in_contents = False
for el in body:
    if el.tag == W + 'p':
        rs = runs(el)
        text = plain(rs)
        if text == 'TABLE OF CONTENTS':
            in_contents = True
        elif text.startswith('THIS MASTER VENDOR AGREEMENT'):
            in_contents = False
        if not text or in_contents:
            continue
        style = el.find(f'{W}pPr/{W}pStyle')
        style = style.get(W + 'val') if style is not None else ''
        jc = el.find(f'{W}pPr/{W}jc')
        kind = 'h' if style.startswith('Heading') else 'li' if style == 'ListParagraph' else 'p'
        block = {'k': kind, 'r': rs}
        if jc is not None and jc.get(W + 'val') == 'center':
            block['c'] = 1
        blocks.append(block)
    elif el.tag == W + 'tbl':
        rows = [
            [[r for r in map(runs, c.iter(W + 'p')) if plain(r)] for c in row.findall(W + 'tc')]
            for row in el.findall(W + 'tr')
        ]
        blocks.append({'k': 't', 'rows': rows})

out = ROOT / 'lib' / 'data' / 'vendor-agreement.json'
out.write_text(json.dumps(blocks, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8', newline='\n')
print(len(blocks), 'blocks')
