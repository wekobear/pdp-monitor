"""Build a static, portable snapshot. Private captures never belong in Git."""
import argparse
import csv
import hashlib
import io
import json
import os
import re
import sys
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit, parse_qs

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / 'docs'
DATA = SITE / 'data'
HISTORY = SITE / 'assets/history.js'
TZ = timezone(timedelta(hours=8))
VIEWS = ('390x844', '1440x900')
STATES = ('默认', '交互后')
DEFAULT = ('首屏', '价格', '促销', '交互前')
IDENTITY = ('id', 'brand', 'model', 'role', 'url', 'sku', 'spec', 'before', 'action')
TEXT = ('price', 'cross', 'offer', 'raw', 'conditions', 'feature', 'after', 'popup', 'short', 'note')
FIELDS = {'price': ('标价','价格'), 'cross': ('划线价','价格'), 'offer': ('公开优惠','促销'),
          'conditions': ('优惠条件','促销'), 'raw': ('优惠原文','促销'),
          'feature': ('产品功能','交互前'), 'after': ('页面交互','交互后'), 'popup': ('弹窗优惠','弹窗')}
# Public fields are selected explicitly. The operator must also review the images.
PRIVATE = re.compile(r'(?i)(?:https?://|file:/{2}|/(?:users|home|private|var)/|[a-z]:[\\/]|\S+@\S+\.\w+|feishu\.cn|larksuite\.com|github_pat_|gh[pousr]_|(?:token|cookie|password)\s*[:=]|<script|[\x00-\x08])')
IMAGE_NAME = re.compile(r'evidence/[0-9a-f]{64}\.webp')

def read(f):
    return json.loads(f.read_text(encoding='utf-8'))

def encode(obj):
    return (json.dumps(obj,ensure_ascii=False,indent=2)+'\n').encode()

def put(f,blob):
    if f.is_file() and f.read_bytes()==blob:
        return
    f.parent.mkdir(parents=True, exist_ok=True)
    temp=f.with_suffix(f.suffix+'.part')
    temp.write_bytes(blob)
    temp.replace(f)

def need(ok,why):
    if not ok:
        raise ValueError(why)

def clean(value,limit=1200):
    need(isinstance(value,str) and len(value)<=limit and not PRIVATE.search(value),'公开字段含链接、隐私、路径或长度异常，请先检查')
    return value.strip()

def digest(content):
    return hashlib.sha256(content).hexdigest()

def inputs():
    products=read(ROOT/'config/products.json')['products']
    need(len(products)==4 and len({p['id'] for p in products})==4,'需要四个不同的商品 ID，第一款为对照')
    for p in products:
        need(set(p)==set(IDENTITY) and re.fullmatch(r'[A-Za-z0-9_-]{1,36}',p['id']),'请核对产品字段')
        u=urlsplit(p['url'])
        need(u.scheme=='https' and u.hostname and not u.username and not u.password and not u.query and not u.fragment,'请使用无跟踪参数的公开 HTTPS 网址')
        for k in IDENTITY:
            if k!='url':
                need(clean(p[k],180),k+' 为空')
    return products

def calendar(start,end):
    cfg=read(ROOT/'config/schedule.json')
    need(re.fullmatch(r'[\w.-]+/[\w.-]+',cfg['repo']),'repo 需为 owner/name')
    need(cfg['timezone']=='Asia/Shanghai' and cfg['clock']=='09:00','此版按北京时间 09:00 执行')
    days={}
    def add(d,reason):
        if d>=start:
            group=days.setdefault(d,[])
            if reason not in group:group.append(reason)
    items=[]
    for event in cfg['campaigns']:
        name=clean(event['name'],60)
        launch=date.fromisoformat(event['launch'])
        early=launch-timedelta(days=int(cfg['lead_days']))
        items.append(dict(name=name,early=early.isoformat(),launch=launch.isoformat()))
        add(early,name+' · 上线前 '+str(cfg['lead_days'])+' 天')
        add(launch,name+' · 上线当天')
        end=max(end,launch.year)
    for year in range(start.year,end+1):
        for m in range(1,13):
            for day in cfg['regular']:
                add(date(year,m,day),'常规采集')
    return dict(repo=cfg['repo'],plan={'items':items},calendar=[dict(date=d.isoformat(),reasons=days[d]) for d in sorted(days)])

