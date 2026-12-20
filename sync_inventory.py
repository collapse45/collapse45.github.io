#!/usr/bin/env python3
"""Collapse 45 native Google Sheets CSV -> existing inventory.json.

Preserves apparatus artwork, compartment photo mappings, and other metadata.
Fails safely if the source is incomplete.  Requires Python 3.10+; stdlib only.
"""
import argparse
import csv
import datetime as dt
import io
import json
import os
import re
import sys
import urllib.request
from collections import Counter
from pathlib import Path

ALLOWED={f'{s}{i}' for s in 'LR' for i in range(1,10)}|{'REAR'}
COMP_RE=re.compile(r'^COMPARTMENT\s+(L[1-9]|R[1-9]|REAR)\b',re.I)
REAR_RE=re.compile(r'^REAR\s+COMPARTMENT\b',re.I)
SHELF_RE=re.compile(r'^(?:SHELF\s*#?\s*\d+|SLIDE\s*OUT\b|WALL\s*MOUNTED\b)',re.I)
NUM_RE=re.compile(r'^\d+(?:\.\d+)?$')
QUANT_RE=re.compile(r'^\d+(?:\.\d+)?\+?$|^(?:assorted|misc\.?|number|various)$',re.I)
MISSING_RE=re.compile(r'\bmissing\b',re.I)


def clean(x): return str(x or '').strip()
def quantity(s):
    s=clean(s)
    if NUM_RE.fullmatch(s):
        n=float(s)
        return int(n) if n.is_integer() else n
    return s

def shelf_label(a,b):
    a,b=clean(a),clean(b)
    x=(a+' '+b).strip()
    match=re.match(r'SHELF\s*#?\s*(\d+)',a,re.I)
    if match:
        number=int(match.group(1))
        where= re.search(r'\b(TOP|MIDDLE|BOTTOM)\b',b,re.I)
        if where: return where.group(1).title()+' shelf'
        return 'Shelf #'+str(number)
    if re.match(r'SLIDE\s*OUT',a,re.I):
        count=re.search(r'#\s*(\d+)',a)
        return 'Slide Out'+(' #'+count.group(1) if count else '')+(' '+b.title() if b else '')
    if re.match(r'WALL\s*MOUNTED',a,re.I):return 'Wall mounted'+(' '+b.title() if b else '')
    return x


def normalize_kit(s):
    return re.sub(r'\s*\(\s*includes\s*\)\s*','',clean(s),flags=re.I).strip()

