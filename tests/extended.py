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
def boardfen():return p.locator('.board').get_attribute('data-fen')
worker_js="""async ({fen,depth=7,skill=20})=>await new Promise((ok,no)=>{const w=new Worker('./engine/stockfish-17.1-lite-single-03e3232.js');let last='';const timer=setTimeout(()=>{w.terminate();no('timeout')},25000);w.onmessage=e=>{const s=String(e.data);if(s==='uciok'){w.postMessage('setoption name Skill Level value '+skill);w.postMessage('isready')}else if(s==='readyok'){w.postMessage('position fen '+fen);w.postMessage('go depth '+depth)}else if(s.startsWith('info depth ')&&s.includes(' pv '))last=s;else if(s.startsWith('bestmove ')){clearTimeout(timer);w.terminate();ok({best:s.split(' ')[1],info:last})}};w.postMessage('uci')})"""
def uciworker(f,d=7):return p.evaluate(worker_js,{'fen':f,'depth':d})
def engine_pvs():
 nav('Review')
 for fen in ['6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1','4r1k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1']:
  setfen(fen);p.wait_for_function("document.querySelector('.workspace .metric')?.textContent?.includes('M')",timeout=30000)
  d=uciworker(fen,8);v=p.locator('.workspace .metric').inner_text();assert 'score mate 1 ' in d['info'];assert v==('+M1' if ' w ' in fen else '−M1'),v
  note('A04 direct UCI',v,d)
  firstbtn=p.locator('.workspace section .chips button').first;firstbtn.click();assert boardfen()!=fen;btn('Undo variation').click();assert boardfen()==fen
 note('Direct UCI and displayed mate move/score for both colors; variation undo verified')
check('A04 direct UCI',engine_pvs)
def touch_backup():
 device=pw.devices['Pixel 5'];mobile=browser.new_context(**device,accept_downloads=True);m=mobile.new_page();m.goto(url);m.get_by_role('button',name='EN',exact=True).tap()
 def mn(s):
  m.get_by_role('button',name='Menu').tap();m.locator('nav button').filter(has_text=re.compile(re.escape(s)+'$')).tap()
 mn('Openings');m.locator('[data-square=d2]').tap();m.locator('[data-square=d4]').tap();m.get_by_text('Correct.',exact=True).wait_for()
 mn('Settings');
 with m.expect_download() as dl:m.get_by_role('button',name='Export backup').tap()
 path=dl.value.path();j=json.load(open(path));assert len(j['training'])==2 and {x['type'] for x in j['training']}=={'srs','repertoireAttempt'}, [(x['id'],x['type']) for x in j['training']]
 fresh=browser.new_context(viewport={'width':1366,'height':900});q=fresh.new_page();q.goto(url);q.get_by_role('button',name='EN',exact=True).click();q.locator('nav button').filter(has_text='Settings').click();q.on('dialog',lambda d:d.accept());q.locator('input[type=file]').set_input_files({'name':'test.json','mimeType':'application/json','buffer':json.dumps(j).encode()});q.get_by_text('Backup restored.',exact=False).wait_for(timeout=10000)
 q.goto(url+'#openings');q.reload();q.wait_for_selector('.board');check_review=q.evaluate("""async()=>await new Promise(res=>{const r=indexedDB.open('chesslab-v2');r.onsuccess=()=>{const q=r.result.transaction('training').objectStore('training').getAll();q.onsuccess=()=>res(q.result)}})""");assert check_review==j['training'],(check_review,j['training']);fresh.close();mobile.close();return 'real touch events on emulated Pixel 5; exported native download, fresh browser context restore, persisted'
check('A10 touch/A11 backup',touch_backup)
def api():
 nav('Games')
 for prov,user in [('Chess.com','hikaru'),('Lichess','arctrect')]:
  p.locator('main select').first.select_option(prov);p.locator('#username').fill(user);btn('Sync games').click();p.wait_for_function("document.querySelector('main .notice')&&document.querySelector('main .notice').textContent.length>0",timeout=45000);note('LIVE',prov,p.locator('.notice').inner_text())
check('A02 live attempts (inspect outcomes)',api)
def adapter():
 nav('Review');setfen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');p.wait_for_function("document.querySelector('[data-testid=coach-answer]')?.textContent.includes('Recommendation:')",timeout=30000)
 p.get_by_role('textbox',name='Question').fill('What if e4?');btn('Ask').click();p.wait_for_selector('.exchange');assert 'e4: White evaluation after the move' in txt()
 p.locator('summary').filter(has_text='Ollama').click();p.get_by_role('checkbox',name='Ollama').check();p.get_by_role('textbox',name='Question').fill('why this move?');btn('Ask').click();p.wait_for_function("document.querySelectorAll('.exchange').length===2",timeout=35000);assert 'Ollama unavailable' in txt()
 def malicious(route):route.fulfill(json={'message':{'content':'{"facts":["move h9h8 forced mate"]}'}})
 p.route('http://127.0.0.1:11434/api/chat',malicious);p.get_by_role('textbox',name='Question').fill('what line?');btn('Ask').click();p.wait_for_function("document.querySelectorAll('.exchange').length===3",timeout=35000);assert 'h9h8' not in txt()
 return 'legal hypothetical e4 independently evaluated, offline local model and invalid structured response safely fell back'
check('A05 optional adapter',adapter)
def fide_computer():
 nav('Play');p.locator('input[type=range]').fill('2');btn('Start').click();base=boardfen();count=0
 while count<160:
  t=txt()
  if 'Checkmate' in t or 'Stalemate' in t or 'Insufficient material' in t or 'Fivefold' in t or '75 moves' in t:break
  fen=boardfen()
  if fen.split(' ')[1]=='b':p.wait_for_timeout(160);continue
  r=uciworker(fen,8);u=r['best'];assert len(u)>=4,u
  if len(u)==5:
   move(u[:4]);btn(u[4]).click()
  else:move(u)
  count+=1
  p.wait_for_function("f=>document.querySelector('.board').dataset.fen!==f",arg=fen)
 assert count<160,(count,txt());final=boardfen()+' / '+p.locator('.workspace h3').inner_text();btn('Save and review').click();p.wait_for_selector('main h2:has-text("Game review")');assert any(x['source']=='Stockfish' for x in readstore('games'));return str(count)+' White moves, '+final+', saved and opened in review'
check('A08 full game from initial position',fide_computer)
browser.close();server.shutdown();sys.exit(bool(failures))
