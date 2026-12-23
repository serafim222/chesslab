"""Additional independent controls: mixed engine positions, alternates, queue and backup. Uses tests/extended.py helpers."""
import os
exec(open('tests/extended.py').read().split("check('A04 direct UCI'")[0])
def diverse():
 nav('Review');ps=json.load(open('public/data/puzzles.json'));desired=['mateIn1','mateIn2','defensiveMove','fork','pin','endgame','middlegame','hangingPiece','discoveredAttack','sacrifice'];positions=[]
 for theme in desired:
  for color in ['w','b']:
   one=next((x for x in ps if theme in x['themes'] and x['fen'].split()[1]==color and x['fen'] not in positions),None)
   if one:positions.append(one['fen'])
 evidence=[]
 for f in positions:
  setfen(f);p.wait_for_function("document.querySelector('[data-testid=coach-answer]')?.textContent.includes('Recommendation:')",timeout=30000)
  d=uciworker(f,8);answer=p.locator('[data-testid=coach-answer]').inner_text();u=d['best'];fen1=boardfen();move(u[:4]);
  if len(u)==5:btn(u[4]).click()
  after=boardfen();assert after!=fen1
  btn('Undo variation').click();p.wait_for_function("document.querySelector('[data-testid=coach-answer]')?.textContent.includes('Recommendation:')",timeout=30000);p.locator('.workspace section .chips button').first.click();assert boardfen()==after,(d,answer)
  btn('Undo variation').click();btn('RU').click();p.wait_for_function("document.querySelector('[data-testid=coach-answer]')?.textContent.includes('Рекомендация:')",timeout=30000);r=p.locator('[data-testid=coach-answer]').inner_text();assert answer.split(': ')[1]==r.split(': ')[1];btn('EN').click();evidence.append({'fen':f,'uci':u,'direct':d['info'],'en':answer,'ru':r})
 note('20 MIXED DIRECT EVIDENCE',json.dumps(evidence,ensure_ascii=False));assert len(evidence)==20;return '20 mixed positions compared against a separate fresh UCI worker in both languages'
check('A05 mixed matrix',diverse)
def alternate():
 nav('Tactics');q='PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl\nqaAlternative,7k/8/5KQ1/8/8/8/8/8 b - - 0 1,h8h7 g6g7,1500,50,95,100,mateIn1 qaAlt,'
 # A legal prerequisite followed by two distinct mates is generated dynamically from the local CC0 source.
 arr=json.load(open('tests/alternate-control.json'));q='PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,GameUrl\nqaAlternative,'+arr['startFen']+','+arr['opponentMove']+' '+arr['recorded']+',1200,50,95,100,qaAlt,'
 s=p.locator('details').filter(has_text='Import a Lichess CSV');s.locator('summary').click();s.locator('input').set_input_files({'name':'test.csv','mimeType':'text/csv','buffer':q.encode()});p.get_by_label('Theme',exact=True).select_option('qaAlt');btn('Next position').click();move(arr['alternative']);p.get_by_text('Solved unassisted.',exact=True).wait_for();return [arr['recorded'],arr['alternative']]
check('A06 alternative mate',alternate)
browser.close();server.shutdown();sys.exit(bool(failures))
