import {DurableObject} from 'cloudflare:workers';
import {Game} from './game.mjs';
export class BingoGame extends DurableObject {
  constructor(ctx,env){super(ctx,env);this.impl=new Game(ctx,env)}
  fetch(r){return this.impl.fetch(r)}
  webSocketMessage(ws,msg){return this.impl.webSocketMessage(ws,msg)}
  webSocketClose(ws,code,reason){try{ws.close(code,reason)}catch{}}
  webSocketError(ws){try{ws.close(1011,'connection error')}catch{}}
}
export {default} from './router.mjs';
