"""Acceptance via the compiled Pages layout; set CHESSLAB_REAL_PGN and CHROME for real-game run."""
from playwright.sync_api import sync_playwright
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import functools,threading,os,json,time,re,traceback,sys
from pathlib import Path
class Handler(SimpleHTTPRequestHandler):
 def translate_path(self,path):
  return str(Path('dist').resolve()/path.removeprefix('/chesslab/').split('?')[0])
 def log_message(self,*args):pass
server=ThreadingHTTPServer(('127.0.0.1',0),Handler);threading.Thread(target=server.serve_forever,daemon=True).start()
url='http://127.0.0.1:%s/chesslab/'%server.server_port
pw=sync_playwright().start();browser=pw.chromium.launch(executable_path=os.getenv('CHROME','/tmp/chromium'),headless=True,args=['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']);ctx=browser.new_context(viewport={'width':1366,'height':900},accept_downloads=True);p=ctx.new_page();p.set_default_timeout(6500);p.on('pageerror',lambda e: print('PAGE ERROR',e,flush=True));p.on('console',lambda m: print('CONSOLE',m.text,flush=True) if m.type=='error' else None);p.goto(url);ctx.set_default_timeout(6000)
p.get_by_role('button',name='EN',exact=True).click()
def btn(t):return p.get_by_role('button',name=t,exact=True)
def nav(end):
 if p.get_by_role('button',name='Menu',exact=True).is_visible():p.get_by_role('button',name='Menu',exact=True).click() if not p.locator('aside nav').is_visible() else None
 p.locator('nav button').filter(has_text=re.compile(re.escape(end)+'$')).click()
def move(u):p.locator('[data-square='+u[:2]+']').click();p.locator('[data-square='+u[2:4]+']').click()
def txt():return p.locator('main').inner_text()
def note(*x):print(*x,flush=True)
def readstore(t):return p.evaluate("""async t=>{const db=await new Promise((ok,no)=>{const r=indexedDB.open('chesslab-v2',2);r.onsuccess=()=>ok(r.result);r.onerror=no});return await new Promise((ok,no)=>{const q=db.transaction(t).objectStore(t).getAll();q.onsuccess=()=>{db.close();ok(q.result)};q.onerror=no})}""",t)
def setfen(f): 
 d=p.locator('details').filter(has=p.locator('summary',has_text=re.compile('^FEN$')))
 if not d.get_attribute('open')=='' :d.locator('summary').click()
 p.get_by_role('textbox',name='FEN',exact=True).fill(f);btn('Load FEN').click()
def cur():return p.locator('code').inner_text()
failures=[]
def check(name,work):
 try:out=work();note('PASS',name,out if out is not None else '')
 except Exception as e:failures.append(name);note('FAIL',name,str(e)[:800]);traceback.print_exc(limit=4)
def display():
 for width in [360,768,1366]:
  p.set_viewport_size({'width':width,'height':850})
  for name in ['Today','Games','Review','Tactics','My mistakes','Woodpecker','Openings','Endgames','Play','Progress','Settings']:
   nav(name);assert p.evaluate('document.documentElement.scrollWidth')<=width,(name,width)
 for th in ['dark','light','auto']:p.get_by_label('Theme',exact=True).select_option(th);assert p.locator('html').get_attribute('data-theme')==th
 return '33 screen/width combinations; dark/light/system'
check('A10 layout',display)
def rules():
 nav('Review');p.wait_for_function("document.querySelector('.workspace .metric')?.textContent!=='—' && document.querySelector('.workspace .metric')",timeout=45000);note('Stockfish initial',p.locator('.workspace .metric').inner_text())
 setfen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');move('e1g1');assert 'R4RK1' in cur()
 setfen('7k/8/8/3pP3/8/8/8/K7 w - d6 0 2');move('e5d6');assert '3P4' in cur()
 setfen('7k/P7/8/8/8/8/8/K7 w - - 0 1');move('a7a8');btn('n').click();assert cur().startswith('N6k')
 setfen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');f=cur();move('e2e5');assert cur()==f
 for repeat in range(2):
  for m in ['g1f3','g8f6','f3g1','f6g8']:move(m)
  if repeat==0:assert not btn('Claim draw').count(), 'premature draw claim'
 assert btn('Claim draw').count();btn('Claim draw').click();assert 'Draw' in txt()
 return 'castling, en passant, knight promotion, illegal move, threefold draw claimed'
