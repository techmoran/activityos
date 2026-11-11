import { ArgumentsHost, ForbiddenException, Logger } from '@nestjs/common';
import { HttpExceptionFilter } from './http-exception.filter';

describe('HTTP database error boundary',()=>{
  const invoke=(error:unknown)=>{
    const json=jest.fn(),status=jest.fn().mockReturnValue({json});
    const host={switchToHttp:()=>({getResponse:()=>({status}),getRequest:()=>({url:'/api/v1/class-groups/example'})})} as ArgumentsHost;
    new HttpExceptionFilter().catch(error,host);return {status:status.mock.calls[0][0],body:json.mock.calls[0][0]};
  };
  it('returns a sanitized resource conflict for known capacity failures',()=>{
    const result=invoke({code:'P2010',meta:{code:'23514',message:'Booked occurrence invalid or over capacity; private SQL'}});
    expect(result.status).toBe(409);expect(result.body.error.reasonCode).toBe('OCCURRENCE_CAPACITY_CONFLICT');expect(JSON.stringify(result.body)).not.toContain('private');
  });
  it('preserves authorization failures as 403',()=>expect(invoke(new ForbiddenException('Not permitted')).status).toBe(403));
  it('logs unknown failures as 500 without exposing database text',()=>{
    const log=jest.spyOn(Logger.prototype,'error').mockImplementation(()=>undefined);
    try{const result=invoke(new Error('Private SQL details'));expect(result.status).toBe(500);expect(result.body.error.message).toBe('Internal server error');expect(JSON.stringify(result.body)).not.toContain('Private');expect(log).toHaveBeenCalled();}finally{log.mockRestore();}
  });
});
