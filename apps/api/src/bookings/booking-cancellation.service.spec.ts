import { ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { BookingCancellationService } from './booking-cancellation.service';
import { cancelMakeUpBooking } from './make-up-booking.domain';

jest.mock('./make-up-booking.domain',()=>({...jest.requireActual('./make-up-booking.domain'),cancelMakeUpBooking:jest.fn()}));
describe('Provider cancellation orchestration',()=>{
  it('preserves legacy unkeyed cancellation while the booking foundation is absent',async()=>{
    const query=jest.fn().mockResolvedValue([{ready:false}]);const tx={$queryRaw:query} as unknown as Prisma.TransactionClient;
    expect(await new BookingCancellationService().prepareProvider(tx,'org','session','group','Reason',undefined,false)).toBeNull();expect(query).toHaveBeenCalledTimes(1);
  });
  it('does not pretend to support keyed cancellation without its foundation',async()=>{
    const tx={$queryRaw:jest.fn().mockResolvedValue([{ready:false}])} as unknown as Prisma.TransactionClient;
    await expect(new BookingCancellationService().prepareProvider(tx,'org','session','group','Reason','key',true)).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
  it('defers each item prefix before the primitive validates the completed item',async()=>{
    const calls:string[]=[],tx={$executeRawUnsafe:jest.fn(async(sql:string)=>{calls.push(sql);return 0;})} as unknown as Prisma.TransactionClient;
    jest.mocked(cancelMakeUpBooking).mockImplementation(async()=>{calls.push('CANCEL_AND_VALIDATE');return {event:{id:'event',booking_id:'booking',event_type:'PROVIDER_CANCELLED',occurred_at:new Date(),command_fingerprint:'hash',evidence:{}},duplicate:false};});
    const booking={id:'booking',student_id:'student',credit_id:'credit',source_class_group_id:'source',destination_class_group_id:'destination',confirmed_session_id:'session',occurrence_root_session_id:'session',status:'CONFIRMED'};
    const receipt={idempotencyKey:'00000000-0000-4000-a000-000000000001',reason:'Provider reason',sessionId:'session',bookingIds:['booking','other'],eventIds:[] as string[]};
    await new BookingCancellationService().cancelProviderBatch(tx,'org',{bookings:[booking,{...booking,id:'other'}],receipt});
    expect(calls).toEqual(['SET CONSTRAINTS ALL DEFERRED','CANCEL_AND_VALIDATE','SET CONSTRAINTS ALL DEFERRED','CANCEL_AND_VALIDATE']);expect(receipt.eventIds).toEqual(['event','event']);
  });
});
