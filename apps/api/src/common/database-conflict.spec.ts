import { BadRequestException, ConflictException } from '@nestjs/common';
import { databaseConflict } from './database-conflict';

describe('Narrow database conflict translation',()=>{
  it.each(['40P01','40001','55P03','57014'])('maps retryable SQLSTATE %s without exposing database text',code=>{
    const error=databaseConflict({code:'P2010',meta:{code,message:'SECRET SQL uuid credentials'}})!;
    expect(error.getStatus()).toBe(409);expect(error.getResponse()).toMatchObject({reasonCode:'RETRYABLE_CONCURRENCY_CONFLICT'});expect(JSON.stringify(error.getResponse())).not.toContain('SECRET');
  });
  it('recognizes Prisma transaction conflicts',()=>expect(databaseConflict({code:'P2034'})).toBeInstanceOf(ConflictException));
  it.each([{code:'P2003'},{code:'P2010',meta:{code:'23503'}}])('maps invalid references without identifying another tenant',error=>{
    const result=databaseConflict(error)!;expect(result).toBeInstanceOf(BadRequestException);expect(result.getResponse()).toMatchObject({reasonCode:'INVALID_REFERENCE'});
  });
  it.each(['Destination occurrence is full','Booked occurrence invalid or over capacity'])('maps known capacity trigger %s',message=>{
    expect(databaseConflict({code:'P2010',meta:{code:'23514',message}})?.getResponse()).toMatchObject({reasonCode:'OCCURRENCE_CAPACITY_CONFLICT'});
    expect(databaseConflict({code:'P2004',meta:{database_error:message}})?.getStatus()).toBe(409);
  });
  it('recognizes the actual unknown-request trigger surface without hiding unrelated unknown errors',()=>{
    class PrismaClientUnknownRequestError extends Error {}
    expect(databaseConflict(new PrismaClientUnknownRequestError('Booked occurrence invalid or over capacity'))?.getStatus()).toBe(409);
    expect(databaseConflict(new PrismaClientUnknownRequestError('Unknown database failure'))).toBeUndefined();
  });
  it.each(['make_up_booking_active_student_occurrence','make_up_booking_active_credit','make_up_booking_event_command_key','credit_transaction_reversal_once'])('maps known unique constraint %s',target=>expect(databaseConflict({code:'P2002',meta:{target}})?.getResponse()).toMatchObject({reasonCode:'BOOKING_UNIQUE_CONFLICT'}));
  it('recognizes raw unique-key details without returning their values',()=>{expect(databaseConflict({code:'P2010',meta:{code:'23505',message:'Key (organization_id, student_id, occurrence_root_session_id)=(private) already exists.'}})?.getResponse()).toMatchObject({reasonCode:'BOOKING_UNIQUE_CONFLICT'});expect(databaseConflict({code:'P2002',meta:{target:['organization_id','idempotency_key']}})?.getResponse()).toMatchObject({reasonCode:'IDEMPOTENCY_CONFLICT'});});
  it.each([{code:'P2002',meta:{target:'unrelated_key'}},{code:'P2010',meta:{code:'23514',message:'Unrecognized constraint'}},{code:'P2010',meta:{code:'42P01'}},{code:'P2028'},new Error('Unexpected bug'),null])('keeps unknown errors as observable server errors: %j',error=>expect(databaseConflict(error)).toBeUndefined());
});