def run_id(doc):
    """Private raw record -> immutable public key. Keep the original baseline intact."""
    dt=datetime.fromisoformat(doc['end'])
    need(dt.utcoffset()==timedelta(hours=8),'轮次结束时间须带 +08:00')
    if doc.get('mode')=='配重版基线复核':
        return dt.date().isoformat()
    return dt.strftime('%Y-%m-%d-%H%M%S')

def row_id(row):
    return row.get('runId',row['date'])

def manual(parent,now):
    need(parent!=ROOT and ROOT not in parent.parents,'手动轮次必须保存在公开仓库外')
    folder=parent/now.strftime('%Y-%m-%d %H%M%S 手动采集')
    need(not folder.exists(),'同一秒已有目录，请检查本次任务，不要覆盖')
    folder.mkdir(parents=True)
    (folder/'jobs').mkdir()
    put(folder/'触发.json',encode(dict(mode='手动采集',requestedAt=now.isoformat(timespec='seconds'))))
    return folder

def due(now):
    today=now.date()
    days=calendar(today,today.year+1)['calendar']
    reason=next((d['reasons'] for d in days if d['date']==today.isoformat()),[])
    done=any(read(f).get('mode')!='手动采集' for f in DATA.glob(today.isoformat()+'*/snapshot.json'))
    return dict(date=today.isoformat(),reasons=reason,complete=done,due=bool(reason and not done and now.hour>=9),
                next=next((d for d in days if d['date']>today.isoformat() or (d['date']==today.isoformat() and not done and now.hour<9)),None))

# A new review belongs to one date and one ordered set of variants.
# Only this allow-listed document may enter the public snapshot.
PLATFORMS = ('Amazon', 'Walmart')
PLATFORM_STATES = ('待用户截图','待核实','暂未售卖','待核规格','访问受限','未找到同款','已核实')
def review_template(day, products):
    return dict(date=day,skus=[p['sku'] for p in products],summary='',pricing='',nextCheck='',
                experience=[],channels=[dict(platform=x,status='待用户截图',listing='',note='本轮未收到用户手动截图。') for x in PLATFORMS])

def create_review(folder,day,products):
    dest=folder/'公开结论.json'
    if not dest.exists():put(dest,encode(review_template(day,products)))

def validate_review(review,run):
    def fields(obj,keys):
        need(isinstance(obj,dict) and set(obj)==set(keys),'结论字段与模板不符，内部建议请另存')
    def text_field(obj,key,limit=280):
        value=clean(obj[key],limit)
        need(value and value==obj[key],'请复核结论字段 '+key)
    products=run['items']
    fields(review,review_template(run['date'],products))
    need(review['date']==run['date'] and review['skus']==[p['sku'] for p in products],'结论与当轮日期或规格不一致')
    for key in ('summary','pricing','nextCheck'):text_field(review,key)
    ux=review['experience']
    need(isinstance(ux,list) and len(ux)<=8,'体验核对列表不正确')
    by_id={p['id']:p for p in products}
    covered=set()
    for entry in ux:
        fields(entry,['id','topic','view','image','observed','suggestion'])
        need(entry['id'] in by_id and entry['view'] in VIEWS,'体验证据的商品或视口无效')
        for key in ('topic','observed','suggestion','image'):text_field(entry,key,50 if key in ('topic','image') else 280)
        product=by_id[entry['id']]
        key=entry['image']
        need(key in product['images'][entry['view']] and key!='全页' or
             any(a['label']==key for a in product['support']),'体验观察缺少对应局部证据')
        covered.add(entry['id'])
    need(all(p['id'] in covered for p in products if p['valid']==4),'每款完整商品须提供一项有图的购买体验对照')
    channels=review['channels']
    need(isinstance(channels,list) and len(channels)==2,'请逐项说明两个预留渠道的状态')
    for row,name in zip(channels,PLATFORMS):
        need(isinstance(row,dict),'渠道记录应为对象')
        matched=row.get('status')=='已核实'
        fields(row,['platform','status','listing','note']+(['seller','price','terms','source','captured'] if matched else []))
        need(row['platform']==name and row['status'] in PLATFORM_STATES,'请核对渠道和状态')
        text_field(row,'note',150)
        listing=row['listing']
        need(listing=='' or re.fullmatch(r'[A-Z0-9]{10}' if name=='Amazon' else r'[0-9]{5,18}',listing),'只接受 ASIN 或 Walmart 商品编号')
        if matched:
            need(listing and re.fullmatch(r'[0-9]{1,7}\.\d{2}',row['price']) and float(row['price'])>0,'渠道报价须有编号与明确美元金额')
            for key in ('seller','terms'):text_field(row,key,120)
            need(row['source']=='用户手动截图' and row['captured']==run['date'],
                 '渠道只采信用户当日手动截图，日期不明请保持待核实')
    return review

