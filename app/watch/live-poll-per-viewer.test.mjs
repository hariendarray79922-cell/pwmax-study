import test from "node:test";
import assert from "node:assert/strict";
import {livePollOutcome,livePollAwaitResult} from "./live-poll-answer.mjs";
import {
  pollStorageKey,writePollAnswer,writePollIntegerAnswer,
  writePollNumericalAnswer,readPollAnswers
} from "./lecture-poll-storage.mjs";

const B="a".repeat(24), S="b".repeat(24), P="c".repeat(24);
function mockStore(){
  const entries=new Map();
  return {
    getItem:k=>entries.get(k)??null,
    setItem:(k,v)=>entries.set(k,v),
    removeItem:k=>entries.delete(k)
  };
}

test("two students' saved choices grade independently against PW's answer key",()=>{
  const store=mockStore(),now=1_800_000_000_000;
  const first=pollStorageKey(B,S,"viewer-first");
  const second=pollStorageKey(B,S,"viewer-second");
  assert.notEqual(first,second);
  writePollAnswer(store,first,P,[2],4,now); // B, wrong
  writePollAnswer(store,second,P,[3],6,now); // C, correct
  // One vote may not be changed after the first submit.
  writePollAnswer(store,first,P,[3],7,now);
  const answersFirst=readPollAnswers(store,first,now);
  const answersSecond=readPollAnswers(store,second,now);
  const poll={id:P,type:"SINGLE",correctOptionIds:[3],isResultGenerated:true};
  assert.equal(livePollOutcome({...poll,isResultGenerated:false},answersFirst[P]),"pending");
  assert.equal(livePollOutcome(poll,answersFirst[P]),"wrong");
  assert.equal(livePollOutcome(poll,answersSecond[P]),"correct");
  assert.deepEqual(answersFirst[P].choices,[2]);
});

test("integer and decimal responses are checked per learner, not per first vote",()=>{
  const store=mockStore(),now=1_800_000_000_000;
  const A=pollStorageKey(B,S,"viewer-A"),C=pollStorageKey(B,S,"viewer-C");
  writePollIntegerAnswer(store,A,P,"-3",2,now);
  writePollIntegerAnswer(store,C,P,"4",3,now);
  const poll={type:"INTEGER",isResultGenerated:true,correctNumericAnswer:"4"};
  assert.equal(livePollOutcome(poll,readPollAnswers(store,A,now)[P]),"wrong");
  assert.equal(livePollOutcome(poll,readPollAnswers(store,C,now)[P]),"correct");

  const decimalPoll="d".repeat(24);
  writePollNumericalAnswer(store,A,decimalPoll,"2.50",2,now);
  writePollNumericalAnswer(store,C,decimalPoll,"3.1",3,now);
  const decimal={type:"NUMERICAL",isResultGenerated:true,correctNumericAnswer:"2.5"};
  assert.equal(livePollOutcome(decimal,readPollAnswers(store,A,now)[decimalPoll]),"correct");
  assert.equal(livePollOutcome(decimal,readPollAnswers(store,C,now)[decimalPoll]),"wrong");
});

test("multiple-choice requires an exact set; missing official key never guesses",()=>{
  const official={type:"MULTIPLE",isResultGenerated:true,correctOptionIds:[2,4]};
  assert.equal(livePollOutcome(official,{choices:[4,2]}),"correct");
  assert.equal(livePollOutcome(official,{choices:[2]}),"wrong");
  assert.equal(livePollOutcome({...official,correctOptionIds:[]},{choices:[2]}),"pending");
  assert.equal(livePollOutcome({...official,isResultGenerated:false},{choices:[2]}),"pending");
});

test("empty active-poll snapshots allow only bounded waiting for PW result",()=>{
  const end=1_800_000_000_000;
  assert.equal(livePollAwaitResult(end,end+40_000),true);
  assert.equal(livePollAwaitResult(end,end+299_999),true);
  assert.equal(livePollAwaitResult(end,end+300_000),false);
  assert.equal(livePollAwaitResult(NaN,end),false);
});
