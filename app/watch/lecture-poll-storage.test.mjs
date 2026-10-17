import test from "node:test";
import assert from "node:assert/strict";
import {
  POLL_ANSWER_TTL_MS,
  pollStorageKey,
  pollViewerScope,
  readPollAnswers,
  writePollAnswer,
  writePollIntegerAnswer,
  normalizePollIntegerInput,
  normalizePollNumericalInput,
  writePollNumericalAnswer
} from "./lecture-poll-storage.mjs";

function memoryStorage() {
  const store = new Map();
  return {
    getItem: key => store.get(key) ?? null,
    setItem: (key, value) => { store.set(key, value); },
    removeItem: key => { store.delete(key); },
    has: key => store.has(key)
  };
}

test("answers remain scoped by lecture and browser user identity", () => {
  const first = pollViewerScope("a=b; pwmax_guest_random_id=viewer-one");
  const second = pollViewerScope("pwmax_guest_random_id=viewer-two");
  assert.notEqual(first, second);
  assert.notEqual(pollStorageKey("batchA", "lessonA", first),
    pollStorageKey("batchA", "lessonA", second));
  assert.notEqual(pollStorageKey("batchA", "lessonA", first),
    pollStorageKey("batchA", "lessonB", first));
  assert.equal(pollViewerScope(""), "browser");
});

test("local poll answer and elapsed seconds last exactly two hours", () => {
  const storage = memoryStorage();
  const key = pollStorageKey("batchA", "lecture1", "viewer");
  const start = 1_790_000_000_000;
  const saved = writePollAnswer(storage, key, "poll1", [3], 8, start);
  assert.deepEqual(saved.poll1.choices, [3]);
  assert.equal(saved.poll1.responseSeconds, 8);
  assert.equal(saved.poll1.expiresAt, start + POLL_ANSWER_TTL_MS);
  assert.deepEqual(readPollAnswers(storage, key, start + POLL_ANSWER_TTL_MS - 1).poll1.choices, [3]);
  assert.deepEqual(readPollAnswers(storage, key, start + POLL_ANSWER_TTL_MS), {});
  assert.equal(storage.has(key), false);
});

test("same poll cannot change answer within TTL but can submit after expiry", () => {
  const storage = memoryStorage();
  const key = pollStorageKey("batchA", "lecture1", "viewer");
  const now = 1_790_000_000_000;
  writePollAnswer(storage, key, "poll1", [2], 3, now);
  const again = writePollAnswer(storage, key, "poll1", [1], 4, now + 10_000);
  assert.deepEqual(again.poll1.choices, [2]);
  const after = writePollAnswer(storage, key, "poll1", [1], 4, now + POLL_ANSWER_TTL_MS);
  assert.deepEqual(after.poll1.choices, [1]);
});

test("corrupt and unrelated localStorage data cannot count as an attempt", () => {
  const storage = memoryStorage();
  const key = pollStorageKey("batchA", "lecture1");
  storage.setItem(key, "broken");
  assert.deepEqual(readPollAnswers(storage, key), {});
  storage.setItem(key, JSON.stringify({
    version:2,
    answers:{
      good: {choices:[1,1,2],responseSeconds:3,expiresAt:20100},
      expired:{choices:[3],responseSeconds:0,expiresAt:1000},
      invalid:{choices:["3"],responseSeconds:0,expiresAt:20100}
    }
  }));
  const now = 2000;
  const parsed = readPollAnswers(storage,key,now);
  assert.deepEqual(Object.keys(parsed), ["good"]);
  assert.deepEqual(parsed.good.choices, [1,2]);
});

test("invalid selections do not get persisted", () => {
  const storage = memoryStorage();
  const key = pollStorageKey("batchA", "lecture1");
  assert.deepEqual(writePollAnswer(storage,key,"poll1",["option"],5,100), {});
  assert.deepEqual(writePollAnswer(storage,key,"",[],5,100), {});
});

test("integer answers including 0 and negatives save and lock for two hours", () => {
  const storage=memoryStorage();
  const key=pollStorageKey("batch", "integer-lecture", "viewer");
  const now=1_790_000_000_000;
  const saved=writePollIntegerAnswer(storage,key,"integer-poll","-2",11,now);
  assert.equal(saved["integer-poll"].numericAnswer,"-2");
  assert.deepEqual(saved["integer-poll"].choices,[]);
  assert.equal(readPollAnswers(storage,key,now+1000)["integer-poll"].numericAnswer,"-2");
  const duplicate=writePollIntegerAnswer(storage,key,"integer-poll","5",15,now+1000);
  assert.equal(duplicate["integer-poll"].numericAnswer,"-2");
  assert.deepEqual(readPollAnswers(storage,key,now+POLL_ANSWER_TTL_MS),{});
  const zero=writePollIntegerAnswer(storage,key,"integer-poll","0",2,now+POLL_ANSWER_TTL_MS);
  assert.equal(zero["integer-poll"].numericAnswer,"0");
});

test("malformed numerical text is never treated as a poll submission", () => {
  for(const raw of ["1.2","abc","", "1e6","999999999999999999999","<img>",null]){
    assert.equal(normalizePollIntegerInput(raw),null);
  }
  assert.equal(normalizePollIntegerInput(" +003 "),"3");
});

test("numerical decimals persist without rounding and integer parser stays strict", () => {
  const storage=memoryStorage();
  const key=pollStorageKey("batch", "numeric-lecture", "viewer");
  const now=1_790_000_000_000;
  const saved=writePollNumericalAnswer(storage,key,"numeric-poll","2.75",8,now);
  assert.equal(saved["numeric-poll"].numericAnswer,"2.75");
  assert.equal(readPollAnswers(storage,key,now+1000)["numeric-poll"].numericAnswer,"2.75");
  assert.equal(writePollNumericalAnswer(storage,key,"numeric-poll","3.5",8,now+2000)["numeric-poll"].numericAnswer,"2.75");
  assert.equal(normalizePollIntegerInput("2.75"),null);
  assert.equal(normalizePollNumericalInput("-0.5"),"-0.5");
  assert.equal(normalizePollNumericalInput("1e2"),null);
});

test("thumbs vote saves one option and locks it for the full TTL", () => {
  const storage=memoryStorage();
  const key=pollStorageKey("batch", "thumb-vote-lecture","viewer");
  const now=1_790_000_000_000;
  const stored=writePollAnswer(storage,key,"thumb-vote",[2],4,now);
  assert.deepEqual(stored["thumb-vote"].choices,[2]);
  assert.deepEqual(writePollAnswer(storage,key,"thumb-vote",[1],7,now+1000)["thumb-vote"].choices,[2]);
  assert.deepEqual(readPollAnswers(storage,key,now+POLL_ANSWER_TTL_MS),{});
});