def require_private_screenshot(folder, platform):
    # Raw user images stay outside docs, including their paths and metadata.
    from PIL import Image
    root=folder/'渠道截图'
    source=root/platform
    need(not root.is_symlink() and source.is_dir() and not source.is_symlink(),
         platform+' 缺少当轮私有截图目录，请留空报价')
    for f in source.iterdir():
        if f.is_symlink() or not f.is_file() or f.suffix.lower() not in ('.jpg','.jpeg','.png','.webp'):
            continue
        try:
            with Image.open(f) as im:
                if im.format not in ('JPEG','PNG','WEBP'):continue
                im.verify()
                return
        except (ValueError,OSError,SyntaxError):
            continue
    raise ValueError(platform+' 缺少用户手动截图，请按缺项处理，不要自动访问渠道')

def attach_review(folder,run):
    path=folder/'公开结论.json'
    if path.is_file():
        need(not path.is_symlink(),'公开结论须为本轮的独立文件')
        run['review']=validate_review(read(path),run)
        for channel in run['review']['channels']:
            if channel['status']=='已核实':
                require_private_screenshot(folder,channel['platform'])
    return run

def purchase_evidence(item,view,row):
    if item['id']=='Mikolo' and item['sku']=='50557764829482':
        proof=dict(row.get('purchase',{}))
        if not proof.get('before') and row.get('selection'):proof['before']=row['selection']
        item.setdefault('purchase',{})[view]=proof

def check_purchase(src,view,states):
    if src['id']!='Mikolo' or src['sku']!='50557764829482' or not states:return
    proof=src.get('purchase',{}).get(view,{})
    def check(name,sku,pack):
        state=proof.get(name,{})
        need(state.get('sku')==sku and state.get('pack')==pack and state.get('color')=='Black' and
             state.get('quantity')=='1' and (state.get('query')==sku or (name=='before' and state.get('query') is None)) and
             state.get('country')=='US' and state.get('currency')=='USD' and
             re.fullmatch(r'[$][0-9,]+[.]\d{2}',state.get('price','')),
             'Mikolo '+view+' 的购买区规格、主表单或主价缺证，不能替代为规格说明图')
        return state['price'].replace(',','').lstrip('$')
    base=check('before',src['sku'],'Machine Only')
    need('默认' in states and base==src['price'].replace(',',''),'Mikolo 只按已核实的黑色单机标价比价')
    if '交互后' in states:
        check('after','50872900223274','Machine with Upgraded Weight Stacks')
        need(proof.get('verified') is True and check('restored',src['sku'],'Machine Only')==base,
             'Mikolo 还原单机价格未通过核对')
        imgs=src['images'][view]
        need(imgs.get('交互前')!=imgs.get('交互后') and imgs.get('还原单机'),'请保留购买区切换前、切换后和还原截图')

