"""Network contract test only: the source endpoint is routed in an isolated browser context."""
import os
exec(open('tests/extended.py').read().split("check('A04 direct UCI'")[0])
def run():
 corpus=open(os.environ['CHESSLAB_REAL_PGN']).read().strip().split('\n\n[Event ')
 corpus=[corpus[0]]+['[Event '+g for g in corpus[1:]]
 def reply(route):route.fulfill(status=200,content_type='application/x-chess-pgn',body='\n\n'.join(corpus[:count[0]]))
 count=[1];p.route('https://lichess.org/api/games/user/**',reply)
 nav('Review');btn('Pause queue').click();nav('Games');p.locator('main select').first.select_option('Lichess');p.locator('#username').fill('arctrect');btn('Sync games').click();p.wait_for_function("document.querySelector('.notice')?.textContent.includes('new: 1 / 1')");assert len(readstore('games'))==1
 nav('Review');btn('Resume queue').click()
 for _ in range(150):
  rec=readstore('analysis')
  if rec and 1<=len(rec[0]['rows'])<35:break
  p.wait_for_timeout(30)
 btn('Pause queue').click();p.wait_for_timeout(150);r0=readstore('analysis')[0];partial=len(r0['rows']);assert partial>0 and not r0['complete']
 p.reload();btn('Resume queue').wait_for();assert len(readstore('analysis')[0]['rows'])==partial
 btn('Resume queue').click()
 for _ in range(300):
  a=readstore('analysis')
  if len(a)==1 and a[0]['complete']:break
  p.wait_for_timeout(100)
 assert a and a[0]['complete'];base=json.dumps(a[0]['rows'],sort_keys=True)
 nav('Games');count[0]=2;btn('Sync games').click();p.wait_for_function("document.querySelector('.notice')?.textContent.includes('new: 1 / 2')",timeout=20000)
 for _ in range(600):
  a=readstore('analysis')
  if len(a)==2 and all(r['complete'] for r in a):break
  p.wait_for_timeout(100)
 assert len(a)==2 and all(r['complete'] for r in a);assert any(json.dumps(r['rows'],sort_keys=True)==base for r in a)
 before=json.dumps(a,sort_keys=True);btn('Sync games').click();p.wait_for_function("document.querySelector('.notice')?.textContent.includes('new: 0 / 2')");p.wait_for_timeout(600);assert json.dumps(readstore('analysis'),sort_keys=True)==before
 return {'paused_at_ply':partial,'complete':[len(r['rows']) for r in a],'unchanged_after_repeat':True}
check('A03/A11 controlled synchronization and real WASM interruption',run)
browser.close();server.shutdown();sys.exit(bool(failures))
