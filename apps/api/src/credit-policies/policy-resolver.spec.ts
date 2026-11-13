import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { randomUUID } from 'node:crypto';
import { GroupPolicyOverrideDto, GroupPolicyTransitionDto } from './policy.dto';
import { resolvePolicy } from './policy-resolver';
import { Prisma } from '@prisma/client';

describe('Policy contracts and deterministic selection',()=>{
  const valid=()=>({effectiveFrom:'2035-01-01T00:00:00Z',idempotencyKey:randomUUID(),expectedLatestVersionId:null,reason:'Reviewed change',minimumNoticeHours:24,creditsEnabled:false,creditQuantity:1,creditLifetimeDays:30,eligibleAbsenceStatuses:['ABSENT','EXCUSED']});
  it('requires a complete explicit override and predecessor expectation',async()=>{
    expect(await validate(plainToInstance(GroupPolicyOverrideDto,valid()))).toHaveLength(0);
    for(const field of ['expectedLatestVersionId','creditsEnabled','minimumNoticeHours','eligibleAbsenceStatuses','creditQuantity','creditLifetimeDays']){
      const body:Record<string,unknown>=valid();delete body[field];expect(await validate(plainToInstance(GroupPolicyOverrideDto,body))).not.toHaveLength(0);
    }
  });
  it('rejects timestamps whose precision would be silently lost by JavaScript',async()=>{
    expect(await validate(plainToInstance(GroupPolicyTransitionDto,{...valid(),effectiveFrom:'2035-01-01T00:00:00.000001Z'}))).not.toHaveLength(0);
  });
  it('reports missing configuration without writing a lazy default',async()=>{
    const defaults=jest.fn().mockResolvedValue([]);
    const tx={classGroupMakeUpPolicyVersion:{findMany:jest.fn().mockResolvedValue([])},organizationMakeUpPolicyVersion:{findMany:defaults}} as unknown as Prisma.TransactionClient;
    const value=await resolvePolicy(tx,'org','group',new Date('2035-01-01T00:00:00Z'));
    expect(value).toMatchObject({source:'UNCONFIGURED',resolvedPolicy:null,selectionMode:'INHERIT'});expect(defaults).toHaveBeenCalledTimes(1);
  });
  it('never silently chooses among ambiguous group selections',async()=>{
    const tx={classGroupMakeUpPolicyVersion:{findMany:jest.fn().mockResolvedValue([{},{}])}} as unknown as Prisma.TransactionClient;
    await expect(resolvePolicy(tx,'org','group',new Date())).rejects.toThrow('Multiple group policies');
  });
});