def draft(folder):
    need(folder!=ROOT and ROOT not in folder.parents,'请在仓库外保存原始证据')
    folder.mkdir(exist_ok=True,parents=True)
    dest=folder/'待复核.json'
    need(not dest.exists(),'草稿已存在，请沿用原文件')
    manifest=folder/'采集清单.json'
    rows=read(manifest)['captures'] if manifest.is_file() else []
    items=[]
    for ref in inputs():
        item=dict(ref,images={},verified={},support=[],reason='')
        item.update({k:'' for k in TEXT})
        for view in VIEWS:
            row=next((r for r in rows if r['product']==ref['id'] and 'x'.join(map(str,r['viewport']))==view),{})
            item['images'][view]=row.get('images',{})
            item['verified'][view]=[]
            purchase_evidence(item,view,row)
        items.append(item)
    trigger=folder/'触发.json'
    mode=read(trigger)['mode'] if trigger.is_file() else '计划采集'
    need(mode in ('计划采集','手动采集'),'未知触发方式')
    put(dest,encode(dict(mode=mode,end=(read(manifest).get('end') if manifest.is_file() else None) or datetime.now(TZ).isoformat(timespec='seconds'),market='US',currency='USD',
                         signed_in=False,browser='Ego Lite',products=items)))
    create_review(folder,read(dest)['end'][:10],items)
    print('已生成待复核.json 和公开结论.json，复核后再导入。')

def image(folder,src,item,view,pending):
    from PIL import Image
    need(isinstance(src,str) and src.startswith('证据/'+item+'/'+view+'/') and '..' not in src and '全页' not in src,'请仅选用复核过的同商品、同视口局部截图')
    orig=folder/src
    need(not orig.is_symlink() and '渠道截图' not in orig.resolve().parts,'禁止导出渠道原图或软链接')
    need(orig.resolve().parent==(folder/'证据'/item/view).resolve() and folder in orig.resolve().parents and orig.suffix.lower()=='.png','证据路径异常')
    if src in pending:return pending[src][0]
    with Image.open(orig) as im:
        need(im.format=='PNG' and im.size==tuple(map(int,view.split('x'))),'截图须为实际视口对应的 1x PNG，长图留在本地')
        buf=io.BytesIO()
        im.convert('RGB').save(buf,format='WEBP',quality=88,method=4)
    content=buf.getvalue()
    path='evidence/'+digest(content)+'.webp'
    pending[src]=(path,content)
    return path

