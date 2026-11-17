import { schedulingCheckWindows,shiftDate } from './scheduling-safety.service';
describe('bounded scheduling check windows',()=>{
 it('coalesces dense overlapping anchors while retaining their entire original horizon',()=>{const dates=Array.from({length:56},(_,i)=>shiftDate('2030-01-07',i));expect(schedulingCheckWindows(dates)).toEqual(['2030-01-07','2030-03-04']);});
 it('retains separate distant command and historical windows',()=>expect(schedulingCheckWindows(['2020-01-01','2030-01-01','2030-01-01'])).toEqual(['2020-01-01','2030-01-01']));
 it('covers every date of every source window deterministically',()=>{const dates=['2030-01-01','2030-01-30','2030-03-01'];const windows=schedulingCheckWindows(dates);for(const date of dates)for(let i=0;i<56;i++){const day=shiftDate(date,i);expect(windows.some(from=>day>=from&&day<=shiftDate(from,55))).toBe(true);}expect(schedulingCheckWindows([...dates].reverse())).toEqual(windows);});
 it('fails closed for invalid input and excessive disjoint windows',()=>{try{schedulingCheckWindows(['2030-02-30']);throw Error('Expected validation failure');}catch(error){expect(error).toMatchObject({status:400});}expect(()=>schedulingCheckWindows(Array.from({length:33},(_,i)=>`${2030+i}-01-01`))).toThrow();});
});
