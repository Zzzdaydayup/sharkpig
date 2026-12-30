import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as sleep } from 'node:timers/promises';
import { cityById } from '../../core/cities.js';
import { buildJournalEntry, normalizeJournal } from '../../core/second-life-v6.js';
import { normalizeSecondLife } from '../../core/second-life.js';
import { handleTravelRoutes } from '../../adapters/dsh/travel-routes.js';

const city = cityById('kyoto');
const ret = { id: 'r-112233-kyoto', at: 112233, cityId: city.id, cityName: city.name,
  title: '雨里的茶屋', lines: ['屋檐下的雨滴答滴答。'], stage: 1,
  note: '收好了。', voicePending: true, noteSource: 'template', seen:true };
const privateNote = '替我听听那里的声音。私人文字不要传给模型';
const entry = (userNote) => buildJournalEntry({ city, ret, prevEntry: { userNote } });

function fixture(answer, theme = privateNote) {
  const calls = [];
  const state = { pomodoro: { settings: { dnd: true, desktop: true } },
    secondLife: normalizeSecondLife({ returns: [ret], journal: {entries:[entry(theme)]} }) };
  let saves = 0;
  async function send(path, body, method = 'POST') {
    let response;
    await handleTravelRoutes({method}, {}, path, {
      state, nowMs:Date.now, readJsonBody:async()=>body,
      persist:()=>saves++, snapshot:()=>structuredClone(state),
      json:(_,status,data)=>{response={status, data};},
      llmCtx: {
        agentDefaultModel:{currentSelection:()=>({provider:'fixture',model:'local'})},
        llm: {async *stream(options) {
          calls.push(options);
          yield {type:'text-delta',text:await answer()};
          yield {type:'finish',reason:{kind:'stop'}};
        }},
      },
    });
    return response;
  }
  return {state,calls,send,saves:()=>saves,voice:()=>send('/life/voice',{id:ret.id})};
}

test('回信跟随心愿，同城不同便签，未写信不会凭空出现回信',()=>{
  assert.equal(entry('').reply, undefined);
  const cases = [['taste','想尝尝当地小吃'],['sight','想看看风景'],['sound',privateNote],['care','路上小心']];
  const letters = cases.map(([theme,t])=>{
    const original = entry(t);
    const restored = normalizeJournal({entries:[original]}).entries[0];
    assert.equal(restored.letterTheme,theme);
    assert.match(restored.reply,/京都/);
    assert.doesNotMatch(restored.reply,/私人文字/);
    return restored.reply;
  });
  assert.equal(new Set(letters).size,cases.length);
});

test('两窗口同时拆包，延迟的模型回信仅写目标页一次，并保留新便签', async()=>{
  const answer='我在屋檐下听雨，滴答滴答。';
  const f=fixture(async()=>{ await sleep(45); return answer; });
  const both=Promise.all([f.voice(), f.voice()]);
  await sleep(10);
  const edit = await f.send('/life/journal-note',{entryId:'j:'+ret.id,text:'下次想看看风景。'});
  assert.equal(edit.status,200);
  const results=await both;
  assert.equal(f.calls.length,1);
  const prompt=f.calls[0].messages[0].content[0].text;
  assert.match(prompt,/声音/);
  assert.doesNotMatch(prompt,/私人文字/);
  for (const result of results) {
    const life=result.data.secondLife;
    assert.equal(life.returns[0].note,answer);
    assert.equal(life.returns[0].noteSource,'model');
    assert.equal(life.returns[0].voicePending,false);
    assert.equal(life.journal.entries[0].reply,answer);
    assert.equal(life.journal.entries[0].userNote,'下次想看看风景。');
  }
  await f.voice();
  assert.equal(f.calls.length,1);
  assert.equal(f.saves(),2);
});

test('没有心愿时模型只更新便条，手账和明信片一致，不伪造回信', async()=>{
  const text='我在茶屋门口躲雨，头套湿透了。';
  const f=fixture(()=>text,'');
  await f.voice();
  const life=f.state.secondLife;
  assert.equal(life.returns[0].noteSource,'model');
  assert.equal(life.journal.entries[0].note,text);
  assert.equal(life.journal.entries[0].reply,undefined);
});

test('城市声音与口味随资料变化，关心吃饭优先于尝鲜',()=>{
  const lisbon = cityById('lisbon');
  const letter = userNote => buildJournalEntry({city:lisbon,ret:{...ret,cityId:'lisbon'},prevEntry:{userNote}});
  assert.match(letter('听听声音').reply,/叮铃.*电车/);
  assert.match(letter('尝尝小吃').reply,/蛋挞.*酥皮/);
  assert.equal(entry('好好吃饭').letterTheme,'care');
});

test('模型不理会中止信号也只等 2.5 秒，保留本地回信，迟到结果不得覆盖',async()=>{
  let release;
  const f=fixture(()=>new Promise(resolve=>{release=resolve;}));
  const before=f.state.secondLife.journal.entries[0].reply;
  const result=await f.voice();
  assert.equal(result.data.secondLife.returns[0].voicePending,false);
  release('我在屋檐下听雨，滴答滴答。');
  await sleep(20);
  await f.voice();
  assert.equal(f.calls.length,1);
  assert.equal(f.state.secondLife.journal.entries[0].reply,before);
  assert.equal(f.state.secondLife.returns[0].noteSource,'template');
  assert.equal(f.saves(),1);
});

test('模型的陌生城市被拒，缺失 text 不能误清空，重复保存不写盘',async()=>{
  const f=fixture(()=>'我在巴黎吃了可颂。');
  await f.voice();
  const r=f.state.secondLife.returns[0];
  assert.equal(r.noteSource,'template');
  assert.equal(r.note,ret.note);
  const note={entryId:'j:'+ret.id,text:'记得休息'};
  await f.send('/life/journal-note',note);
  await f.send('/life/journal-note',note);
  assert.equal((await f.send('/life/journal-note',{entryId:note.entryId})).status,400);
  assert.equal(f.state.secondLife.journal.entries[0].userNote,note.text);
  assert.equal(f.saves(),2);
});

test('两条轻量轮询在家和外出均读取 pomodoro.settings',async()=>{
  const f=fixture(()=>null);
  for (const away of [false,true]) {
    if(away){
      const now=Date.now();
      Object.assign(f.state.secondLife,{status:'away',awaySince:now,trip:{cityId:'kyoto',startedAt:now,dueAt:now+600000,stage:1,seed:'test'}});
    }
    const life=(await f.send('/life/tick',null,'GET')).data;
    const travel=(await f.send('/travel/tick',null,'GET')).data;
    assert.equal(life.away,away);
    assert.equal(travel.trip.status==='away',away);
    assert.ok(life.dnd && travel.dnd && travel.desktop);
  }
});