def import_run(file,prior):
    doc=read(file)
    need(doc['market']=='US' and doc['currency']=='USD' and doc['signed_in'] is False and doc['browser']=='Ego Lite','站点、币种、登录态或采集方式不符')
    dt=datetime.fromisoformat(doc['end'])
    need(dt.utcoffset()==timedelta(hours=8),'end 必须是北京时间并标明 +08:00')
    day=dt.date().isoformat()
    need(dt.date()<=datetime.now(TZ).date(),'不能将未来日期写成已采集')
    key=run_id(doc)
    mode=doc.get('mode','计划采集')
    need(mode in ('手动采集','计划采集','配重版基线复核'),'未知触发方式')
    trigger=file.parent/'触发.json'
    if trigger.exists():
        info=read(trigger)
        need(info['mode']==mode,'触发方式与本轮原始记录不一致')
        if info.get('requestedAt'):
            need(dt>=datetime.fromisoformat(info['requestedAt']),'采集结束时间早于手动请求')
    need(not prior or key>row_id(prior[-1]),'本轮已存在或早于最后一轮，检查回执后恢复，不重复导入')
    if prior and prior[-1]['date']==day:
        need(dt.strftime('%H:%M:%S')>prior[-1]['time'],'本轮时间早于已归档记录')
    if mode!='手动采集':
        need(not any(r['date']==day and r.get('mode')!='手动采集' for r in prior),'当日计划已执行，额外采集请使用手动入口')
    refs=inputs()
    need(len(doc['products'])==len(refs),'商品列表不完整')
    pending={}
    scheduled=next((d['reasons'] for d in calendar(dt.date(),dt.year)['calendar'] if d['date']==day), [])
    run=dict(date=day,time=dt.strftime('%H:%M'),folder='data/'+day,market='US',currency='USD',signed_in=False,browser='Ego Lite',
             reasons=['首轮基线'] if not prior else scheduled or ['定期采集'],items=[],valid=0,issues=[],changes=[])
    if key!=day:
        run.update(runId=key,mode=mode,folder='data/'+key,time=dt.strftime('%H:%M:%S'))
        if mode=='手动采集':run['reasons']=['手动采集']
    for i,(src,ref) in enumerate(zip(doc['products'],refs)):
        pid=ref['id']
        need(all(src[k]==ref[k] for k in IDENTITY if k!='url') and src['url'].split('?')[0]==ref['url'],'规格或控件不一致，请另建基线')
        variants=parse_qs(urlsplit(src['url']).query,keep_blank_values=True).get('variant')
        need(variants is None or variants==[ref['sku']],'商品地址中的变体编号与所选规格不一致')
        p=dict(ref,images={},verified={},asof=day,support=[],valid=0,reason='')
        p.update({k:clean(src.get(k,'')) for k in TEXT})
        for view in VIEWS:
            imgs=src['images'][view]
            if 'verified' in src:
                states=src['verified'][view]
            else:
                hits=[r for r in doc.get('baselines',[]) if r['product']==pid and 'x'.join(map(str,r['viewport']))==view and r['variant']==ref['sku'] and r['baseline']=='首次建基线']
                states=[r['state'] for r in hits]
            need(isinstance(states,list) and set(states)<=set(STATES) and len(set(states))==len(states),'状态异常')
            check_purchase(src,view,states)
            p['verified'][view]=states
            p['valid']+=len(states)
            pictures=p['images'][view]={}
            keys=list(DEFAULT) if '默认' in states else []
            if '交互后' in states:keys.append('交互后')
            if '弹窗' in imgs and '默认' in states:keys.append('弹窗')
            for k in keys:
                pictures[k]=image(file.parent,imgs[k],pid,view,pending)
        if p['valid']<4:
            p['reason']=clean(src.get('reason',''),240)
            need(p['reason'],'请说明缺项，勿写原始错误日志')
            run['issues'].append(p['brand']+' · '+p['reason'])
        for a in src.get('support',[]):
            need(not re.search(r'Amazon|Walmart|渠道截图',a['label'],re.I),'用户截图不得作为官网公开补充图')
            view=Path(a['path']).parent.name
            need(view in VIEWS,'补充图视口异常')
            need('默认' in p['verified'][view],'补充图需有同端已复核的默认页')
            path=image(file.parent,a['path'],pid,view,pending)
            if a['label']=='首次弹窗':p['images'][view]['弹窗']=path
            else:p['support'].append(dict(label=clean(a['label'],80),path=path))
        if any('默认' in st for st in p['verified'].values()):
            need(re.fullmatch(r'(?:\d+|\d{1,3}(?:,\d{3})+)\.\d{2}',p['price']) and all(p[k] for k in ['feature','conditions','offer','raw','short']),'标价、优惠条件或功能未填写')
            if p['cross']:need(re.fullmatch(r'[0-9,]+\.\d{2}',p['cross']),'划线价格式错误')
            p['priceAsOf']=day
        else:
            need(prior,'首轮每款至少需要一端有效默认页')
            previous=prior[-1]['items'][i]
            for k in ['price','priceAsOf','cross','offer','raw','short','conditions','feature','popup']:
                p[k]=previous[k]
        if key!=day:
            p['priceRunId']=key if any('默认' in st for st in p['verified'].values()) else previous.get('priceRunId',previous['priceAsOf'])
        if any('交互后' in st for st in p['verified'].values()):need(p['after'],'缺少交互结果')
        run['valid']+=p['valid']
        run['items'].append(p)
    run['count']=len({s for s,_ in pending.values()})
    run['changes']=compare(prior,run)
    return attach_review(file.parent,run),pending

