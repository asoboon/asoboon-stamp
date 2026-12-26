const JST=9*3600000,DAY=86400000;
export const jstDate=(now=Date.now())=>new Date(now+JST).toISOString().slice(0,10);
export const msToMidnight=(now=Date.now())=>(Math.floor((now+JST)/DAY)+1)*DAY-JST-now;
