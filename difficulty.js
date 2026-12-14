/* Difficulty presets. Scales enemy HP and attack only; scoring and timing are unchanged.
   "normal" is the original balance. Listed top-to-bottom as shown in the settings. */
(function(root){
 'use strict';
 const levels=[
  {id:'easy',name:'やさしい',hp:.7,attack:.7,help:'敵のHPと攻撃力が7割。操作に慣れたいとき。'},
  {id:'normal',name:'ふつう',hp:1,attack:1,help:'標準のバランス。'},
  {id:'hard',name:'むずかしい',hp:1.25,attack:1.2,help:'敵のHP 1.25倍・攻撃力 1.2倍。防御準備と盾の持ち越しが重要に。'},
  {id:'oni',name:'おに',hp:1.5,attack:1.4,help:'敵のHP 1.5倍・攻撃力 1.4倍。正確な演奏と予告への対処が必須。'}
 ];
 const key='ridumu-difficulty';
 const byId=id=>levels.find(l=>l.id===id)??levels[1];
 function apply(enemy,id){
  const level=byId(id);
  return {...enemy,hp:Math.max(1,Math.round(enemy.hp*level.hp)),attack:Math.max(1,Math.round(enemy.attack*level.attack))};
 }
 function load(storage=root.localStorage){try{return byId(storage?.getItem(key)).id;}catch{return 'normal';}}
 function save(id,storage=root.localStorage){try{storage?.setItem(key,byId(id).id);return true;}catch{return false;}}
 const api={levels,byId,apply,load,save,key};root.Difficulty=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