def compare(prior,run):
    """Use the last successful observation per SKU, viewport, state and evidence field."""
    events={}
    for i,p in enumerate(run['items']):
        for v in VIEWS:
            for k,(label,img) in FIELDS.items():
                state='交互后' if k=='after' else '默认'
                if state not in p['verified'][v] or img not in p['images'][v]:continue
                source=next((r for r in reversed(prior) if state in r['items'][i]['verified'][v] and img in r['items'][i]['images'][v] and r['items'][i][k]!='未验证'),None)
                if not source:continue
                old=source['items'][i]
                stamp=source['date']+(' '+source['time'] if 'runId' in source else '')
                if p[k]=='未验证' or old[k]==p[k]:continue
                if k in ('price','cross') and p[k].replace(',','')==old[k].replace(',',''):continue
                if k=='popup' and not (old[k] and p[k]):continue
                if k=='raw' and (old['offer']!=p['offer'] or old['conditions']!=p['conditions']):continue
                if k=='conditions' and old['offer']!=p['offer']:continue
                key=(p['id'],label,old[k],p[k])
                event=events.setdefault(key,dict(id=p['id'],label=label,old=old[k] or '未展示',new=p[k] or '未展示',fromDate=stamp,pairs=[]))
                event['pairs'].append(dict(view=v,fromDate=stamp,old=old['images'][v][img],new=p['images'][v][img]))
    return list(events.values())

def log(row):
    out=io.StringIO()
    writer=csv.writer(out,lineterminator='\n')
    writer.writerow(['日期','时间 UTC+8','商品','型号','规格','变体','视口','合格状态','标价 USD','价格日期','划线价 USD','公开优惠','优惠条件','功能','交互结果','缺项','商品网址']+(['触发方式','价格来源轮次'] if 'runId' in row else []))
    for p in row['items']:
        for v,states in p['verified'].items():
            link=p['url']+('?variant='+p['sku'] if p['id'] in ('MERACH','FED','Mikolo') and p['sku'].isdigit() else '')
            line=[row['date'],row['time'],p['brand'],p['model'],p['spec'],"'"+p['sku'],v,' / '.join(states) or '未验证',p['price'],p['priceAsOf'],p['cross'],p['offer'],p['conditions'],p['feature'],p['after'],p['reason'],link]
            if 'runId' in row:line.extend([row['mode'],p['priceRunId']])
            writer.writerow(["'"+s if re.match(r'^\s*[=+@-]',s) else s for s in line])
    return out.getvalue().encode('utf-8-sig')

def snapshots():
    rows=[]
    for f in sorted(DATA.glob('*/snapshot.json'),key=lambda path:path.parent.name):
        row=read(f)
        need(f.parent.name==row_id(row),'快照目录和轮次编号不一致')
        rows.append(row)
    return rows