check('A01 rules UI',rules)
def coach():
 nav('Review');corpus=json.load(open(os.path.join(os.path.dirname(__file__),'coach-fens.json')))
 results=[]
 for k,f in enumerate(corpus):
  setfen(f);p.wait_for_function("document.querySelector('.workspace .metric')?.textContent!=='—' && document.querySelector('[data-testid=coach-answer]')?.textContent.includes('Recommendation:')",timeout=30000)
  en=p.locator('[data-testid=coach-answer]').inner_text();btn('RU').click()
  ru=p.locator('[data-testid=coach-answer]').inner_text();btn('EN').click()
  assert 'Рекомендация:' in ru and en.split(': ')[1]==ru.split(': ')[1]
  assert 'mate' not in en.lower();results.append([f,en,ru])
 note('COACH EVIDENCE',json.dumps(results,ensure_ascii=False))
 return str(len(results))+' legal-position pairs, English + Russian'
check('A05 bilingual coach',coach)
def imports():
 nav('Games');p.locator('#username').fill('arctrect');path=os.getenv('CHESSLAB_REAL_PGN');assert path and os.path.isfile(path)
 gd=open(path).read();p.get_by_label('PGN',exact=True).fill(gd);btn('Import PGN').click();p.wait_for_function("document.querySelector('main')?.textContent.includes('Added: 12 / 12')",timeout=60000)
 assert len(readstore('games'))==12
 p.get_by_label('PGN',exact=True).fill(gd);btn('Import PGN').click();p.wait_for_function("document.querySelector('main')?.textContent.includes('Added: 0 / 12')",timeout=60000)
 allgames=readstore('games');assert len(allgames)==12 and {g['color'] for g in allgames}=={'w','b'};return '12 actual completed games, dedup and colors verified'
check('A02 real offline PGNs',imports)
def opening():
 nav('Openings');move('e2e4');assert 'not necessarily' in txt();move('d2d4');assert 'Correct.' in txt();p.get_by_label('Repertoire').select_option('Caro–Kann');move('c7c6');assert 'Correct.' in txt();assert len([x for x in readstore('training') if x['type']=='srs'])>=2
check('A07 opening SRS both colors',opening)
def tactics():
 nav('Tactics');p.get_by_label('Theme',exact=True).select_option('mateIn1');btn('Next position').click();ps=json.load(open('public/data/puzzles.json'));t=txt();q=next(x for x in ps if x['id'] in t and 'mateIn1' in x['themes']);move(q['moves'][0]);assert 'Solved unassisted' in txt()
 nav('Woodpecker');btn('Create new cycle').click();btn('Reveal solution').click();assert next(x for x in readstore('training') if x['id']=='wood-cycle')['index']==1
 nav('Endgames');p.get_by_label('Lesson').select_option('2');move('e7e8');btn('q').click();assert 'Goal reached' in txt()
 return 'CC0 mate solved; woodpecker first result persisted; promotion lesson complete'
check('A06 tactics and cycles / A08 ending',tactics)
def complete_analysis():
 allgames=readstore('games');assert len(allgames)==12;nav('Review');p.get_by_label('Depth',exact=True).select_option('6');t=time.time()
 while time.time()-t<165:
  stats=readstore('analysis');done=[x for x in stats if x.get('complete') and x.get('depth')==6]
  if len(done)>=12:break
  p.wait_for_timeout(1000)
 stats=readstore('analysis');gs={x['id']:x for x in allgames};rr=[(g['id'],r['ply']) for g in stats for r in g['rows'] if r['color']==gs[g['id']]['color'] and r['loss']>=100];note('QUEUE',len(done),'of 12; own errors',len(rr),'plies',sum(len(g['rows']) for g in stats));assert len(rr)>=10
 nav('My mistakes');p.wait_for_function("document.querySelector('.workspace .board')",timeout=60000);wait=time.time();verified=[]
 while time.time()-wait<120:
  verified=[x for x in readstore('training') if x['type']=='verifiedPuzzle' and x['ok']]
  if len(verified)>=10:break
  p.wait_for_timeout(350)
 assert len(verified)>=10;note('VERIFIED OWN at d12',len(verified),'from distinct games',len({x['gameId'] for x in verified}));assert 'No verified' not in txt();assert p.locator('.board').count()==1;nav('Progress');assert 'Strongest' in txt() or 'Mean centipawn loss' in txt()
 p.reload();p.wait_for_timeout(500);assert len(readstore('games'))==12
 return '12 analyzed' if len(done)==12 else 'partial queue: '+str(len(done))+'/12'
check('A03/A06/A09/A11 real games',complete_analysis)
note('FINISHED',browser.version);browser.close();server.shutdown();sys.exit(bool(failures))
