export const HANDS=['rock','scissors','paper'];
export const validHands=h=>Array.isArray(h)&&h.length===3&&h.every(v=>HANDS.includes(v));
export const validPlayerHands=h=>validHands(h)&&new Set(h).size===3;
export function outcome(player,host){if(!HANDS.includes(player)||!HANDS.includes(host))throw Error('hand');return player===host?'draw':(HANDS.indexOf(host)-HANDS.indexOf(player)+3)%3===1?'win':'loss'}
export function evaluate(picks,revealed){
 if(!validHands(picks)||!Array.isArray(revealed)||revealed.length>3)throw Error('hands');
 let result=[],streak=0,last=null,prize=null;
 for(let i=0;i<revealed.length;i++){
  const r=outcome(picks[i],revealed[i]);streak=r===last?streak+1:1;last=r;result.push(r);
  if(r==='win'||r==='draw'&&streak===2||r==='loss'&&streak===3){prize='win';break}
 }
 if(!prize&&revealed.length===3)prize=last;
 return {result,streak,prize};
}

// Sequential tournament: a hand is accepted once for each unresolved player.
// Missing a rescue retains the previous prize, never auto-chooses a hand.
export function evaluateSequential(picks,revealed,finish=false){
 if(!Array.isArray(picks)||picks.length<1||picks.length>3||!picks.every(h=>HANDS.includes(h))||!Array.isArray(revealed)||revealed.length>3)throw Error('hands');
 let result=[],streak=0,last=null,prize=null;
 for(let i=0;i<Math.min(picks.length,revealed.length);i++){
  const r=outcome(picks[i],revealed[i]);streak=r===last?streak+1:1;last=r;result.push(r);
  if(r==='win'||r==='draw'&&streak===2||r==='loss'&&streak===3){prize='win';break}
 }
 if(!prize&&(finish||revealed.length===3))prize=last;
 return {result,streak,prize};
}