def generate(rows,check=False):
    need(rows,'没有可用快照')
    ref=inputs()
    seen=set()
    for n,r in enumerate(rows):
        d=date.fromisoformat(r['date'])
        key=row_id(r)
        need(r['folder']=='data/'+key and (not n or key>row_id(rows[n-1])),'快照轮次异常')
        if 'runId' in r:
            clock=datetime.strptime(r['time'],'%H:%M:%S')
            need(key==d.isoformat()+'-'+clock.strftime('%H%M%S') and r['mode'] in ('手动采集','计划采集'),'快照时间或触发方式异常')
            if r['mode']=='计划采集':
                need(not any(x['date']==r['date'] and x.get('mode')!='手动采集' for x in rows[:n]),'计划重复')
            for i,p in enumerate(r['items']):
                expected=key if any('默认' in state for state in p['verified'].values()) else next((row_id(x) for x in reversed(rows[:n]) if any('默认' in st for st in x['items'][i]['verified'].values())),None)
                need(expected and p.get('priceRunId')==expected and p['priceAsOf']==expected[:10],'价格来源轮次异常')
        need(len(r['items'])==len(ref) and r['changes']==compare(rows[:n],r),'变化记录不可复现')
        if 'runId' in r:need('review' in r,'每次正式采集都需附本轮结论')
        if 'review' in r:validate_review(r['review'],r)
        imgs=set()
        for p,prod in zip(r['items'],ref):
            need(all(p[k]==prod[k] for k in IDENTITY),'配置与快照不一致，请勿混用不同项目')
            for k in (*TEXT,'reason'):clean(p[k])
            need(p['valid']==sum(len(s) for s in p['verified'].values()),'状态计数错误')
            for v in VIEWS:
                if '默认' in p['verified'][v]:need(set(DEFAULT)<=p['images'][v].keys(),'缺少合格默认图')
                if '交互后' in p['verified'][v]:need('交互后' in p['images'][v],'缺少合格交互图')
                imgs.update(p['images'][v].values())
            imgs.update(a['path'] for a in p['support'])
        need(r['count']==len(imgs) and r['valid']==sum(p['valid'] for p in r['items']),'采集计数错误')
        for src in imgs-seen:
            need(IMAGE_NAME.fullmatch(src) and not (SITE/src).is_symlink(),'证据地址异常')
            blob=(SITE/src).read_bytes()
            need(blob[8:12]==b'WEBP' and digest(blob)==Path(src).stem,'证据缺失或哈希变化')
        seen.update(imgs)
        for filename,content in [('snapshot.json',encode(r)),('log.csv',log(r))]:
            dest=SITE/r['folder']/filename
            if check:need(dest.read_bytes()==content,'日期快照或日志与记录不符')
            else:put(dest,content)
    db=calendar(date.fromisoformat(rows[0]['date']),int(rows[-1]['date'][:4])+2)
    db['runs']=rows
    if [x['sku'] for x in ref]==['50711497048239','53982942167329','50557764829482','44876079530041']:db['imageLayout']='p16'
    raw=json.dumps(db,ensure_ascii=False,separators=(',',':'),sort_keys=True).replace('<','\\u003c').replace('>','\\u003e')
    version=digest(raw.encode())[:16]
    body=('window.P16_LOAD("'+version+'",'+raw+');\n').encode()
    if check:
        need(body==HISTORY.read_bytes(),'历史索引未刷新，请先 build')
        need({x.relative_to(SITE).as_posix() for x in (SITE/'evidence').glob('*.webp')}==seen,'存在未被快照引用的图片')
        for f in ['index.html','.nojekyll','assets/dashboard.css','assets/dashboard.js','assets/merach.svg','assets/icon.svg']:
            need((SITE/f).is_file(),'缺少网页资源 '+f)
    else:put(HISTORY,body)
    print('记录',len(rows),'轮，最新',row_id(rows[-1]),'合格',rows[-1]['valid'],'项，变动',len(rows[-1]['changes']),'条，证据共',len(seen),'张，版本',version)

def main():
    ap=argparse.ArgumentParser()
    cmd=ap.add_subparsers(dest='op',required=True)
    for op in ['check','build','due']:cmd.add_parser(op)
    cmd.add_parser('manual',help='创建独立的手动轮次目录，后续由主 Agent 完成采集和发布').add_argument('parent',type=Path)
    cmd.add_parser('draft').add_argument('folder',type=Path)
    imp=cmd.add_parser('import-run')
    imp.add_argument('record',type=Path)
    imp.add_argument('--reviewed',action='store_true',help='已逐项核对站点、变体、文本与图片的公开范围')
    args=ap.parse_args()
    if args.op=='manual':
        print(manual(args.parent.expanduser().resolve(),datetime.now(TZ)));return
    if args.op=='due':
        print(json.dumps(due(datetime.now(TZ)),ensure_ascii=False));return
    if args.op=='draft':
        draft(args.folder.resolve());return
    rows=snapshots()
    if args.op=='import-run':
        need(args.reviewed,'先核对证据、移除私人信息，复核后使用 --reviewed')
        if rows:generate(rows,True)
        row,pending=import_run(args.record.resolve(),rows)
        need('review' in row,'请完成同一目录的公开结论.json 后再导入')
        for name,content in pending.values():put(SITE/name,content)
        rows.append(row)
    generate(rows,args.op=='check')

if __name__=='__main__':
    try:main()
    except (KeyError,ValueError,TypeError,OSError) as exc:
        sys.exit('未完成：'+str(exc))