def parse_csv(text):
    rows=list(csv.reader(io.StringIO(text.lstrip('\ufeff'))))
    if len(rows)<200:raise ValueError(f'Sheet is too short: {len(rows)} rows')
    results=[];missing=[]; headings=[];unsupported=[];through=[]
    current='';loc='';kit='';subkit=''
    for n,row in enumerate(rows,1):
        vals=[clean(x) for x in (row+['']*6)[:6]]
        a,b,c,d,e,f=vals
        if not any(vals):continue
        m=COMP_RE.match(a)
        if m or REAR_RE.match(a):
            current=m.group(1).upper() if m else 'REAR';loc='Rear compartment' if current=='REAR' else '';kit='';subkit='';headings.append((n,current));continue
        if SHELF_RE.match(a):loc=shelf_label(a,b);kit='';subkit='';continue
        if not current:continue
        if b.upper().startswith('THROUGH SHELF'):
            thru='L3' if 'L3' in b.upper() else 'L6' if 'L6' in b.upper() else ''
            if not thru:raise ValueError(f'Unrecognized through-shelf reference at row {n}')
            through.append({'row':n,'target':current,'source':thru,'location':loc});continue
        if any(MISSING_RE.search(x) for x in vals[3:]):
            # A marked missing record is not active inventory.
            q,name=(a,b) if a and b else (b,c) if b and c else (c,d)
            missing.append({'name':clean(name),'quantity':quantity(q) if q else None,'compartment':current,'location':loc,'source':f'Google Sheet row {n}'})
            continue
        # A quantity + name. Child rows may have the quantity in B or C.
        entries=[(0,1),(1,2),(2,3)]
        hit=next(((q,desc) for q,desc in entries if QUANT_RE.fullmatch(vals[q]) and vals[desc] and not MISSING_RE.search(vals[desc])),None)
        if hit:
            q,desc=hit;name=vals[desc]
            record={'name':name,'quantity':quantity(vals[q]),'compartment':current,'location':loc or 'Unspecified','source':f'Google Sheet row {n}'}
            if q==0:
                upcoming = [clean(x) for x in (rows[n] + [''] * 4)[:4]] if n < len(rows) else ['', '', '', '']
                has_children = bool(QUANT_RE.fullmatch(upcoming[1]) and upcoming[2])
                kit=normalize_kit(name) if re.search(r'\(\s*includes\s*\)',name,re.I) or has_children else ''
                subkit=''
            elif kit:
                record['kit']=kit+((' / '+subkit) if subkit else '')
                record['kitParent']=kit
                if subkit:record['kitSection']=subkit
            results.append(record)
            continue
        # Non-quantity lines in indented columns are equipment containers or subgroup headers.
        if b and not a and not c and not d:
            # A standalone indented item can be a container heading or an item without a count.
            m=re.match(r'^(Assorted|Misc\.)\s+(.+)$',b,re.I)
            if m:
                results.append({'name':m.group(2).strip(),'quantity':m.group(1),'compartment':current,'location':loc or 'Unspecified','source':f'Google Sheet row {n}'})
                continue
            upcoming = [clean(x) for x in (rows[n] + [''] * 4)[:4]] if n < len(rows) else ['', '', '', '']
            container = bool(QUANT_RE.fullmatch(upcoming[1]) and upcoming[2]) or re.search(r'\(\s*includes\s*\)',b,re.I)
            if container: kit=normalize_kit(b);subkit=''
            else: results.append({'name':b,'quantity':'Unspecified','compartment':current,'location':loc or 'Unspecified','source':f'Google Sheet row {n}'})
            continue
        if c and not a and not b and not d:
            if c.lower().startswith('misc.'):
                results.append({'name':c[5:].strip() or c,'quantity':'Misc.','compartment':current,'location':loc or 'Unspecified','source':f'Google Sheet row {n}',**({'kit':kit} if kit else {})})
            else:subkit=normalize_kit(c)
            continue
        if b and c and not a and not QUANT_RE.fullmatch(b):
            unsupported.append((n,vals))
            continue
        if a and b and not QUANT_RE.fullmatch(a):
            unsupported.append((n,vals))
            continue
        if a or b or c or d:unsupported.append((n,vals))
    found=set(x for _,x in headings)
    if found!=ALLOWED:raise ValueError('Missing/unexpected compartment sections: '+str(sorted(ALLOWED-found))+' / '+str(sorted(found-ALLOWED)))
    if len(headings)!=len(ALLOWED):raise ValueError(f'Duplicate compartment headings: found {len(headings)}, expected {len(ALLOWED)}')
    if not 450<=len(results)<=900:raise ValueError(f'Unexpected equipment count {len(results)}; refusing to publish')
    if unsupported:raise ValueError('Unrecognized rows (refusing to publish): '+str([(n, row[:4]) for n,row in unsupported[:15]]))
    for t in through:
        # Only virtual, non-physical references. Their quantities must not be summed as additional gear.
        source_loc='Top shelf' if t['source']=='L3' else ''
        matching=[x for x in results if x['compartment']==t['source'] and ((x['location']==source_loc) if source_loc else x['location'].lower().startswith('slide out'))]
        if not matching:raise ValueError('No source inventory for through-shelf at row '+str(t['row']))
        for x in matching:
            record=dict(x)
            record.update(compartment=t['target'],location=t['location'] or 'Unspecified',sharedWith=t['source'],sharedInventoryReference=True,source=f'Google Sheet row {t["row"]} (shared reference)')
            results.append(record)
    stats={'sheetRows':len(rows),'activeRows':len(results),'missingEntries':len(missing),'sharedReferenceRows':sum(x.get('sharedInventoryReference',False) for x in results),'compartments':dict(sorted(Counter(x['compartment'] for x in results).items())),'sourceSections':len(headings)}
    return results,missing,through,stats


