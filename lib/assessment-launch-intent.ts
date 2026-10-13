/**
 * A START click on a card is the student's user-triggered assessment action.
 * Carry that intent across client route navigation without trusting URL flags.
 * This is NOT an automatic start on page refresh, deep link or crawler visit.
 */
type StorageLike=Pick<Storage,"getItem"|"setItem"|"removeItem">;
const MAX_AGE_MS=2*60*1000;
export function assessmentLaunchKey(batchId:string,testId:string){
  return `pwmax:clicked-assessment:v1:${encodeURIComponent(batchId)}:${encodeURIComponent(testId)}`;
}
export function markAssessmentClick(storage:StorageLike,batchId:string,testId:string,now=Date.now()){
  if(!batchId||!testId)return;
  storage.setItem(assessmentLaunchKey(batchId,testId),String(now));
}
export function consumeAssessmentClick(storage:StorageLike,batchId:string,testId:string,now=Date.now()){
  const key=assessmentLaunchKey(batchId,testId);
  const stored=storage.getItem(key);
  if(!stored)return false;
  storage.removeItem(key);
  const timestamp=Number(stored);
  return Number.isFinite(timestamp)&&timestamp>0&&timestamp<=now+5000&&now-timestamp<=MAX_AGE_MS;
}