def fetch_csv(url):
    if not url.startswith('https://docs.google.com/spreadsheets/') and not url.startswith('https://docs.googleusercontent.com/') and not url.startswith('https://script.googleusercontent.com/'):
        raise ValueError('Expected an approved HTTPS Google Sheets CSV export URL')
    request=urllib.request.Request(url,headers={'User-Agent':'Collapse45-InventorySync/1.0','Accept':'text/csv'})
    with urllib.request.urlopen(request,timeout=35) as res:
        raw=res.read(4_000_001)
        if len(raw)>4_000_000:raise ValueError('CSV too large')
        content_type=res.headers.get('content-type','').lower()
        text=raw.decode('utf-8-sig')
        if '<html' in text[:400].lower() or 'text/html' in content_type:
            raise ValueError('Google returned a sign-in/HTML page, not a public CSV. Configure read-only publication.')
        return text


def run():
    parser=argparse.ArgumentParser()
    parser.add_argument('--csv',help='Read a local snapshot CSV instead of a network URL')
    parser.add_argument('--inventory',default='inventory.json')
    parser.add_argument('--report',default='')
    parser.add_argument('--preview',action='store_true',help='Validate and report without writing JSON')
    args=parser.parse_args()
    contents=Path(args.csv).read_text(encoding='utf-8-sig') if args.csv else fetch_csv(os.environ.get('C45_SHEET_CSV_URL',''))
    records,missing,through,stats=parse_csv(contents)
    file=Path(args.inventory)
    if not file.exists():raise FileNotFoundError('Missing existing inventory.json; cannot preserve photos and rig metadata.')
    original=json.loads(file.read_text(encoding='utf-8'))
    for required in ('rigViews','compartmentPhotos','photos'):
        if not original.get(required):raise ValueError(f'Existing inventory.json lacks {required}; refusing to overwrite')
    changed=original.get('items')!=records
    old_count=len(original.get('items', []))
    if old_count>=450 and abs(len(records)-old_count) > max(100, round(old_count*.25)):
        raise ValueError(f'Unexpected inventory size change ({old_count} -> {len(records)}); manual review required')
    comparison={'beforeCount':len(original.get('items',[])),'afterCount':len(records),'changed':changed,'details':stats}
    if args.report:Path(args.report).parent.mkdir(exist_ok=True,parents=True);Path(args.report).write_text(json.dumps(comparison,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(comparison,indent=2))
    if args.preview or not changed:return
    original['items']=records
    original['source']='Collapse 45 Google Sheets master inventory (automatically synchronized)'
    original['inventoryRevision']=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
    original['missingItemsOnSheet']=missing
    original['sharedCompartmentReferences']={t['target']+' '+t['location']:f'Shared reference to {t["source"]}' for t in through}
    original['inventoryDataNote']='Current entries are synchronized from the authorized Google Sheet. Source photographs and older photographed inventory sheets are historical references, not the live inventory authority. Shared-through compartment references are not additional equipment. Verify critical apparatus equipment physically before use.'
    original['inventoryTranscription']={'status':'synchronized from Google Sheets','sourceType':'google_sheets','sourceDate':original['inventoryRevision'],'countsIncludeSharedReferenceRows':True,'referenceRows':stats['sharedReferenceRows']}
    file.write_text(json.dumps(original,indent=2,ensure_ascii=False)+'\n',encoding='utf-8')

if __name__=='__main__':
    try:run()
    except Exception as e:
        print('Inventory sync BLOCKED:',e,file=sys.stderr)
        sys.exit(1)
